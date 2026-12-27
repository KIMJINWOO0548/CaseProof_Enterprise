// Inspect virtual playback separately from film.mjs's wall-clock and layout gates.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [kitDir, output] = process.argv.slice(2);
if (!kitDir || !output) {
	throw new Error("node check-motion.mjs <stageshow-root> <render-output-dir>");
}
const root = resolve(kitDir);
const out = resolve(output);
const require = createRequire(join(root, "package.json"));
const { chromium } = require("playwright-core");
const load = (name) => import(pathToFileURL(join(root, "scripts", name)).href);
const { record, analyse, contentChanges } = await load("jumps-core.mjs");
const { watchMotion } = await load("motion-watch.mjs");
const { instrumentationSource, coverage, motionFindings, reportResult } =
	await load("verification.mjs");

const browser = await chromium.launch(
	process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chrome" },
);
const stages = [];
const errors = [];
const requestedMs = 14000;
const hz = 60;

try {
	for (const [width, deviceScaleFactor] of [
		[960, 1.5],
		[360, 2],
	]) {
		const page = await browser.newPage({
			viewport: { width, height: 850 },
			deviceScaleFactor,
			reducedMotion: "no-preference",
		});
		page.on("pageerror", (error) => errors.push(error.message));
		page.on("console", (message) => {
			if (message.type() === "error") errors.push(message.text());
		});
		await page.goto(`${pathToFileURL(join(out, "review.html")).href}#capture`);
		await page.locator('.ss-stage[data-mark="mismatch"]').waitFor();
		await page.evaluate(async () => {
			const clock = window.__stageshow.clock;
			await document.fonts.ready;
			await clock.settle();
			await clock.flushLayout();
		});

		// Attach before advancing time. The stage and observers share one clock.
		await page.addScriptTag({
			content: instrumentationSource(record, ".ss-stage"),
		});
		await page.evaluate(watchMotion, ".ss-stage");
		const capture = await page.evaluate(
			async ({ duration, rate }) => {
				const clock = window.__stageshow.clock;
				const sample = window.__ssVerification;
				const count = Math.round((duration * rate) / 1000);
				for (let i = 0; i < count; i++) await clock.advance(1000 / rate);
				sample.stopped = true;
				return sample;
			},
			{ duration: requestedMs, rate: hz },
		);
		await page.close();

		errors.push(...capture.errors);
		const samples = Object.values(capture.stages);
		if (samples.length !== 1 || !samples[0].motion) {
			errors.push(`Missing or ambiguous motion samples at width ${width}`);
			continue;
		}
		const { frames, motion } = samples[0];
		const marks = [
			...new Set(frames.map((frame) => frame.mark).filter(Boolean)),
		];
		const findings = [...analyse(frames), ...motionFindings(motion)];
		if (marks.join() !== "mismatch,edit,evaluate,passed,submitted") {
			findings.push("Missing or out-of-order scene");
		}
		stages.push({
			width,
			marks,
			coverage: coverage(frames, { requestedMs }),
			findings,
			manual: contentChanges(frames),
		});
	}
} finally {
	await browser.close();
}
const report = {
	clock: "virtual",
	hz,
	...reportResult({ stages, errors, strict: true }),
};
writeFileSync(
	join(out, "motion.json"),
	`${JSON.stringify(report, null, 2)}\n`,
	{
		flag: "wx",
	},
);
console.log(report.status);
process.exitCode = report.exitCode;
