// Render a Stageshow example without adding its toolchain to the server or client.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [kitDir, output, mode = "preview"] = process.argv.slice(2);
if (!kitDir || !output || !["preview", "film", "gold"].includes(mode)) {
  throw new Error("node render.mjs <stageshow-root> <output-dir> [preview|film|gold]");
}
const root = resolve(kitDir);
const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(output);
const require = createRequire(join(root, "package.json"));
const { buildSync } = require("esbuild");
const entry = mode === "gold" ? join(root, "examples/table-edit") : join(here, "Review.tsx");
mkdirSync(out, { recursive: true });
const result = buildSync({
  stdin: {
    contents: [
      'import { createRoot } from "react-dom/client";',
      'import { installVirtualClock } from "stageshow";',
      'import Review from "review";',
      'if (location.hash === "#capture") installVirtualClock({ fps: 24 });',
      'createRoot(document.getElementById("root")).render(<Review />);',
    ].join("\n"),
    resolveDir: root,
    loader: "tsx",
  },
  alias: { stageshow: join(root, "kit/index.ts"), review: entry },
  nodePaths: [join(root, "node_modules")],
  define: { "import.meta.env.DEV": "false", "import.meta.url": "location.href" },
  loader: { ".woff2": "dataurl", ".svg": "dataurl" },
  bundle: true, minify: true, write: false, jsx: "automatic", outdir: out,
});
const code = (ext) => result.outputFiles.find((file) => file.path.endsWith(ext)).text;
const html = join(out, mode === "gold" ? "example.html" : "review.html");
writeFileSync(html, [
  '<!doctype html><html lang="ko"><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<link rel="icon" href="data:,"><title>CaseProof · 제출 기한 검토</title>',
  '<style>body{margin:0}#root{max-width:960px;margin:auto}', code(".css"), '</style>',
  '<div id="root"></div><script>', code(".js").replace(/<\/script/gi, "<\\/script"), '</script></html>',
].join("\n"));
const url = pathToFileURL(html).href;
console.log(url);

if (mode === "film") {
  const { chromium } = require("playwright-core");
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
  try {
    for (const [name, width, scale] of [["wide", 960, 1.5], ["compact", 360, 2]]) {
      const dir = join(out, name);
      mkdirSync(dir, { recursive: true });
      const page = await browser.newPage({
        viewport: { width, height: 850 }, deviceScaleFactor: scale, reducedMotion: "reduce",
      });
      const errors = [];
      page.on("pageerror", error => errors.push(error));
      await page.goto(url);
      const stage = page.locator(".ss-stage");
      await stage.waitFor();
      await page.evaluate(() => document.fonts.ready);
      await stage.screenshot({ path: join(out, name + ".png") });
      await page.goto("about:blank");
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(url + "#capture");
      // The stage can mount before its IntersectionObserver starts playback.
      await page.locator('.ss-stage[data-mark="mismatch"]').waitFor();
      await page.evaluate(async () => {
        await document.fonts.ready;
        const clock = window.__stageshow.clock;
        await clock.settle();
        await clock.flushLayout();
      });
      const clip = await stage.boundingBox();
      const marks = new Map();
      for (let i = 0; i < 24 * 14; i++) {
        const mark = await page.evaluate(async () => {
          await window.__stageshow.clock.step();
          const scene = document.querySelector(".ss-stage");
          const bounds = scene.getBoundingClientRect();
          for (const node of scene.querySelectorAll("[data-target], .steps span, .message, .title, .reading")) {
            const r = node.getBoundingClientRect();
            if (r.left < bounds.left || r.top < bounds.top ||
                r.right > bounds.right || r.bottom > bounds.bottom) {
              throw new Error("Clipped element at " + scene.dataset.mark + " " + node.textContent);
            }
          }
          const [answer, clause] = Array.from(scene.querySelectorAll(".reading i"),
            bar => bar.getBoundingClientRect().width);
          const ratio = answer / clause;
          const mark = scene.dataset.mark;
          const action = scene.querySelector('[data-target="action"] .ss-button__label');
          const label = action.querySelector(".action-copy");
          if (!label?.textContent.trim() || getComputedStyle(label).opacity !== "1" ||
              Math.abs(label.getBoundingClientRect().width - action.getBoundingClientRect().width) > 0.5 ||
              label.scrollWidth > label.clientWidth + 1) {
            throw new Error("Button text fades, shrinks or clips at " + mark);
          }
          if (!Number.isFinite(ratio) || ratio > 1.005 || ratio < 10 / 12 - 0.005 ||
              (["mismatch", "edit", "evaluate"].includes(mark) && Math.abs(ratio - 10 / 12) > 0.005) ||
              (mark === "submitted" && Math.abs(ratio - 1) > 0.005)) {
            throw new Error("Saved answer bar is inconsistent at " + mark);
          }
          return scene.dataset.mark;
        });
        if (mark && !marks.has(mark)) {
          marks.set(mark, i);
          console.log(name, mark, i);
        }
        await page.screenshot({ clip, path: join(dir, String(i).padStart(4, "0") + ".png") });
      }
      if (errors.length) throw errors[0];
      if ([...marks.keys()].join() !== "mismatch,edit,evaluate,passed,submitted" ||
          marks.get("submitted") > 24 * 12) {
        throw new Error("Expected five beats and at least two seconds for the final scene");
      }
      // Start the preview with the discrepancy. The static summary above shows the outcome.
      copyFileSync(join(dir, "0000.png"), join(out, name + "-start.png"));
      await page.close();
    }
  } finally {
    await browser.close();
  }
  for (const name of ["wide", "compact"]) {
    const input = join(out, name, "%04d.png");
    const ffmpeg = (...args) => execFileSync("ffmpeg", [
      "-v", "error", "-n", "-framerate", "24", "-i", input, ...args,
    ], { stdio: "inherit" });
    ffmpeg("-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "15",
      "-threads", "2", "-movflags", "+faststart", join(out, name + ".mp4"));
    const scale = name === "wide" ? "960:504" : "540:900";
    const filter = "fps=12,scale=" + scale + ":flags=lanczos";
    const palette = join(out, name + "-palette.png");
    ffmpeg("-vf", filter + ",palettegen", "-frames:v", "1", palette);
    ffmpeg("-i", palette, "-lavfi", filter + "[f];[f][1:v]paletteuse=dither=bayer:bayer_scale=3",
      "-loop", "0", join(out, name + ".gif"));
  }
}
