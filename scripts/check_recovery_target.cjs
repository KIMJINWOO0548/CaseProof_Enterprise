const assert = require("node:assert/strict");
const { test } = require("node:test");
const { RequestClient } = require("../service/static/v1.js");
const { app, settle } = require("./check_submit_flow.cjs");

const actor = { tenant_id: "fictional", actor_id: "analyst" };
const changeId = "1289d7e7-a2c4-4bda-a832-232c9688fd60";
const original = {
	version: 1,
	context: "a".repeat(64),
	key: "synthetic_key_a",
	path: "/api/v1/changes/" + changeId + "/submit",
	body: "{}",
	revision: 2,
};
const missing = {
	ok: false,
	status: 404,
	json: async () => ({ error: { code: "NOT_FOUND" } }),
};
const success = {
	ok: true,
	status: 200,
	json: async () => ({
		data: { change_id: changeId, revision: 3 },
		result_revision: 3,
		replayed: true,
		original_status: 200,
	}),
};

function clientWithStorage(onRequest, exclusive) {
	let value = JSON.stringify(original);
	const storage = {
		getItem: () => value,
		setItem: (_, text) => {
			value = text;
		},
		removeItem: () => {
			value = null;
		},
	};
	const replace = (patch) => {
		value = JSON.stringify({ ...original, ...patch });
	};
	const calls = [];
	const client = new RequestClient(
		(url, options) => {
			calls.push([options.method || "GET", url]);
			return onRequest(replace);
		},
		() => storage,
		exclusive,
	);
	client.connect("synthetic", actor, original.context);
	return { client, replace, calls };
}

test("a stale recovery click cannot operate on a replacement in the same actor slot", async () => {
	const ui = await app({ initial: "NO_RUN", uncertainEvaluation: true });
	ui.get("case-form").onsubmit({ preventDefault() {} });
	await settle();
	const [scope, value] = [...ui.stored.entries()][0];
	const calls = ui.calls.length;
	// Another tab resolved A and left B. This tab has not processed the storage event.
	const replacement = { ...JSON.parse(value), key: "synthetic_key_b" };
	ui.stored.set(scope, JSON.stringify(replacement));
	await ui.get("retry-request").onclick();
	await settle();
	assert.equal(
		ui.calls.length,
		calls,
		"no GET, mutation or detail fetch for another request",
	);
	assert.equal(ui.get("pending-key").textContent, replacement.key);
	assert.deepEqual(JSON.parse(ui.stored.get(scope)), replacement);
	assert.match(ui.get("message").textContent, /바뀌/);
});

test("the recovery notice identifies the command without copying the original body", async () => {
	const ui = await app({ initial: "NO_RUN", uncertainEvaluation: true });
	ui.get("case-form").onsubmit({ preventDefault() {} });
	await settle();
	assert.match(ui.get("pending-operation").textContent, /평가/);
	assert.ok(ui.get("pending-target").textContent.includes(changeId));
	assert.match(ui.get("pending-target").textContent, /개정 1/);
	assert.match(ui.get("recovery-message").textContent, /다시 보냅니다/);
	assert.doesNotMatch(
		ui.get("pending-target").textContent,
		/claim_days|synthetic-fixture-only/,
	);
	ui.get("switch-role").onclick();
	for (const id of ["pending-target", "pending-operation", "pending-key"])
		assert.equal(ui.get(id).textContent, "");
});

test("every field of the displayed request is rechecked after acquiring the lock", async () => {
	for (const patch of [
		{ key: "synthetic_key_b" },
		{ revision: 4 },
		{ body: '{"changed":true}' },
		{ path: original.path.replace("/submit", "/release-decision") },
	]) {
		let replaceWhileWaiting;
		const { client, calls, replace } = clientWithStorage(
			() => success,
			async (_, action) => {
				replaceWhileWaiting();
				return action();
			},
		);
		replaceWhileWaiting = () => replace(patch);
		await assert.rejects(client.retry(client.pending()), /바뀌/);
		assert.deepEqual(calls, []);
		assert.deepEqual(client.pending(), { ...original, ...patch });
	}
});

test("a replaced slot survives both a late retrieval and an authorized miss without resending", async () => {
	for (const reply of [success, missing]) {
		const { client, calls } = clientWithStorage((replace) => {
			replace({ key: "synthetic_key_b" });
			return reply;
		});
		await assert.rejects(client.retry(client.pending()), /바뀌/);
		assert.deepEqual(calls, [["GET", "/api/v1/mutations/" + original.key]]);
		assert.equal(client.pending().key, "synthetic_key_b");
	}
});

test("a late POST response cannot remove a newer saved request", async () => {
	let reads = 0;
	const { client, calls } = clientWithStorage((replace) => {
		if (++reads === 1) return missing;
		replace({ key: "synthetic_key_b" });
		return success;
	});
	await assert.rejects(client.retry(client.pending()), /바뀌/);
	assert.deepEqual(calls, [
		["GET", "/api/v1/mutations/" + original.key],
		["POST", original.path],
	]);
	assert.equal(client.pending().key, "synthetic_key_b");
});
