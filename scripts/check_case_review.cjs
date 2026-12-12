/* Real v1 handlers with controlled read responses. No browser or database required. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { app, settle } = require('./check_submit_flow.cjs');

const response = data => ({ ok: true, json: async () => ({ data }) });
const hash = 'a'.repeat(64);
const runOverrides = { recorded_revision: 2, run_input_sha256: hash,
  case_results: [{ case_id: 'case', complete: true, verdict: 'FAIL', resolution_status: 'RESOLVED' }] };
const report = {
  version: 1, availability: 'AVAILABLE', run_id: 'run-2', ...runOverrides,
  cases: [{ case_id: 'case', verdict: 'FAIL', complete: true, selected_rule_id: 'rule-A',
    basis_date: '2025-02-01', recorded_as_of: '2025-03-01T00:00:00.000000Z',
    reason_codes: [], candidates: [], tie_rule_ids: [] }],
  clauses: [{ rule_id: 'rule-A', clause_id: '<img src=x onerror=bad()>', policy_version: 'policy-v2', case_ids: ['case'] }],
};

test('creating a request focuses its refreshed heading without adding it to the tab order', async () => {
  const ui = await app({ openFirst: false, createResponse: Promise.resolve() });
  ui.get('new-change').focus();
  ui.get('new-change').onclick();
  ui.get('create-form').onsubmit({ preventDefault() {} });
  await settle();
  assert.equal(ui.focused.id, 'change-heading');
  assert.equal(ui.focused.tabIndex, -1);
  assert.equal(ui.focused.getAttribute('aria-describedby'), 'change-status');
  assert.equal(ui.focused.textContent, ui.current.snapshot.title);
});

test('a delayed successful save leaves a newly focused search field alone', async () => {
  let finish;
  const createResponse = new Promise(resolve => { finish = resolve; });
  const ui = await app({ openFirst: false, createResponse });
  ui.get('new-change').onclick();
  ui.get('create-form').onsubmit({ preventDefault() {} });
  ui.get('search').focus();
  finish();
  await settle();
  assert.ok(ui.get('case-0'));
  assert.equal(ui.focused.id, 'search');
});

test('a selected failure reads its exact saved clause without posting or fetching history', async () => {
  const ui = await app({ initial: 'BLOCK', runOverrides, extraGet: url => {
    assert.ok(url.endsWith('/evaluation-runs/run-2/coverage'));
    return response(report);
  } });
  assert.equal(ui.calls.length, 3);
  assert.ok(ui.get('inspect-case-0'), 'missing latest-case control');
  await ui.get('inspect-case-0').onclick();
  const text = ui.get('case-proof').textContent;
  for (const part of ['<img', 'rule-A', 'policy-v2', '2025-02-01', '2025-03-01']) assert.ok(text.includes(part), part);
  assert.ok(!ui.connected().some(el => el.tagName === 'IMG'));
  assert.equal(ui.calls.length, 4);
  assert.ok(ui.calls.every(call => call.method === 'GET'));
  assert.ok(ui.get('submit-change').disabled);
});

test('mismatched run, revision, input, verdict, duplicate case or unrelated clause is withheld', async () => {
  for (const patch of [{ run_id: 'wrong' }, { recorded_revision: 3 }, { run_input_sha256: 'b'.repeat(64) },
    { cases: [{ ...report.cases[0], verdict: 'PASS' }] }, { cases: [...report.cases, ...report.cases] },
    { clauses: [{ ...report.clauses[0], case_ids: ['other'] }] }]) {
    const ui = await app({ initial: 'BLOCK', runOverrides, extraGet: () => response({ ...report, ...patch }) });
    await ui.get('inspect-case-0').onclick();
    assert.doesNotMatch(ui.get('case-proof').textContent, /policy-v2|2025-02-01/);
    assert.match(ui.get('case-proof').textContent, /일치/);
  }
});

test('no saved coverage is distinguished from a failed evaluation', async () => {
  const ui = await app({ initial: 'BLOCK', runOverrides, extraGet: () =>
    response({ version: 1, availability: 'UNAVAILABLE', run_id: 'run-2', reason: 'NO_SAVED_COVERAGE' }) });
  await ui.get('inspect-case-0').onclick();
  assert.match(ui.get('case-proof').textContent, /기록이 없습니다/);
  assert.ok(ui.get('submit-change').disabled);
});

test('a manual edit or CSV selection prevents accidental submission of an earlier PASS', async () => {
  const ui = await app();
  const submit = ui.get('submit-change');
  assert.equal(submit.disabled, false);
  ui.get('case-0').value = '29';
  ui.get('case-form').oninput();
  assert.ok(submit.disabled);
  assert.match(ui.get('submit-help').textContent, /다시 평가/);
  ui.get('case-0').value = '30';
  ui.get('case-form').oninput();
  assert.equal(submit.disabled, false);
  ui.get('case-csv').files = [{}];
  ui.get('case-csv').onchange();
  assert.ok(submit.disabled);
  ui.get('case-csv').files = [];
  ui.get('case-csv').onchange();
  assert.equal(submit.disabled, false);
  assert.ok(ui.calls.every(call => call.method === 'GET'));
});

test('an older evidence response cannot overwrite a newer one', async () => {
  let finish;
  const first = new Promise(resolve => { finish = resolve; });
  let reads = 0;
  const ui = await app({ extraGet: () => ++reads === 1 ? first : response({ envelope_sha256: 'new' }) });
  const old = ui.get('load-evidence').onclick();
  await ui.get('load-evidence').onclick();
  finish(response({ envelope_sha256: 'old' }));
  await old;
  assert.match(ui.get('evidence').textContent, /new/);
  assert.doesNotMatch(ui.get('evidence').textContent, /old/);
});

test('current submission denial survives editing and resetting form values', async () => {
  const ui = await app({ extraGet: url => {
    assert.ok(url.endsWith('/review'));
    return response({ ...ui.current.snapshot, historical_integrity: 'VALID', decisions: [],
      current_approval_eligibility: 'BLOCKED', actions: { submit: { allowed: false, reason: 'RELEASE_GATE_BLOCKED' } },
      evaluation: { run_id: 'run-2', gate_summary: 'PASS', current_gate_summary: 'BLOCK', gate_reasons: ['SOURCE_NOT_ELIGIBLE'] } });
  } });
  await ui.get('load-review').onclick();
  assert.match(ui.get('review-record').textContent, /출처 요건 미충족/);
  ui.get('case-form').oninput();
  assert.ok(ui.get('submit-change').disabled);
  assert.ok(ui.calls.every(call => call.method === 'GET'));
});

test('revoked read clears detail and a delayed second panel cannot restore it', async () => {
  let finish;
  const delayed = new Promise(resolve => { finish = resolve; });
  const ui = await app({ initial: 'BLOCK', runOverrides, extraGet: url => url.endsWith('/coverage') ? delayed :
    { ok: false, status: 403, json: async () => ({ error: { code: 'FORBIDDEN' } }) } });
  const pending = ui.get('inspect-case-0').onclick();
  await ui.get('load-review').onclick();
  finish(response(report));
  await pending;
  assert.equal(ui.get('case-proof'), null);
  assert.equal(ui.get('submit-change'), null);
  assert.doesNotMatch(ui.get('detail').textContent, /policy-v2|Synthetic/);
  assert.match(ui.get('message').textContent, /403/);
});

for (const [action, status] of [['load-run-history', 401], ['read-coverage', 403], ['compare-runs', 404]]) {
  test(`revocation during ${action} withholds the open review and its controls`, async () => {
    let revoked = false;
    const ui = await app({ initial: 'BLOCK', runOverrides, extraGet: url => {
      if (revoked) return { ok: false, status, json: async () => ({ error: { code: 'DENIED' } }) };
      if (url.endsWith('/review')) return response({ ...ui.current.snapshot, historical_integrity: 'VALID',
        decisions: [{ stage: 'DOMAIN', decision: 'REJECT', reason: 'Private reason' }], actions: {},
        evaluation: { run_id: 'run-2', gate_summary: 'BLOCK', current_gate_summary: 'BLOCK', gate_reasons: [] } });
      if (url.endsWith('/coverage')) return response(report);
      return response({ total_runs: 2, runs: [{ id: 'run-2', recorded_revision: 2 }, { id: 'older', recorded_revision: 1 }] });
    } });
    await ui.get('load-review').onclick();
    await ui.get('inspect-case-0').onclick();
    assert.match(ui.get('review-record').textContent, /Private reason/);
    assert.match(ui.get('case-proof').textContent, /policy-v2/);
    if (action !== 'load-run-history') await ui.get('load-run-history').onclick();
    revoked = true;
    await ui.get(action).onclick();
    assert.equal(ui.get('review-record').textContent, '');
    assert.equal(ui.get('case-proof'), null);
    assert.equal(ui.get('submit-change'), null);
    assert.equal(ui.get('coverage-run'), null);
    assert.match(ui.get('message').textContent, new RegExp(String(status)));
  });
}

test('a forbidden CSV preview withdraws the prior PASS and its submit control', async () => {
  const ui = await app({ denyPreview: true });
  ui.get('case-csv').files = [{ size: 10 }];
  await ui.get('case-csv-form').onsubmit({ preventDefault() {} });
  assert.equal(ui.calls.at(-1).method, 'POST');
  assert.match(ui.calls.at(-1).url, /preview-csv$/);
  assert.equal(ui.get('submit-change') === null, true);
  assert.match(ui.get('message').textContent, /403/);
});

test('an invalid historical evidence diagnostic clears the stale review, retaining the diagnostic', async () => {
  const ui = await app({ extraGet: () => response({ historical_integrity: 'INVALID', external_anchor: 'NOT_CONFIGURED' }) });
  await ui.get('load-evidence').onclick();
  assert.equal(ui.get('submit-change'), null);
  assert.match(ui.get('evidence').textContent, /기록 검증 실패/);
  assert.match(ui.get('message').textContent, /무결성/);
});

test('saved completion and gate remain paired for reconnect', async () => {
  const ui = await app();
  assert.match(ui.get('run-result').textContent, /COMPLETE · PASS/);
});

test('a denial arriving during an approval closes the dialog and keeps independent rejection', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const ui = await app({ decisionStage: 'PENDING_RELEASE', extraGet: () => pending });
  const refresh = ui.get('load-review').onclick();
  ui.get('decision-APPROVE').onclick();
  assert.ok(ui.get('decision-dialog').open);
  finish(response({ ...ui.current.snapshot, historical_integrity: 'VALID', decisions: [],
    current_approval_eligibility: 'BLOCKED', actions: {
      release_approve: { allowed: false, reason: 'RELEASE_GATE_BLOCKED' },
      release_reject: { allowed: true, reason: null },
    }, evaluation: { run_id: 'run-2', gate_summary: 'PASS', current_gate_summary: 'BLOCK', gate_reasons: ['SOURCE_NOT_ELIGIBLE'] } }));
  await refresh;
  assert.equal(ui.get('decision-dialog').open, false);
  assert.equal(ui.get('decision-APPROVE').disabled, true);
  assert.equal(ui.get('decision-REJECT').disabled, false);
  ui.get('reason').value = 'stale form attempt';
  ui.get('decision-form').onsubmit({ preventDefault() {} });
  assert.ok(ui.calls.every(call => call.method === 'GET'));
});

test('a focus filter cancels a pending hidden case and shows the unresolved explanation', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const rows = [{ case_id: 'clear', verdict: 'PASS', complete: true, critical_failure: false },
    { case_id: 'unknown', verdict: 'INCONCLUSIVE', complete: false, error_code: 'POLICY_CONFLICT' }];
  const unresolved = { ...report.cases[0], ...rows[1], selected_rule_id: null, tie_rule_ids: ['first', 'second'] };
  let count = 0;
  const ui = await app({ initial: 'INCOMPLETE', runOverrides: { ...runOverrides, case_results: rows },
    extraGet: () => ++count === 1 ? pending : response({ ...report, cases: [unresolved] }) });
  const old = ui.get('inspect-case-0').onclick();
  ui.get('only-flagged').onclick();
  assert.equal(ui.get('inspect-case-0').hidden, true);
  await ui.get('inspect-case-1').onclick();
  finish(response(report));
  await old;
  assert.match(ui.get('case-proof').textContent, /규칙 간 충돌/);
  assert.match(ui.get('case-proof').textContent, /first, second/);
  assert.doesNotMatch(ui.get('case-proof').textContent, /적용 조항|policy-v2/);
  ui.get('case-proof').onkeydown({ key: 'Escape', preventDefault() {} });
  assert.equal(ui.get('case-proof').hidden, true);
  assert.equal(ui.get('inspect-case-1').getAttribute('aria-expanded'), 'false');
});

test('correction shortcut is attached only to the corresponding editable case', async () => {
  const ui = await app({ initial: 'BLOCK', runOverrides, extraGet: () => response(report) });
  await ui.get('inspect-case-0').onclick();
  let focused = false;
  ui.get('case-0').focus = () => { focused = true; };
  ui.get('edit-selected-case').onclick();
  assert.ok(focused);
  assert.ok(ui.calls.every(call => call.method === 'GET'));
});

test('entry by workflow stage uses the existing authorized queue without reading details', async () => {
  const ui = await app({ openFirst: false, decisionStage: 'PENDING_RELEASE' });
  assert.match(ui.get('detail').textContent, /최종 검토 대기/);
  ui.get('jump-PENDING_RELEASE').onclick();
  assert.equal(ui.get('status-filter').value, 'PENDING_RELEASE');
  assert.equal(ui.calls.length, 2);
  assert.equal(ui.get('load-review').disabled, true);
  await ui.get('switch-role').onclick();
  assert.equal(ui.get('jump-PENDING_RELEASE'), null);
});

test('an empty workspace explains the available next action by role', async () => {
  const analyst = await app({ openFirst: false, emptyQueue: true });
  assert.match(analyst.get('detail').textContent, /새 변경 요청/);
  const approver = await app({ openFirst: false, emptyQueue: true, decisionStage: 'PENDING_RELEASE' });
  assert.doesNotMatch(approver.get('detail').textContent, /새 변경 요청/);
  assert.match(approver.get('detail').textContent, /새로고침/);
});
