/* The live handlers run under a synthetic DOM and controlled CSV responses. */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { caseTemplate } = require("../service/static/v1.js");
const { app, settle } = require("./check_submit_flow.cjs");

const context = {
	contract_date: "2025-02-01",
	incident_date: "2025-02-02",
	claim_date: "2025-02-03",
	consultation_date: null,
	recorded_as_of: "2025-03-01T00:00:00.000000Z",
	rider_context_status: "CONFIRMED",
	riders: [],
};
const input = (case_id, claim_days) => ({
	case_id,
	claim_days,
	case_context: context,
});
const sample = input("case", 0);
const preset = {
	create_body: {
		suite_version_id: "suite",
		pack_version_id: "synthetic",
		candidate_snapshot_id: "candidate",
		source_bundle_id: "bundle",
		dataset_version_id: "dataset",
		evaluator_version_id: "evaluator",
	},
	case_inputs: [input("case", 30)],
};
const approved = (...rows) => ({
	ready: true,
	revision: 2,
	errors: [],
	errors_truncated: false,
	evaluation: { suite_version_id: "suite", case_inputs: rows },
});
const response = (data) => ({
	ok: true,
	status: 200,
	json: async () => ({ data }),
});
const preview = async (ui) => {
	ui.get("case-csv").files = [{ size: 128 }];
	ui.get("case-csv").onchange();
	await ui.get("case-csv-form").onsubmit({ preventDefault() {} });
};

test("a stale CSV check keeps an old pass blocked after clearing the file", async () => {
	for (const code of ["STALE_REVISION", "INVALID_STATUS"]) {
		const ui = await app({
			presets: [preset],
			csvResponse: () => ({
				ok: false,
				status: 409,
				json: async () => ({ error: { code } }),
			}),
		});
		await preview(ui);
		assert.match(ui.get("case-csv-result").textContent, /최신 상태/);
		ui.get("case-csv").files = [];
		ui.get("case-csv").onchange();
		assert.ok(ui.get("submit-change").disabled);
		assert.ok(ui.get("evaluate").disabled);
		assert.ok(ui.get("refresh-current"));
		assert.match(ui.get("latest-evaluation-title").textContent, /열어 둔/);
	}
});

for (const mode of ["manual", "csv"]) {
	test(`saving a ${mode} evaluation keeps the chosen input visible and unchanged until the response`, async () => {
		const ui = await app({
			initial: "NO_RUN",
			uncertainEvaluation: true,
			presets: [preset],
			csvResponse: () => response({ ...approved(sample), revision: 1 }),
		});
		const typed = ui.get("case-0");
		typed.value = "17";
		ui.get("case-form").oninput();
		if (mode === "csv") {
			await preview(ui);
			ui.get("evaluate-case-csv").onclick();
		} else {
			ui.get("case-form").onsubmit({ preventDefault() {} });
		}
		for (const id of [
			"case-0",
			"case-csv",
			"clear-case-csv",
			"preview-case-csv",
			"download-case-template",
		]) {
			assert.ok(ui.get(id).disabled, id);
		}
		assert.equal(typed.value, "17");
		assert.match(
			ui.get("message").textContent,
			mode === "csv" ? /점검한 CSV/ : /입력란의 답변 일수/,
		);
		assert.match(
			ui.get(mode === "csv" ? "evaluate-case-csv" : "evaluate").textContent,
			/평가 기록 중/,
		);
		await settle();
		assert.equal(ui.get("retry-request").disabled, false);
		await ui.get("retry-request").onclick();
		await settle();
		const writes = ui.calls.filter(
			(call) => call.method === "POST" && call.url.endsWith("/evaluation-runs"),
		);
		assert.equal(writes.length, 2);
		assert.deepEqual(writes[0], writes[1]);
		assert.equal(
			JSON.parse(writes[0].options.body).case_inputs[0].claim_days,
			mode === "csv" ? 0 : 17,
		);
		assert.equal(ui.get("case-0").disabled, false);
		assert.equal(ui.get("case-csv").disabled, false);
		assert.equal(ui.get("preview-case-csv").disabled, false);
		assert.equal(ui.get("evaluate").textContent, "전체 사례 평가");
		assert.equal(ui.get("evaluate-case-csv").textContent, "점검한 사례로 평가");
	});
}

test("the template includes the registered context as one quoted field and no request metadata", () => {
	const csv = caseTemplate([sample, input("next-1", 9999)]);
	assert.equal(
		csv,
		"case_id,claim_days,case_context\r\n" +
			["case,0,", "next-1,9999,"]
				.map(
					(prefix) =>
						prefix +
						'"' +
						JSON.stringify(context).replaceAll('"', '""') +
						'"\r\n',
				)
				.join(""),
	);
	assert.doesNotMatch(csv, /suite|profile|title|token/i);
});

test("a registered timestamp may include a valid explicit UTC offset", () => {
	const registered = (recorded_as_of) =>
		caseTemplate([{ ...sample, case_context: { ...context, recorded_as_of } }]);
	assert.ok(registered("2025-02-28T15:00:00-09:00"));
	assert.equal(registered("2025-02-28T15:00:00+24:00"), null);
});

test("unsafe, repeated and unbounded template fields produce no download", () => {
	for (const row of [
		input("=1+1", 2),
		input("safe\n=2", 2),
		input("@x", 2),
		input("safe", -1),
		input("safe", 10000),
		{ ...sample, case_context: null },
		{ ...sample, case_context: { unknown: "private" } },
	]) {
		assert.equal(caseTemplate([row]), null);
	}
	assert.equal(caseTemplate([]), null);
	assert.equal(caseTemplate([sample, sample]), null);
	assert.equal(
		caseTemplate(Array.from({ length: 1001 }, (_, i) => input("id-" + i, 1))),
		null,
	);
});

test("only one matching registered snapshot may supply the template and manual form", async () => {
	const valid = await app({ presets: [preset] });
	assert.ok(valid.get("download-case-template"));
	for (const presets of [
		[],
		[preset, preset],
		[
			{
				...preset,
				create_body: { ...preset.create_body, source_bundle_id: "elsewhere" },
			},
		],
	]) {
		const ui = await app({ presets });
		assert.equal(ui.get("download-case-template"), null);
		assert.equal(ui.get("case-form"), null);
		assert.ok(
			ui.get("case-csv"),
			"authorised CSV-only workflows stay available",
		);
	}
});

test("choosing a CSV suspends manual evaluation and an earlier PASS without erasing edits", async () => {
	const ui = await app();
	const manual = ui.get("case-0"),
		inputFile = ui.get("case-csv");
	manual.value = "19";
	ui.get("case-form").oninput();
	inputFile.files = [{ size: 128 }];
	inputFile.onchange();
	assert.ok(ui.get("evaluate").disabled);
	assert.ok(manual.readOnly);
	ui.get("case-form").onsubmit({ preventDefault() {} });
	await settle();
	assert.ok(ui.calls.every((c) => c.method === "GET"));
	ui.get("clear-case-csv").onclick();
	assert.equal(inputFile.value, "");
	assert.equal(manual.value, "19");
	assert.equal(manual.readOnly, false);
	assert.equal(ui.get("evaluate").disabled, false);
	assert.ok(ui.get("submit-change").disabled);
});

test("a valid preview exposes the precise evaluated days and context before a separate submit", async () => {
	const ui = await app({
		presets: [preset],
		csvResponse: () => response(approved(sample)),
	});
	await preview(ui);
	const text = ui.get("case-csv-result").textContent;
	for (const part of [
		"case",
		"0일",
		"기본값 30일",
		"사고일",
		"2025-02-02",
		"특약",
		"2025-03-01",
	]) {
		assert.ok(text.includes(part), part);
	}
	assert.equal(ui.get("evaluate-case-csv").disabled, false);
	assert.equal(ui.get("submit-change").disabled, true);
	assert.deepEqual(
		ui.calls
			.filter((c) => c.method === "POST")
			.map((c) => c.url.split("/").at(-1)),
		["preview-csv"],
	);
	assert.equal(ui.stored.size, 0);
	ui.get("case-csv").files = [{ size: 129 }];
	ui.get("case-csv").onchange();
	assert.ok(ui.get("evaluate-case-csv").disabled);
	assert.equal(ui.get("case-csv-result").textContent, "");
});

test("the case selector follows case ID despite a different order in the registered preset", async () => {
	const other = {
		...input("new", 9999),
		case_context: { ...context, rider_context_status: "UNKNOWN" },
	};
	const ui = await app({
		presets: [
			{ ...preset, case_inputs: [input("new", 3), ...preset.case_inputs] },
		],
		csvResponse: () => response(approved(sample, other)),
	});
	await preview(ui);
	const picker = ui.get("csv-case-selector");
	assert.equal(picker.value, "case");
	picker.value = "new";
	picker.onchange();
	const text = ui.get("csv-case-detail").textContent;
	assert.match(text, /9999일/);
	assert.match(text, /기본값 3일/);
	assert.match(text, /확인되지 않/);
	assert.doesNotMatch(text, /30일/);
});

test("a mismatched set, invalid days, duplicate or stale response never authorizes evaluation", async () => {
	for (const data of [
		approved(),
		approved(input("different", 0)),
		approved(sample, sample),
		approved(input("case", "0")),
		approved(input("case", 10000)),
		approved({ ...sample, case_context: null }),
		{ ...approved(sample), revision: 1 },
		{ ...approved(sample), errors_truncated: true },
	]) {
		const ui = await app({ csvResponse: () => response(data) });
		await preview(ui);
		assert.ok(ui.get("evaluate-case-csv").disabled, JSON.stringify(data));
		assert.equal(ui.get("csv-case-detail"), null);
	}
});

test("the error points to its exact location and suggests a repair", async () => {
	const ui = await app({
		csvResponse: () =>
			response({
				ready: false,
				revision: 2,
				evaluation: null,
				errors_truncated: false,
				errors: [{ row: 2, column: "claim_days", code: "INVALID_INTEGER" }],
			}),
	});
	await preview(ui);
	const text = ui.get("case-csv-result").textContent;
	assert.match(text, /2행 · claim_days · INVALID_INTEGER/);
	assert.match(text, /0.*9999.*정수/);
	assert.ok(ui.get("evaluate-case-csv").disabled);
});

test("preview and export keep leap dates and show which evidence confirms each rider", async () => {
	const code = "SYN-2";
	const reference = "4849e6bf-1570-461c-b231-20e7b0b45923";
	const rider = {
		code,
		enrolled_from: "2024-02-29",
		enrolled_to: null,
		confirmation_evidence_id: reference,
	};
	const row = { ...sample, case_context: { ...context, riders: [rider] } };
	assert.ok(caseTemplate([row]).includes(reference));
	const ui = await app({ csvResponse: () => response(approved(row)) });
	await preview(ui);
	const detail = ui.get("csv-case-detail").textContent;
	assert.match(detail, /SYN-2.*2024-02-29/);
	const group = ui.get("csv-case-detail").children.at(-1);
	assert.equal(group.getAttribute("aria-label"), "특약 1");
	assert.deepEqual(
		group.children.map((element) => element.textContent),
		[
			"특약 코드",
			code,
			"가입일",
			"2024-02-29",
			"종료일",
			"미입력",
			"확인 근거",
			reference,
		],
	);
	assert.ok(detail.includes(reference));
	assert.equal(ui.get("evaluate-case-csv").disabled, false);
});

test("reject malformed dates, partial riders and unrelated fields before using a CSV preview", async () => {
	const rider = {
		code: "R",
		enrolled_from: "2024-02-29",
		enrolled_to: null,
		confirmation_evidence_id: null,
	};
	for (const change of [
		{ incident_date: "2025-02-29" },
		{ contract_date: "0000-01-01" },
		{ claim_date: "20250202" },
		{ recorded_as_of: "2025-02-02T55:30:00Z" },
		{ riders: [{ code: "missing" }] },
		{ riders: [{ ...rider, enrolled_to: "2024-02-29" }] },
		{ riders: [{ ...rider, confirmation_evidence_id: "bad" }] },
		{ riders: [{ ...rider, extra: "undisclosed" }] },
	]) {
		const row = { ...sample, case_context: { ...context, ...change } };
		assert.equal(caseTemplate([row]), null, JSON.stringify(change));
		const ui = await app({ csvResponse: () => response(approved(row)) });
		await preview(ui);
		assert.ok(ui.get("evaluate-case-csv").disabled);
		assert.equal(ui.get("csv-case-detail"), null);
	}
});

test("only a complete normalized server preview can become the evaluation body", async () => {
	const extra = approved(sample);
	extra.evaluation.other = 1;
	for (const result of [
		extra,
		approved({ ...sample, unexpected: true }),
		approved({ ...sample, case_context: {} }),
		...[
			"2025-03-01",
			"2025-03-01T00:00:00",
			"2025-03-01T00:00:00.1234567Z",
			"2025-03-01T09:00:00+09:00",
		].map((recorded_as_of) =>
			approved({ ...sample, case_context: { ...context, recorded_as_of } }),
		),
	]) {
		const ui = await app({ csvResponse: () => response(result) });
		await preview(ui);
		assert.ok(ui.get("evaluate-case-csv").disabled);
		assert.equal(ui.get("csv-case-detail"), null);
		ui.get("evaluate-case-csv").onclick();
		assert.ok(
			ui.calls.every(
				(call) => call.method !== "POST" || call.url.endsWith("/preview-csv"),
			),
		);
	}
});

test("a delayed preview cannot re-enable a cleared file", async () => {
	let finish;
	const ui = await app({
		csvResponse: () =>
			new Promise((resolve) => {
				finish = resolve;
			}),
	});
	const inflight = preview(ui);
	await settle();
	ui.get("clear-case-csv").onclick();
	finish(response(approved(sample)));
	await inflight;
	assert.equal(ui.get("case-csv-result").textContent, "");
	assert.ok(ui.get("evaluate-case-csv").disabled);
});
