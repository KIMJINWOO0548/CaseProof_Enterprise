/* Exercise the actual decision handlers with controlled review reads. */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { app, settle } = require("./check_submit_flow.cjs");

const ok = (data) => ({ ok: true, json: async () => ({ data }) });
const failure = (status, code) => ({
	ok: false,
	status,
	json: async () => ({ error: { code } }),
});
const submit = (ui) =>
	ui.get("decision-form").onsubmit({ preventDefault() {} });
const noWrites = (ui) =>
	assert.ok(ui.calls.every((call) => call.method === "GET"));

async function reviewFixture({ domain = false, read = ok } = {}) {
	let review;
	const ui = await app({
		openFirst: false,
		decisionStage: domain ? "PENDING_DOMAIN_REVIEW" : "PENDING_RELEASE",
		extraGet(url) {
			assert.ok(url.endsWith("/review"));
			return read(review);
		},
	});
	const { snapshot, latest_run: run } = ui.current;
	Object.assign(snapshot, {
		revision: domain ? 3 : 4,
		domain_reviewer_id: domain ? null : "domain",
	});
	Object.assign(run, {
		change_id: snapshot.change_id,
		recorded_revision: 2,
		run_config_sha256: "b".repeat(64),
	});
	run.case_results[0].complete = true;
	const allowed = { allowed: true, reason: null };
	review = {
		change_id: snapshot.change_id,
		status: snapshot.status,
		revision: snapshot.revision,
		historical_integrity: "VALID",
		current_approval_eligibility: "ELIGIBLE",
		evaluation: {
			run_id: run.id,
			recorded_revision: 2,
			run_config_sha256: run.run_config_sha256,
			gate_summary: "PASS",
			completion: "COMPLETE",
			current_gate_summary: "PASS",
			gate_reasons: [],
		},
		actions: domain
			? { domain_approve: allowed, domain_reject: allowed }
			: { release_approve: allowed, release_reject: allowed },
		decisions: domain
			? []
			: [
					{
						stage: "DOMAIN",
						actor_id: "domain",
						decision: "APPROVE",
						reason: "<svg onload=bad()> checked independently",
						input_revision: 3,
						output_revision: 4,
					},
				],
	};
	await ui
		.connected()
		.find((el) => el.dataset.changeId === snapshot.change_id)
		.onclick();
	return { ui, review, snapshot };
}

test("opening final approval verifies the exact record before enabling a write", async () => {
	let finish;
	const pending = new Promise((resolve) => {
		finish = resolve;
	});
	const { ui, snapshot, review } = await reviewFixture({ read: () => pending });
	ui.get("decision-APPROVE").onclick();
	assert.ok(ui.calls.at(-1).url.endsWith("/review"));
	assert.equal(ui.get("decision-save").disabled, true);
	ui.get("reason").value = "too early to decide";
	submit(ui);
	noWrites(ui);
	finish(ok(review));
	await settle();
	assert.match(ui.get("decision-title").textContent, /최종 승인/);
	const target = ui.get("decision-target").textContent;
	for (const field of [snapshot.title, snapshot.change_id, "4"])
		assert.ok(target.includes(field));
	const brief = ui.get("decision-brief").textContent;
	for (const field of [
		"출처",
		"통과",
		"현업",
		"domain",
		review.decisions[0].reason,
	])
		assert.ok(brief.includes(field), field);
	assert.equal(
		ui.connected().some((el) => el.tagName === "SVG" && !el.rootElement),
		false,
	);
	assert.equal(ui.get("decision-save").disabled, false);
	assert.equal(
		ui.calls.filter((call) => call.url.endsWith("/review")).length,
		1,
	);
	noWrites(ui);
});

test("a domain decision has no fabricated prior review and blocks an empty reason", async () => {
	const { ui } = await reviewFixture({ domain: true });
	ui.get("decision-APPROVE").onclick();
	await settle();
	assert.match(ui.get("decision-title").textContent, /현업 승인/);
	assert.doesNotMatch(ui.get("decision-brief").textContent, /현업 승인 사유/);
	assert.equal(ui.get("decision-save").disabled, false);
	ui.get("reason").value = "       a";
	submit(ui);
	assert.equal(ui.focused.id, "decision-error-summary");
	noWrites(ui);
});

test("a blocked final approval still permits an authorized rejection with current warnings", async () => {
	const { ui, review } = await reviewFixture();
	review.current_approval_eligibility = "BLOCKED";
	review.evaluation.current_gate_summary = "BLOCK";
	review.evaluation.gate_reasons = ["SOURCE_NOT_ELIGIBLE"];
	review.actions.release_approve = {
		allowed: false,
		reason: "SOURCE_NOT_ELIGIBLE",
	};
	ui.get("decision-REJECT").onclick();
	await settle();
	assert.equal(ui.get("decision-APPROVE").disabled, true);
	assert.match(ui.get("decision-title").textContent, /최종 반려/);
	assert.match(ui.get("decision-brief").textContent, /출처 요건 미충족/);
	assert.equal(ui.get("decision-save").disabled, false);
	noWrites(ui);
});

test("one manual review in flight can serve the decision and a failed read can be retried", async () => {
	let attempts = 0;
	const { ui } = await reviewFixture({
		read: (review) => (++attempts === 1 ? failure(503, "BUSY") : ok(review)),
	});
	const reading = ui.get("load-review").onclick();
	ui.get("decision-APPROVE").onclick();
	await reading;
	assert.equal(attempts, 1);
	assert.equal(ui.get("decision-save").disabled, true);
	assert.equal(ui.get("decision-retry").hidden, false);
	ui.get("decision-retry").onclick();
	await settle();
	assert.equal(attempts, 2);
	assert.equal(ui.get("decision-save").disabled, false);
	assert.equal(ui.get("decision-retry").hidden, true);
	noWrites(ui);
});

test("mismatched decision target, saved run, configuration or prior reviewer never authorizes submission", async () => {
	for (const corrupt of [
		(r) => {
			r.revision++;
		},
		(r) => {
			r.evaluation.run_id = "other";
		},
		(r) => {
			r.evaluation.run_config_sha256 = "c".repeat(64);
		},
		(r) => {
			r.evaluation.recorded_revision++;
		},
		(r) => {
			r.decisions[0].actor_id = "other";
		},
		(r) => {
			r.decisions[0].decision = "REJECT";
		},
		(r) => {
			r.decisions = [];
		},
		(r) => {
			r.actions.release_approve.allowed = false;
		},
	]) {
		const { ui, review } = await reviewFixture();
		corrupt(review);
		ui.get("decision-APPROVE").onclick();
		await settle();
		assert.equal(ui.get("decision-dialog").open, false);
		ui.get("reason").value = "stale form attempt";
		submit(ui);
		noWrites(ui);
	}
});

test("a role switch discards a pending decision and all of its private text", async () => {
	let finish;
	const pending = new Promise((resolve) => {
		finish = resolve;
	});
	const { ui, review } = await reviewFixture({ read: () => pending });
	ui.get("decision-APPROVE").onclick();
	ui.get("switch-role").onclick();
	finish(ok(review));
	await settle();
	assert.equal(ui.get("decision-dialog").open, false);
	for (const id of ["decision-target", "decision-brief", "review-record"])
		assert.equal(ui.get(id).textContent, "");
	noWrites(ui);
});
