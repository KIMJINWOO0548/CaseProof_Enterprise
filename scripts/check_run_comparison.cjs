/* Real workspace handlers under the existing DOM harness; no browser claim. */
const assert = require('node:assert/strict');
const { app, settle } = require('./check_submit_flow.cjs');
const { RequestClient } = require('../service/static/v1.js');
const response = data => ({ ok: true, status: 200, json: async () => ({ data }) });
const summary = (id, gate = 'PASS') => ({ id, recorded_revision: id === 'older' ? 2 : 3,
  completion: gate === 'BLOCK' ? 'INCOMPLETE' : 'COMPLETE', gate_summary: gate });
const history = { schema: 'evaluation_run_history_v1', total_runs: 2, limit: 100,
  truncated: false, runs: [summary('latest', 'BLOCK'), summary('older')] };
const comparison = { schema: 'evaluation_comparison_v1', baseline: summary('older'),
  candidate: summary('latest', 'BLOCK'), mode: 'INCOMPLETE', context_reasons: ['INPUT_CHANGED'],
  changed_counts: { any_changed: 1, input_changed: 1, output_changed: 1, source_refs_changed: 0,
    result_state_changed: 1, presence_changed: 0 }, rows: [{ case_id: '<img src=x onerror=bad()>',
    baseline: { verdict: 'PASS', complete: true, resolution_status: 'RESOLVED', error_code: null,
      critical_failure: false, input_sha256: 'a', output_sha256: 'b', source_refs: [] },
    candidate: { verdict: 'INCONCLUSIVE', complete: false, resolution_status: 'INCONCLUSIVE',
      error_code: 'ADAPTER_TIMEOUT', critical_failure: null, input_sha256: 'c', output_sha256: 'd', source_refs: [] },
    changes: { input_changed: true, result_state_changed: true, output_changed: true,
      source_refs_changed: false, presence_changed: false } }] };
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const failure = (status, code) => ({ ok: false, status, json: async () => ({ error: { code } }) });
const emptyError = status => ({ ok: false, status, json: async () => { throw new SyntaxError('empty body'); } });

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const snapshots = { candidate_snapshot_id: uuid(1), source_bundle_id: uuid(2), dataset_version_id: uuid(3),
  suite_version_id: uuid(4), evaluator_version_id: uuid(5) };
const coverageHistory = { ...history, runs: history.runs.map((run, i) => ({
  ...run, ...snapshots, id: uuid(6 + i), run_input_sha256: (i ? 'a' : 'b').repeat(64),
  adapter_version_id: uuid(8), run_config_sha256: 'c'.repeat(64), payload_sha256: (i ? 'd' : 'e').repeat(64),
  created_at: '2026-12-27T00:00:00.000000Z',
})) };
const [newer, older] = coverageHistory.runs;
const coverage = { version: 1, availability: 'AVAILABLE', run_id: newer.id,
  recorded_revision: newer.recorded_revision, run_input_sha256: newer.run_input_sha256, ...snapshots,
  clause_count: 0, case_count: 0, executed_clause_count: 0, executed_case_count: 0,
  inconclusive_case_count: 0, gap_case_ids: [], cases: [], clauses: [] };

async function coverageRead() {
  let next = response(coverage);
  const ui = await app({ extraGet: url => url.endsWith('/coverage') ? next : response(coverageHistory) });
  await ui.get('load-run-history').onclick();
  await ui.get('read-coverage').onclick();
  assert.match(ui.get('run-history').textContent, /대상 조항 0개/);
  const pending = deferred(); next = pending.promise;
  const old = ui.get('read-coverage').onclick();
  ui.get('coverage-run').value = older.id; ui.get('coverage-run').onchange();
  pending.resolve(response({ ...coverage, clause_count: 999 }));
  await old;
  assert.doesNotMatch(ui.get('run-history').textContent, /999/);
  next = { ok: false, status: 403, json: async () => ({error:{code:'FORBIDDEN'}}) };
  await ui.get('read-coverage').onclick();
  assert.match(ui.get('run-history').textContent, /불러오지 못했습니다/);
  assert.equal(ui.get('coverage-filter'), null);
  assert.equal(ui.calls.filter(c => c.method === 'POST').length, 0);
}

async function coverageIdentity() {
  let reply = coverage;
  const ui = await app({ extraGet: url => url.endsWith('/coverage') ? response(reply) : response(coverageHistory) });
  await ui.get('load-run-history').onclick();
  const absent = { version: 1, availability: 'UNAVAILABLE', reason: 'NO_SAVED_COVERAGE', run_id: newer.id };
  for (const stale of [
    { ...coverage, run_id: older.id }, { ...coverage, recorded_revision: older.recorded_revision },
    { ...coverage, run_input_sha256: older.run_input_sha256 }, { ...coverage, source_bundle_id: uuid(42) },
    { ...absent, version: 2 }, { ...absent, run_id: older.id }, { ...absent, reason: 'INVALID' },
  ]) {
    reply = stale;
    await ui.get('read-coverage').onclick();
    assert.equal(ui.get('coverage-filter'), null);
    assert.match(ui.get('run-history').textContent, /일치하지 않/);
  }
  reply = absent;
  await ui.get('read-coverage').onclick();
  assert.match(ui.get('run-history').textContent, /저장된 조항별 기록이 없습니다/);
}

async function emptyReadError() {
  const ui = await app({ extraGet: () => emptyError(403) });
  await ui.get('load-run-history').onclick();
  assert.equal(ui.get('submit-change'), null);
  assert.match(ui.get('message').textContent, /403/);
  const client = new RequestClient(async path => emptyError(path.endsWith('/preview-csv') ? 404 : 401));
  await assert.rejects(client.get('/api/v1/changes'), { status: 401, code: 'INVALID_RESPONSE' });
  await assert.rejects(client.previewCsv('/cases', 'synthetic', 1), { status: 404, code: 'INVALID_RESPONSE' });
}

async function lazyAndReadOnly() {
  const ui = await app({ initial: 'INCOMPLETE', extraGet: url => response(url.includes('/compare?') ? comparison : history) });
  assert.equal(ui.calls.filter(c => c.url.endsWith('/evaluation-runs')).length, 0, 'history loads only on request');
  assert.ok(ui.get('load-run-history'), 'offer saved-run history beside latest result');
  ui.get('case-0').value = '29';
  await ui.get('load-run-history').onclick();
  assert.match(ui.get('run-history').textContent, /100/);
  assert.equal(ui.get('baseline-run').children.length, 2);
  assert.match(ui.get('baseline-run').children[0].textContent, /^revision 3 · INCOMPLETE\/BLOCK · latest$/,
    'revision and status must remain visible before long run IDs on narrow screens');
  ui.get('baseline-run').value = 'older'; ui.get('candidate-run').value = 'latest';
  await ui.get('compare-runs').onclick();
  assert.match(ui.get('run-comparison').textContent, /INCOMPLETE/);
  assert.match(ui.get('run-comparison').textContent, /INPUT_CHANGED/);
  assert.match(ui.get('run-comparison').textContent, /ADAPTER_TIMEOUT/);
  assert.match(ui.get('run-comparison').textContent, /<img src=x onerror=bad\(\)>/);
  assert.equal(ui.connected().some(e => e.tagName === 'IMG'), false, 'untrusted identifiers remain text');
  assert.equal(ui.get('submit-change').disabled, true, 'an older PASS never changes latest readiness');
  assert.equal(ui.get('case-0').value, '29', 'history never erases correction input');
  assert.equal(ui.get('recovery').hidden, true);
  assert.equal(ui.calls.filter(c => c.method === 'POST').length, 0);
  assert.ok(ui.calls.some(c => c.url.endsWith('/compare?baseline_run_id=older&candidate_run_id=latest')));
}

async function smallHistory(count) {
  const ui = await app({ extraGet: () => response({ ...history, total_runs: count, runs: history.runs.slice(0, count) }) });
  assert.ok(ui.get('load-run-history'));
  await ui.get('load-run-history').onclick();
  assert.match(ui.get('run-history').textContent, /2.*평가|평가.*2/);
  assert.equal(ui.get('compare-runs'), null);
}

async function filterComparison() {
  const unchanged = { ...comparison.rows[0], candidate: comparison.rows[0].baseline, case_id: 'stable-case', changes: {} };
  const result = { ...comparison, rows: [...comparison.rows, unchanged] };
  const ui = await app({ initial: 'INCOMPLETE', extraGet: url => response(url.includes('/compare?') ? result : history) });
  await ui.get('load-run-history').onclick();
  await ui.get('compare-runs').onclick();
  const calls = ui.calls.length;
  const filter = ui.get('comparison-filter'), search = ui.get('comparison-search');
  assert.ok(filter && search, 'comparison offers dimension and case-ID filters');
  assert.equal(ui.get('comparison-rows').children.length, 1);
  assert.equal(ui.get('chip-verdict').getAttribute('aria-pressed'), 'true');
  ui.get('chip-all').onclick();
  assert.equal(ui.get('comparison-rows').children.length, 2);
  ui.get('chip-any_changed').onclick();
  assert.equal(ui.get('comparison-rows').children.length, 1);
  assert.match(ui.get('comparison-rows').textContent, /<img/);
  ui.get('chip-source_refs_changed').onclick();
  assert.equal(ui.get('comparison-rows').children.length, 0);
  assert.match(ui.get('comparison-visible').textContent, /0.*2/);
  assert.equal(ui.get('comparison-empty').hidden, false);
  ui.get('chip-all').onclick();
  search.value = ' STABLE '; search.oninput();
  assert.equal(ui.get('comparison-rows').children.length, 1);
  assert.match(ui.get('comparison-rows').textContent, /stable-case/);
  ui.get('chip-input_changed').onclick();
  assert.equal(ui.get('comparison-rows').children.length, 0, 'filters intersect');
  search.value = ''; search.oninput();
  assert.equal(ui.get('comparison-rows').children.length, 1);
  assert.match(ui.get('run-comparison').textContent, /INCOMPLETE.*INPUT_CHANGED/);
  assert.equal(ui.calls.length, calls, 'filtering never sends requests');
  assert.equal(ui.get('submit-change').disabled, true);
  ui.get('baseline-run').onchange();
  assert.equal(ui.get('comparison-filter'), null, 'new selection clears old filters/results');
}

async function boundedCaseReview() {
  const rows = Array.from({ length: 1000 }, (_, i) => ({ ...comparison.rows[0], case_id: 'case-' + String(i).padStart(4, '0') }));
  rows[0] = { ...rows[0], candidate: null, changes: { presence_changed: true } };
  const ui = await app({ initial: 'INCOMPLETE', extraGet: url => response(url.includes('/compare?') ? { ...comparison, rows } : history) });
  await ui.get('load-run-history').onclick(); await ui.get('compare-runs').onclick();
  assert.doesNotMatch(ui.get('comparison-rows').textContent, /case-0000/, 'missing side has no verdict change');
  ui.get('chip-all').onclick();
  assert.equal(ui.get('comparison-rows').children.length, 50, 'render at most 50 of 1000 cases');
  const raw = ui.get('run-comparison').children.find(e => e.tagName === 'DETAILS');
  assert.equal(raw.children.length, 1, 'raw JSON serialization is deferred until requested');
  raw.open = true; raw.ontoggle();
  assert.equal(raw.children.length, 2);
  raw.ontoggle(); assert.equal(raw.children.length, 2, 'raw projection is appended once');

  assert.equal(ui.get('comparison-previous').disabled, true);
  assert.equal(ui.get('comparison-next').disabled, false);
  const inspect = () => ui.get('comparison-rows').children[0].children[0].children[0];
  inspect().onclick();
  assert.match(ui.get('comparison-case-detail').textContent, /case-0000/);
  assert.match(ui.get('comparison-case-detail').textContent, /input_sha256/);
  assert.match(ui.get('comparison-case-detail').textContent, /없음/);
  ui.get('comparison-next').onclick();
  assert.match(ui.get('comparison-rows').textContent, /case-0050/);
  assert.doesNotMatch(ui.get('comparison-case-detail').textContent, /case-0000/, 'page change clears stale inspection');
  for (let i = 1; i < 19; i++) ui.get('comparison-next').onclick();
  assert.equal(ui.get('comparison-next').disabled, true);
  assert.match(ui.get('comparison-rows').textContent, /case-0999/);
  ui.get('comparison-search').value = 'case-000'; ui.get('comparison-search').oninput();
  assert.equal(ui.get('comparison-rows').children.length, 10);
  assert.equal(ui.get('comparison-previous').disabled, true, 'search resets page');
  assert.equal(ui.get('comparison-next').disabled, true);
  ui.get('comparison-search').value = 'missing'; ui.get('comparison-search').oninput();
  assert.equal(ui.get('comparison-rows').children.length, 0);
  assert.equal(ui.get('comparison-empty').hidden, false);
  assert.match(ui.get('run-comparison').textContent, /INCOMPLETE.*INPUT_CHANGED/);
  assert.equal(ui.get('submit-change').disabled, true);
  assert.equal(ui.calls.filter(c => c.method === 'POST').length, 0);
}

async function comparisonFixture(options = {}) {
  const baseline = { ...summary('older'), gate_summary: 'BLOCK', run_input_sha256: 'a'.repeat(64) };
  const candidate = { ...summary('latest'), run_input_sha256: 'b'.repeat(64) };
  const row = {
    case_id: 'harbor-base', baseline: { ...comparison.rows[0].baseline, verdict: 'FAIL' },
    candidate: comparison.rows[0].baseline, changes: { input_changed: true, output_changed: true, result_state_changed: true },
  };
  const result = { ...comparison, baseline, candidate, rows: [row], mode: 'CONTEXT_CHANGED' };
  if (options.evidence) {
    Object.assign(baseline, older, { gate_summary: 'BLOCK' });
    Object.assign(candidate, newer, { gate_summary: 'PASS', completion: 'COMPLETE' });
  }
  const list = { ...history, runs: [candidate, baseline] };
  if (options.sameRun) {
    result.baseline = candidate;
    row.baseline = row.candidate;
    row.changes = {};
    result.mode = 'SAME_CONTEXT';
    result.context_reasons = [];
    result.changed_counts = { any_changed: 0 };
  }
  options.edit?.(result);
  const ui = await app({ openFirst: false, extraGet: url => {
    if (url.endsWith('/evaluation-runs')) return response(list);
    if (url.includes('/compare?')) return response(result);
    if (url.endsWith('/evidence')) return options.evidence();
    const run = url.includes('/' + baseline.id + '/') ? baseline : candidate;
    if (url.endsWith('/coverage')) {
      const side = run === baseline ? row.baseline : row.candidate;
      return response({ ...coverage, ...run, run_id: run.id, case_count: 1, clause_count: 1,
        cases: [{ case_id: row.case_id, selected_rule_id: 'h-rule', ...side }],
        clauses: [{ rule_id: 'h-rule', clause_id: 'H-1', policy_version: 'v1', case_ids: [row.case_id] }] });
    }
    assert.match(url, /\/day-comparison$/);
    const actual = run === baseline ? 10 : 12;
    const days = { schema: 'evaluation_day_comparison_v1', run_id: run.id,
      run_input_sha256: run.run_input_sha256, recorded_revision: run.recorded_revision, cases: [
        { case_id: row.case_id, status: 'AVAILABLE', actual_days: actual, expected_days: 12, delta_days: actual - 12 },
      ] };
    return options.reply ? options.reply(days) : response(days);
  } });
  // Keep the open result and the latest history row identical for read-only comparison tests.
  Object.assign(ui.current.snapshot, { revision: candidate.recorded_revision, active_run_id: candidate.id });
  Object.assign(ui.current.latest_run, candidate);
  await ui.connected().find(el => el.dataset.changeId === ui.current.snapshot.change_id).onclick();
  await ui.get('load-run-history').onclick();
  if (options.sameRun) {
    ui.get('baseline-run').value = candidate.id;
    ui.get('baseline-run').onchange();
  }
  await ui.get('compare-runs').onclick();
  return ui;
}

const firstCase = ui => ui.get('comparison-rows').children[0].children[0].children[0];

async function comparisonEvidence() {
  const ref = id => ({ id: uuid(id), payload_sha256: 'e'.repeat(64) });
  const refs = {
    run_refs: [older, newer],
    change_revision_refs: [1, 2, 3].map(revision => ({ revision, change_id: '1289d7e7-a2c4-4bda-a832-232c9688fd60' })),
    audit_event_refs: [ref(90), ref(91), ref(92)], transition_refs: [ref(93), ref(94), ref(95)],
  };
  const ui = await comparisonFixture({ evidence: () => response({ historical_integrity: 'VALID', immutable_refs: refs }) });
  assert.equal(ui.calls.filter(call => call.url.endsWith('/evidence')).length, 0);
  await firstCase(ui).onclick();
  const detail = ui.get('comparison-case-detail');
  assert.match(detail.textContent, /근거 조항.*H-1/);
  assert.match(detail.textContent, /감사 로그/);
  assert.ok(detail.textContent.includes(uuid(91)) && detail.textContent.includes(uuid(92)));
  assert.ok(!detail.textContent.includes(uuid(90)), 'exclude unrelated audit events');
  assert.equal(ui.calls.filter(call => call.url.endsWith('/evidence')).length, 1);
  ui.get('close-comparison-case').onclick();
  refs.run_refs = [newer];
  await firstCase(ui).onclick();
  assert.ok(!detail.textContent.includes(uuid(91)), 'missing run reference must not show an event');
  const denied = await comparisonFixture({ evidence: () => failure(403, 'FORBIDDEN') });
  await firstCase(denied).onclick();
  assert.equal(denied.get('comparison-case-detail'), null);
  assert.equal(denied.get('submit-change'), null);
}

async function compareMeasurements() {
  const ui = await comparisonFixture();
  assert.match(ui.get('comparison-rows').textContent, /실패.*통과/);
  assert.doesNotMatch(ui.get('run-comparison').textContent, /비교 조건이 다릅니다. 평가 입력이 다릅니다/);
  assert.equal(ui.calls.filter(c => c.url.endsWith('/day-comparison')).length, 0);
  const control = firstCase(ui);
  control.onclick();
  await settle();
  const detail = ui.get('comparison-case-detail');
  assert.match(detail.textContent, /10일/);
  assert.match(detail.textContent, /12일/);
  assert.match(detail.textContent, /2일 짧/);
  assert.equal(ui.calls.filter(c => c.url.endsWith('/day-comparison')).length, 2);
  assert.equal(control.getAttribute('aria-expanded'), 'true');
  detail.onkeydown({ key: 'Escape', preventDefault() {} });
  assert.equal(ui.focused, control);
  assert.equal(control.getAttribute('aria-expanded'), 'false');
  assert.equal(ui.get('submit-change').disabled, false);
  assert.ok(ui.calls.every(c => c.method === 'GET'));
}

async function mismatchedSummaries() {
  for (const edit of [
    result => { [result.baseline, result.candidate] = [result.candidate, result.baseline]; },
    result => { result.candidate = { ...result.candidate, run_input_sha256: '0'.repeat(64) }; },
    result => { result.baseline = { ...result.baseline, recorded_revision: 4 }; },
  ]) {
    const ui = await comparisonFixture({ edit });
    assert.equal(ui.get('comparison-rows'), null);
    assert.match(ui.get('run-comparison').textContent, /일치하지 않/);
    assert.equal(ui.get('compare-runs').disabled, false);
  }
}

async function stalePair() {
  const late = deferred();
  const ui = await comparisonFixture({ reply: days => late.promise.then(() => response(days)) });
  firstCase(ui).onclick();
  await settle();
  assert.equal(ui.calls.filter(c => c.url.endsWith('/day-comparison')).length, 2);
  ui.get('comparison-search').value = 'not present';
  ui.get('comparison-search').oninput();
  late.resolve();
  await settle();
  assert.doesNotMatch(ui.get('comparison-case-detail').textContent, /10일|12일|harbor-base/);
  assert.equal(ui.get('comparison-empty').hidden, false);
}

async function deniedPair() {
  const ui = await comparisonFixture({ reply: days => days.run_id === 'latest' ? response(days)
    : { ok: false, status: 403, json: async () => ({ error: { code: 'FORBIDDEN' } }) } });
  firstCase(ui).onclick();
  await settle();
  assert.equal(ui.get('submit-change'), null);
  assert.equal(ui.get('comparison-case-detail'), null);
  assert.match(ui.get('message').textContent, /403/);
}

async function denialBeforeSlowPeer() {
  const slow = deferred();
  const ui = await comparisonFixture({ reply: days => days.run_id === 'older' ? failure(403, 'FORBIDDEN') : slow.promise });
  const pending = firstCase(ui).onclick();
  await settle();
  const hiddenBeforePeer = !ui.get('submit-change') && !ui.get('comparison-case-detail');
  slow.resolve(failure(503, 'RETRYABLE_CONFLICT'));
  await pending;
  assert.ok(hiddenBeforePeer, 'a denied read must not wait for the second response');
  assert.match(ui.get('message').textContent, /403/);
}

async function unavailableBeforeIntegrityFailure() {
  const later = deferred();
  const ui = await comparisonFixture({ reply: days => days.run_id === 'older' ? failure(503, 'RETRYABLE_CONFLICT') : later.promise });
  const pending = firstCase(ui).onclick();
  await settle();
  later.resolve(failure(409, 'EVIDENCE_RECORD_TAMPERED'));
  await pending;
  assert.equal(ui.get('submit-change'), null);
  assert.match(ui.get('message').textContent, /EVIDENCE_RECORD_TAMPERED/);
}

async function dismissedPair() {
  const later = deferred();
  const ui = await comparisonFixture({ reply: days => days.run_id === 'older' ? later.promise : response(days) });
  const pending = firstCase(ui).onclick();
  ui.get('close-comparison-case').onclick();
  later.resolve(failure(403, 'FORBIDDEN'));
  await pending;
  assert.equal(ui.get('submit-change').disabled, false);
  assert.equal(ui.get('comparison-case-detail').hidden, true);
  assert.doesNotMatch(ui.get('message').textContent, /403/);
}

async function identicalRun() {
  const ui = await comparisonFixture({ sameRun: true });
  assert.equal(ui.get('comparison-rows').children.length, 0);
  ui.get('chip-all').onclick();
  await firstCase(ui).onclick();
  assert.equal(ui.calls.filter(call => call.url.endsWith('/day-comparison')).length, 1);
  assert.equal(ui.connected().filter(item => item.className === 'day-chart').length, 2);
}

async function unchangedSummary() {
  const ui = await comparisonFixture({ edit: result => {
    result.rows[0].baseline = result.rows[0].candidate;
    result.rows[0].changes = {};
    result.changed_counts = { any_changed: 0 };
  } });
  assert.match(ui.get('run-comparison').textContent, /변경된 사례가 없습니다/);
  assert.match(ui.get('run-comparison').textContent, /INPUT_CHANGED/);
  assert.equal(ui.get('comparison-rows').children.length, 0);
  ui.get('comparison-show-all').onclick();
  assert.equal(ui.get('comparison-rows').children.length, 1);
}

async function historyError() {
  const ui = await app({ extraGet: () => ({ ok: false, status: 409, json: async () => ({ error: { code: 'EVIDENCE_RECORD_TAMPERED', message: 'Rejected' } }) }) });
  await ui.get('load-run-history').onclick();
  assert.match(ui.get('run-history').textContent, /실패/);
  assert.match(ui.get('message').textContent, /EVIDENCE_RECORD_TAMPERED/);
  assert.equal(ui.get('submit-change'), null, 'an integrity conflict withholds the previous PASS');
  assert.equal(ui.get('load-run-history'), null, 'the invalidated selection cannot be reused');
  await ui.connected().find(e => e.dataset.changeId).onclick();
  assert.equal(ui.reads, 2, 'a fresh authorized read is required to restore the controls');
  assert.equal(ui.get('load-run-history').disabled, false, 'failed read can retry');
  assert.equal(ui.get('submit-change').disabled, false, 'read errors do not rewrite latest run');
}

async function staleHistory(switchRole) {
  const late = deferred();
  const ui = await app({ extraGet: () => late.promise });
  const pending = ui.get('load-run-history').onclick();
  assert.match(ui.get('run-history').textContent, /불러오는|조회/);
  if (switchRole) ui.get('switch-role').onclick(); else await ui.connected().find(e => e.dataset.changeId).onclick();
  late.resolve(response(history)); await pending; await settle();
  assert.equal(ui.get('baseline-run'), null, 'ignore history from a prior role/selection');
}

async function staleComparison() {
  const late = deferred();
  const ui = await app({ extraGet: url => url.includes('/compare?') ? late.promise : response(history) });
  await ui.get('load-run-history').onclick();
  const pending = ui.get('compare-runs').onclick();
  ui.get('baseline-run').value = 'latest'; ui.get('baseline-run').onchange();
  late.resolve(response(comparison)); await pending;
  assert.doesNotMatch(ui.get('run-comparison').textContent, /ADAPTER_TIMEOUT|INPUT_CHANGED/,
    'changing selected run invalidates a delayed comparison');
}

async function staleComparisonScope(switchRole) {
  const late = deferred();
  const ui = await app({ extraGet: url => url.includes('/compare?') ? late.promise : response(history) });
  await ui.get('load-run-history').onclick();
  const pending = ui.get('compare-runs').onclick();
  if (switchRole) ui.get('switch-role').onclick(); else await ui.connected().find(e => e.dataset.changeId).onclick();
  late.resolve(response(comparison)); await pending; await settle();
  assert.equal(ui.get('run-comparison'), null, 'ignore comparison from a prior role/selection');
  assert.doesNotMatch(ui.get('message').textContent, /INPUT_CHANGED|ADAPTER_TIMEOUT/);
}

async function comparisonErrorRetry() {
  let comparisons = 0;
  const ui = await app({ initial: 'INCOMPLETE', extraGet: url => {
    if (!url.includes('/compare?')) return response(history);
    if (++comparisons === 1) return { ok: false, status: 422, json: async () => ({ error: { code: 'COMPARISON_LIMIT_EXCEEDED', message: 'Rejected' } }) };
    return response(comparison);
  } });
  await ui.get('load-run-history').onclick();
  await ui.get('compare-runs').onclick();
  assert.match(ui.get('run-comparison').textContent, /실패/);
  assert.match(ui.get('message').textContent, /COMPARISON_LIMIT_EXCEEDED/);
  assert.equal(ui.get('compare-runs').disabled, false);
  await ui.get('compare-runs').onclick();
  assert.match(ui.get('run-comparison').textContent, /ADAPTER_TIMEOUT/);
  assert.equal(ui.get('submit-change').disabled, true);
  assert.equal(ui.calls.filter(c => c.method === 'POST').length, 0);
}

(async () => {
  const checks = [['coverage read, empty, revoked, late', coverageRead], ['bounded case review and provenance', boundedCaseReview], ['lazy read-only comparison and latest veto', lazyAndReadOnly],
    ['selected coverage identity', coverageIdentity], ['empty read errors', emptyReadError],
    ['verified clauses and audit events', comparisonEvidence],
    ['early denial during comparison', denialBeforeSlowPeer], ['late integrity failure', unavailableBeforeIntegrityFailure],
    ['dismissed comparison', dismissedPair], ['same run read once', identicalRun],
    ['selected pair measurements and Escape', compareMeasurements], ['mismatched ordered pair', mismatchedSummaries],
    ['filtered-out late measurements', stalePair], ['revoked pair', deniedPair], ['unchanged explanation', unchangedSummary],
    ['dimension and case-ID filters preserve context and latest veto', filterComparison],
    ['zero runs', () => smallHistory(0)], ['one run', () => smallHistory(1)],
    ['history error', historyError], ['history after role change', () => staleHistory(true)],
    ['history after selection change', () => staleHistory(false)], ['comparison after selector change', staleComparison],
    ['comparison after role change', () => staleComparisonScope(true)],
    ['comparison after change selection', () => staleComparisonScope(false)], ['comparison error and retry', comparisonErrorRetry]];
  let failures = 0;
  for (const [name, check] of checks) {
    try { await check(); console.log('PASS ' + name); }
    catch (error) { failures++; console.error('FAIL ' + name + ': ' + error.message); }
  }
  console.log(`Run comparison: ${checks.length - failures} passed, ${failures} failed`);
  if (failures) process.exitCode = 1;
})();
