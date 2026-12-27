/* A later GET of saved runs can supersede the open detail without a navigation. */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { app, settle } = require("./check_submit_flow.cjs");
const reply = (data) => ({
	ok: true,
	status: 200,
	json: async () => ({ data }),
});

function deferred() {
	let resolve;
	const promise = new Promise((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

async function reopenDuringWrite({ lateRead, conflict, alreadyCurrent }) {
	const save = deferred();
	const read = deferred();
	const ui = await app({
		evaluationResponse: save.promise,
		reread: (number, data) => {
			if (number > 2 || alreadyCurrent) {
				data.snapshot.revision = 3;
				data.snapshot.active_run_id = "run-3";
				data.latest_run = {
					...data.latest_run,
					id: "run-3",
					gate_summary: "BLOCK",
				};
				return reply(data);
			}
			return lateRead ? read.promise : reply(data);
		},
	});
	const opened = ui.current;
	const id = opened.snapshot.change_id;
	ui.get("case-0").value = "17";
	ui.get("case-form").onsubmit({ preventDefault() {} });
	await settle();
	const select = ui.connected().find((e) => e.dataset.changeId === id);
	const opening = select.onclick();
	if (!lateRead) await opening;
	save.resolve(
		conflict
			? {
					ok: false,
					status: 409,
					json: async () => ({ error: { code: "STALE_REVISION" } }),
				}
			: {
					ok: true,
					status: 201,
					json: async () => ({
						data: { change_id: id, revision: 3 },
						result_revision: 3,
						replayed: false,
					}),
				},
	);
	await settle();
	if (lateRead) {
		read.resolve(reply(opened));
		await opening;
	}
	return ui;
}

for (const lateRead of [false, true]) {
	for (const conflict of [false, true]) {
		test(`reopening the same request with GET ${lateRead ? "after" : "before"} a ${conflict ? "conflict" : "commit"} never restores stale PASS`, async () => {
			const ui = await reopenDuringWrite({ lateRead, conflict });
			assert.ok(ui.get("submit-change").disabled);
			assert.ok(ui.get("evaluate").disabled);
			assert.ok(ui.get("refresh-current"));
			await ui.get("refresh-current").onclick();
			assert.match(ui.get("detail").textContent, /Revision 3/);
			assert.ok(ui.get("submit-change").disabled);
			assert.equal(ui.get("evaluate").disabled, false);
			assert.equal(ui.calls.filter((c) => c.method === "POST").length, 1);
		});
	}
}

test("a reopened request already showing the committed revision stays editable", async () => {
	const ui = await reopenDuringWrite({ alreadyCurrent: true });
	assert.match(ui.get("detail").textContent, /Revision 3/);
	assert.equal(ui.get("refresh-current"), null);
	assert.equal(ui.get("evaluate").disabled, false);
});
const older = {
	id: "run-2",
	recorded_revision: 2,
	completion: "COMPLETE",
	gate_summary: "PASS",
};
const newer = {
	id: "run-3",
	recorded_revision: 3,
	completion: "COMPLETE",
	gate_summary: "BLOCK",
};
const history = (...runs) =>
	reply({
		schema: "evaluation_run_history_v1",
		runs,
		total_runs: runs.length,
		limit: 100,
		truncated: false,
	});

test("an unverified history or changed workspace cannot restore the previous pass", async () => {
	for (const code of ["AUDIT_INTEGRITY_FAILURE", "REQUEST_CONTEXT_CHANGED"]) {
		const ui = await app({
			extraGet: () => ({
				ok: false,
				status: 409,
				json: async () => ({ error: { code } }),
			}),
		});
		await ui.get("load-run-history").onclick();
		assert.equal(!!ui.get("submit-change"), false, code);
		assert.equal(ui.get("change-heading"), null);
		assert.match(ui.get("message").textContent, new RegExp(code));
	}
});

test("submission waits for an in-flight history check and resumes on the same saved run", async () => {
	let finish;
	const ui = await app({
		extraGet: () =>
			new Promise((resolve) => {
				finish = resolve;
			}),
	});
	const read = ui.get("load-run-history").onclick();
	assert.ok(ui.get("submit-change").disabled);
	assert.match(ui.get("submit-help").textContent, /확인 중/);
	finish(history(older));
	await read;
	assert.equal(ui.get("submit-change").disabled, false);
	assert.doesNotMatch(ui.get("submit-help").textContent, /확인 중/);
	assert.ok(ui.calls.every((call) => call.method === "GET"));
});

test("a newer saved result blocks the old PASS until an authorized re-read of the detail", async () => {
	let list = history(newer, older);
	const ui = await app({ extraGet: () => list });
	await ui.get("load-run-history").onclick();
	const submit = ui.get("submit-change");
	assert.ok(submit.disabled);
	assert.ok(ui.get("evaluate").disabled);
	assert.match(ui.get("run-result").textContent, /열어 둔 평가/);
	assert.doesNotMatch(ui.get("run-result").textContent, /최신 평가/);
	assert.match(ui.get("submit-help").textContent, /다시/);
	assert.match(ui.get("history-update").textContent, /개정 3/);
	assert.ok(ui.get("compare-runs"), "saved comparisons remain read-only");
	ui.get("case-form").oninput();
	assert.ok(submit.disabled, "form events cannot silently re-open submission");
	list = history(older);
	await ui.get("load-run-history").onclick();
	assert.ok(
		submit.disabled,
		"a second history read cannot clear a known stale selection",
	);
	await submit.onclick();
	await settle();
	assert.ok(
		ui.calls.every((call) => call.method === "GET"),
		"stale click must not submit",
	);
});

test("a newer evidence revision blocks the open PASS without an extra history read", async () => {
	let revision = 2;
	const ui = await app({
		extraGet: (url) => {
			assert.ok(url.endsWith("/evidence"));
			return reply({
				historical_integrity: "VALID",
				immutable_refs: {
					change_revision_refs: Array.from({ length: revision }, (_, i) => ({
						change_id: ui.current.snapshot.change_id,
						revision: i + 1,
					})),
				},
			});
		},
	});
	await ui.get("load-evidence").onclick();
	assert.equal(ui.get("submit-change").disabled, false);
	revision = 3;
	const before = ui.calls.length;
	await ui.get("load-evidence").onclick();
	assert.ok(ui.get("submit-change").disabled);
	assert.ok(ui.get("evaluate").disabled);
	assert.equal(ui.calls.length, before + 1);
	assert.match(ui.get("evidence").textContent, /개정 3/);
	assert.ok(ui.get("refresh-current"));
	await ui.get("submit-change").onclick();
	assert.ok(ui.calls.every((call) => call.method === "GET"));
	ui.get("case-0").value = "17";
	ui.current.snapshot = {
		...ui.current.snapshot,
		active_run_id: newer.id,
		revision: 3,
	};
	ui.current.latest_run = { ...ui.current.latest_run, ...newer };
	await ui.get("reopen-from-evidence").onclick();
	assert.match(ui.get("detail").textContent, /Revision 3/);
	assert.equal(ui.get("case-0").value, "17");
	assert.equal(ui.get("evaluate").disabled, false);
	assert.ok(ui.get("submit-change").disabled);
	assert.ok(ui.calls.every((call) => call.method === "GET"));
});

test("a later authorized draft review preserves typed answers without granting any new action", async () => {
	const ui = await app({
		extraGet: () =>
			reply({
				...ui.current.snapshot,
				historical_integrity: "VALID",
				revision: 3,
				evaluation: { ...newer, run_id: newer.id },
				actions: { evaluate: { allowed: true }, submit: { allowed: false } },
			}),
	});
	const input = ui.get("case-0");
	input.value = "17";
	ui.get("case-form").oninput();
	await ui.get("load-review").onclick();
	assert.equal(ui.get("case-0")?.value, "17");
	assert.ok(ui.get("evaluate").disabled);
	assert.ok(ui.get("submit-change").disabled);
	assert.match(ui.get("review-record").textContent, /개정 3/);
	ui.current.snapshot = {
		...ui.current.snapshot,
		active_run_id: newer.id,
		revision: 3,
	};
	ui.current.latest_run = { ...ui.current.latest_run, ...newer };
	await ui.get("reopen-from-review").onclick();
	assert.equal(ui.get("case-0").value, "17");
	assert.equal(ui.get("evaluate").disabled, false);
	assert.ok(ui.get("submit-change").disabled);
	assert.ok(ui.calls.every((call) => call.method === "GET"));
});

test("a later review cannot retain draft inputs for another request or a revoked analyst", async () => {
	for (const change of [
		{ change_id: "other" },
		{ actions: { evaluate: { allowed: false } } },
	]) {
		const ui = await app({
			extraGet: () =>
				reply({
					...ui.current.snapshot,
					historical_integrity: "VALID",
					revision: 3,
					evaluation: { ...newer, run_id: newer.id },
					actions: { evaluate: { allowed: true } },
					...change,
				}),
		});
		ui.get("case-0").value = "17";
		await ui.get("load-review").onclick();
		assert.equal(ui.get("case-0"), null);
		assert.equal(ui.get("submit-change"), null);
		assert.equal(ui.get("reopen-from-review"), null);
		assert.ok(ui.calls.every((call) => call.method === "GET"));
	}
});

test("reload updates the selected row, preserves edited days on the same suite and uses the new revision", async () => {
	const ui = await app({ extraGet: () => history(newer, older) });
	const input = ui.get("case-0");
	input.value = "17";
	ui.get("case-form").oninput();
	await ui.get("load-run-history").onclick();
	ui.current.snapshot = {
		...ui.current.snapshot,
		active_run_id: newer.id,
		revision: 3,
	};
	ui.current.latest_run = { ...ui.current.latest_run, ...newer };
	ui.get("refresh-current").focus();
	await ui.get("refresh-current").onclick();
	assert.equal(ui.reads, 2);
	assert.match(ui.get("detail").textContent, /Revision 3/);
	assert.match(ui.get("queue").textContent, /Revision 3/);
	assert.equal(ui.get("case-0").value, "17");
	assert.ok(ui.get("submit-change").disabled);
	assert.equal(ui.get("evaluate").disabled, false);
	assert.equal(ui.focused.id, "change-heading");
	assert.ok(ui.calls.every((call) => call.method === "GET"));
	assert.equal(ui.stored.size, 0);
});

test("opening the first run from another tab also supersedes an unevaluated draft", async () => {
	const ui = await app({ initial: "NO_RUN", extraGet: () => history(older) });
	await ui.get("load-run-history").onclick();
	assert.ok(ui.get("evaluate").disabled);
	assert.ok(ui.get("refresh-current"));
});

test("missing history or conflicting metadata for a displayed run cannot certify a previous PASS", async () => {
	for (const list of [
		history(),
		history({ ...older, gate_summary: "BLOCK" }),
		history({ ...older, recorded_revision: 9 }),
	]) {
		const ui = await app({ extraGet: () => list });
		await ui.get("load-run-history").onclick();
		assert.ok(ui.get("submit-change").disabled);
		assert.ok(ui.get("refresh-current"));
	}
});

test("failed reauthorization discards both typed input and outdated detail", async () => {
	const ui = await app({
		rejection: { status: 409, code: "STALE_REVISION" },
		refreshStatus: 403,
		extraGet: () => history(newer, older),
	});
	ui.get("case-0").value = "13";
	await ui.get("load-run-history").onclick();
	await ui.get("refresh-current").onclick();
	assert.equal(ui.get("case-0"), null);
	assert.equal(ui.get("submit-change"), null);
	assert.match(ui.get("message").textContent, /403/);
	assert.ok(ui.calls.every((call) => call.method === "GET"));
});

test("leaving the selection invalidates the old refresh control", async () => {
	const ui = await app({ extraGet: () => history(newer, older) });
	await ui.get("load-run-history").onclick();
	const detached = ui.get("refresh-current");
	ui.get("switch-role").onclick();
	const count = ui.calls.length;
	await detached.onclick();
	assert.equal(ui.calls.length, count);
	assert.equal(ui.get("change-heading"), null);
});
