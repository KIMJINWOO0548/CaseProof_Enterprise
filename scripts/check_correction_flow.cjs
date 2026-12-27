/* Exercise the workspace's own selection, review and create handlers with synthetic transport. */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { app, settle } = require("./check_submit_flow.cjs");

const preset = {
	label: "오차드",
	create_body: {
		title: "오차드 요청",
		suite_version_id: "suite-o",
		pack_version_id: "orchard",
	},
	case_inputs: [{ case_id: "case", claim_days: 30, case_context: {} }],
};
const other = {
	label: "하버",
	create_body: {
		title: "하버 요청",
		suite_version_id: "suite-h",
		pack_version_id: "harbor",
	},
};
const original = {
	...preset.create_body,
	title: "현업 <img src=x> 확인",
	tenant_id: "fictional",
	requester_id: "analyst",
	owner_id: "analyst",
	revision: 5,
	status: "REJECTED",
	change_id: "20516fb9-41b1-4151-8ae6-d9bba8bf9310",
	active_run_id: "run-o",
};
const draft = {
	...original,
	title: "시행일 수정",
	revision: 1,
	status: "DRAFT",
	active_run_id: null,
	change_id: "aa834770-6bfb-4cba-a409-c2e4ef99d792",
	parent_change_id: original.change_id,
	parent_relation: "CORRECTS_REJECTED",
};
const run = {
	id: "run-o",
	recorded_revision: 2,
	completion: "COMPLETE",
	gate_summary: "PASS",
	case_results: [],
};
const denial = {
	stage: "RELEASE",
	decision: "REJECT",
	actor_id: "approver",
	input_revision: 4,
	output_revision: 5,
	reason: "시행일 <svg> 적용 범위를 확인하세요.",
};
const review = {
	change_id: original.change_id,
	revision: 5,
	status: "REJECTED",
	historical_integrity: "VALID",
	evaluation: {
		run_id: run.id,
		gate_summary: "PASS",
		current_gate_summary: "PASS",
		gate_reasons: [],
	},
	actions: {},
	decisions: [
		{
			stage: "DOMAIN",
			decision: "APPROVE",
			output_revision: 4,
			actor_id: "reviewer",
			reason: "선행 승인 사유",
		},
		denial,
	],
};
const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
const submit = (ui) => ui.get("create-form").onsubmit({ preventDefault() {} });
const posts = (ui) =>
	ui.calls
		.filter((c) => c.method === "POST")
		.map((c) => JSON.parse(c.options.body));
const select = (ui, id) =>
	ui
		.connected()
		.find((e) => e.dataset.changeId === id)
		.onclick();
async function open({
	presets = [other, preset],
	queue = [original],
	read = () => ok(review),
} = {}) {
	const ui = await app({
		presets,
		queue,
		openFirst: false,
		createResponse: new Promise(() => {}),
		extraGet: (url) => {
			if (url.endsWith("/review")) return read();
			const snapshot = queue.find(
				(row) => url === "/api/v1/changes/" + row.change_id,
			);
			assert.ok(snapshot, "unexpected request " + url);
			return ok({
				historical_integrity: "VALID",
				snapshot,
				latest_run: snapshot.active_run_id ? run : null,
			});
		},
	});
	await select(ui, original.change_id);
	await settle();
	return ui;
}

for (const [scenario, presets] of [
	["absent", []],
	["wrong pack", [other]],
	[
		"wrong suite",
		[
			{
				...preset,
				create_body: { ...preset.create_body, suite_version_id: "different" },
			},
		],
	],
	[
		"changed candidate",
		[
			{
				...preset,
				create_body: {
					...preset.create_body,
					candidate_snapshot_id: "unrelated",
				},
			},
		],
	],
	["ambiguous", [preset, { ...preset, label: "중복 팩" }]],
]) {
	test(
		"corrections never fall back to an unrelated or ambiguous preset (" +
			scenario +
			")",
		async () => {
			const ui = await open({ presets });
			const action = ui.get("correct-change");
			assert.ok(action.disabled, "a unique source preset is required");
			assert.match(
				ui.get(action.getAttribute("aria-describedby")).textContent,
				/팩/,
			);
			action.onclick();
			assert.ok(!ui.get("create-dialog").open);
			submit(ui);
			assert.deepEqual(posts(ui), []);
		},
	);
}

test("only the current rejection is shown beside the action and carried into the dialog", async () => {
	const ui = await open();
	assert.ok(
		ui.get("correction-stages"),
		"rejection must identify the decision stage",
	);
	const steps = [...ui.get("correction-stages").children];
	assert.equal(steps.length, 4, "all workflow stages must remain visible");
	assert.ok(
		!steps.some((step) => step.getAttribute("aria-current") === "step"),
		"a rejection ends the workflow",
	);
	assert.match(ui.get("correction-stages").textContent, /최종.*반려/);
	assert.ok(ui.get("correction-reason").textContent.includes(denial.reason));
	assert.doesNotMatch(ui.get("correction-reason").textContent, /선행 승인/);
	ui.get("correct-change").onclick();
	const summary = ui.get("parent-description").textContent;
	for (const value of [original.title, original.change_id, denial.reason])
		assert.ok(summary.includes(value));
	assert.ok(ui.get("preset").disabled);
	submit(ui);
	await settle();
	assert.deepEqual(posts(ui), [
		{
			...preset.create_body,
			title: original.title + " · 수정",
			parent_change_id: original.change_id,
			parent_relation: "CORRECTS_REJECTED",
		},
	]);
});

test("the disabled picker cannot substitute a different pack at submit time", async () => {
	const ui = await open();
	ui.get("correct-change").onclick();
	ui.get("preset").value = "0";
	submit(ui);
	await settle();
	assert.deepEqual(posts(ui), []);
	assert.ok(ui.get("create-error").textContent);
});

test("an independent request never inherits a cancelled correction or stale preset relationship", async () => {
	const stale = {
		...other,
		create_body: {
			...other.create_body,
			parent_change_id: original.change_id,
			parent_relation: "CORRECTS_REJECTED",
		},
	};
	const ui = await open({ presets: [stale, preset] });
	ui.get("correct-change").onclick();
	ui.get("create-dialog").close();
	ui.get("new-change").onclick();
	assert.ok(!ui.get("preset").disabled);
	assert.equal(ui.get("parent-description").textContent, "");
	submit(ui);
	await settle();
	assert.deepEqual(posts(ui), [other.create_body]);
});

test("an empty workspace explains why a new request cannot be saved", async () => {
	const ui = await open({ presets: [] });
	ui.get("new-change").onclick();
	assert.ok(
		ui.get("create-error"),
		"provide an inline explanation in the open dialog",
	);
	assert.match(ui.get("create-error").textContent, /팩/);
	assert.ok(ui.get("save-change").disabled);
	submit(ui);
	assert.deepEqual(posts(ui), []);
});

test("child and parent links re-read the requested detail, preserving filters until explicitly cleared", async () => {
	const unrelated = {
		...draft,
		change_id: "33b818ff-adda-411d-b82e-0e4e913c407e",
		parent_relation: "REPLACES_DRAFT",
	};
	const ui = await open({ queue: [original, unrelated, draft] });
	ui.get("status-filter").value = "REJECTED";
	ui.get("status-filter").onchange();
	const children = ui.connected().filter((e) => e.dataset.correctionId);
	assert.deepEqual(
		children.map((e) => e.dataset.correctionId),
		[draft.change_id],
	);
	assert.ok(children[0].textContent.includes(draft.title));
	await children[0].onclick();
	assert.equal(ui.focused.id, "change-heading");
	assert.equal(ui.get("change-id").textContent, draft.change_id);
	assert.equal(ui.get("status-filter").value, "REJECTED");
	assert.equal(ui.get("show-current").hidden, false);
	ui.get("show-current").onclick();
	assert.equal(ui.focused.dataset.changeId, draft.change_id);
	assert.equal(ui.focused.getAttribute("aria-current"), "true");
	assert.equal(ui.get("show-current").hidden, true);
	assert.ok(ui.get("correction-parent").textContent.includes(original.title));
	await ui.get("correction-parent").onclick();
	assert.equal(ui.get("change-id").textContent, original.change_id);
});

test("a delayed review cannot leak the rejection into a different request", async () => {
	let finish;
	const late = new Promise((resolve) => {
		finish = resolve;
	});
	const ui = await open({ queue: [original, draft], read: () => late });
	assert.equal(ui.calls.filter((c) => c.url.endsWith("/review")).length, 1);
	await select(ui, draft.change_id);
	finish(ok(review));
	await settle();
	assert.equal(ui.get("correction-reason"), null);
	assert.ok(!ui.get("detail").textContent.includes(denial.reason));
	assert.equal(ui.get("correct-change"), null);
});

test("review retry clears a stale reason and shows a domain rejection only at its recorded revision", async () => {
	let next = ok({
		...review,
		decisions: [{ ...denial, stage: "DOMAIN", actor_id: "reviewer" }],
	});
	const ui = await open({ read: () => next });
	assert.match(ui.get("correction-stages").textContent, /현업 검토 반려/);
	next = {
		ok: false,
		status: 503,
		json: async () => ({ error: { code: "UNAVAILABLE" } }),
	};
	await ui.get("load-review").onclick();
	assert.ok(!ui.get("correction-reason").textContent.includes(denial.reason));
	assert.match(ui.get("correction-reason").textContent, /검토 기록/);
	next = ok({ ...review, decisions: [{ ...denial, output_revision: 4 }] });
	await ui.get("load-review").onclick();
	assert.ok(!ui.get("correction-reason").textContent.includes(denial.reason));
	assert.doesNotMatch(ui.get("correction-stages").textContent, /검토 반려/);
});

test("a revoked review clears both the selected request and any open correction", async () => {
	let finish;
	const late = new Promise((resolve) => {
		finish = resolve;
	});
	const ui = await open({ read: () => late });
	ui.get("correct-change").onclick();
	finish({
		ok: false,
		status: 403,
		json: async () => ({ error: { code: "FORBIDDEN" } }),
	});
	await settle();
	assert.ok(!ui.get("create-dialog").open);
	assert.equal(ui.get("parent-description").textContent, "");
	assert.equal(ui.get("correct-change"), null);
	submit(ui);
	assert.deepEqual(posts(ui), []);
});
