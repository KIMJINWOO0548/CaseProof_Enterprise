/* Plain DOM rendering: all server-controlled strings are text nodes. */
(function () {
  'use strict';
  const intentPrefix = 'caseproof.v1.pending:';
  const v4 = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
  const changeIdPattern = new RegExp('^' + v4 + '$');
  const changeCommand = new RegExp('^/api/v1/changes/(' + v4 + ')/(evaluation-runs|submit|domain-decision|release-decision)$');
  const contextPattern = /^[0-9a-f]{64}$/;
  const registeredId = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/;
  const csvLimit = 256 * 1024;
  const dateLabels = new Map([['contract_date', '계약일'], ['incident_date', '사고일'],
    ['claim_date', '청구일'], ['consultation_date', '상담일']]);
  const timeWithZone = /^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i;
  function businessDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
    const utc = new Date(value);
    // Some browsers normalize e.g. February 29 in a non-leap year to March 1.
    return Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === value;
  }
  function validRider(rider) {
    if (typeof rider?.code !== 'string' || !registeredId.test(rider.code) || Object.keys(rider).length !== 4) return false;
    const { enrolled_from: start, enrolled_to: end, confirmation_evidence_id: evidence } = rider;
    return (start === null || businessDate(start)) && (end === null || businessDate(end)) &&
      (!start || !end || start < end) &&
      (evidence === null || (typeof evidence === 'string' && changeIdPattern.test(evidence)));
  }
  function validCaseContext(ctx) {
    if (!ctx || typeof ctx !== 'object' || Array.isArray(ctx)) return false;
    for (const [key, value] of Object.entries(ctx)) {
      if (dateLabels.has(key)) {
        if (value !== null && !businessDate(value)) return false;
      } else if (key === 'recorded_as_of') {
        if (value === null) continue;
        if (typeof value !== 'string' || !businessDate(value.slice(0, 10)) || !timeWithZone.test(value.slice(10))) return false;
      } else if (key === 'rider_context_status') {
        if (!['CONFIRMED', 'UNKNOWN'].includes(value)) return false;
      } else if (key === 'riders') {
        if (!Array.isArray(value) || !value.every(validRider)) return false;
      } else return false;
    }
    return true;
  }
  function validCsvCases(cases) {
    if (!Array.isArray(cases) || !cases.length || cases.length > 1000) return false;
    const ids = new Set();
    for (const row of cases) {
      if (typeof row?.case_id !== 'string' || !registeredId.test(row.case_id) || ids.has(row.case_id) ||
          !Number.isInteger(row.claim_days) || row.claim_days < 0 || row.claim_days > 9999 ||
          !validCaseContext(row.case_context)) return false;
      ids.add(row.case_id);
    }
    return true;
  }

  // Templates accept omitted optional fields and explicit offsets. A server preview
  // must already have expanded defaults and converted its timestamps to UTC.
  const previewFields = [...dateLabels.keys(), 'recorded_as_of', 'rider_context_status', 'riders'];
  function normalizedEvaluation(evaluation) {
    const rows = evaluation.case_inputs;
    return Object.keys(evaluation).length === 2 && validCsvCases(rows) && rows.every(row => {
      const context = row.case_context;
      return Object.keys(row).length === 3 && previewFields.every(key => Object.hasOwn(context, key)) &&
        (context.recorded_as_of === null || /^T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(context.recorded_as_of.slice(10)));
    });
  }

  function caseTemplate(cases) {
    if (!validCsvCases(cases)) return null;
    // Registered IDs start with an ASCII letter or digit. Only the JSON column needs CSV quoting.
    let csv = 'case_id,claim_days,case_context\r\n';
    for (const row of cases) {
      csv += row.case_id + ',' + row.claim_days + ',"' + JSON.stringify(row.case_context).replaceAll('"', '""') + '"\r\n';
      if (csv.length > csvLimit) return null;
    }
    return csv;
  }

  class RequestClient {
    constructor(fetcher = (...args) => fetch(...args), storage, exclusive = (_, action) => action()) {
      this.fetcher = fetcher;
      this.storage = storage;
      this.exclusive = exclusive;
      this.requests = new Map();
      this.busy = false;
    }
    connect(token, actor, context) {
      this.token = token;
      this.scope = actor ? intentPrefix + JSON.stringify([actor.tenant_id, actor.actor_id]) : null;
      this.context = contextPattern.test(context) ? context : null;
    }
    readIntent(scope) {
      if (!scope) return;
      if (!this.storage) return this.requests.get(scope);
      try {
        const saved = this.storage().getItem(scope);
        if (saved === null) return;
        const intent = JSON.parse(saved);
        const create = intent.path === '/api/v1/changes';
        const body = JSON.parse(intent.body);
        if (intent.version !== 1 || !contextPattern.test(intent.context) || typeof intent.body !== 'string' ||
            !body || typeof body !== 'object' || Array.isArray(body) ||
            typeof intent.key !== 'string' || !/^[A-Za-z0-9_-]{12,128}$/.test(intent.key) ||
            !(create ? intent.revision === null : typeof intent.path === 'string' && changeCommand.test(intent.path) &&
              Number.isSafeInteger(intent.revision) && intent.revision > 0)) throw new Error();
        return intent;
      } catch (_) {
        throw new Error('이 브라우저에서 저장된 원래 요청을 읽을 수 없습니다.');
      }
    }
    pending() {
      this.storageError = null;
      try { return this.readIntent(this.scope); }
      catch (error) { this.storageError = error; }
    }
    saveIntent(scope, intent) {
      if (!this.storage) {
        if (intent) this.requests.set(scope, intent);
        else this.requests.delete(scope);
        return;
      }
      try {
        if (intent) this.storage().setItem(scope, JSON.stringify(intent));
        else this.storage().removeItem(scope);
      } catch (_) {
        throw new Error('원래 요청의 브라우저 저장을 변경할 수 없습니다.');
      }
    }
    async readPayload(response) {
      if (response.ok) return response.json();
      // An intermediary can return a denial without a JSON error body.
      let payload;
      try { payload = await response.json(); }
      catch { payload = null; }
      throw this.responseError(response.status, payload);
    }
    async get(path, token = this.token) {
      const rows = []; let cursor = null;
      do {
        const response = await this.fetcher(path + (cursor ? '?after=' + encodeURIComponent(cursor) : ''), { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
        const payload = await this.readPayload(response);
        if (path !== '/api/v1/changes') return payload.data;
        const invalidPage = () => new Error('목록 이어받기 응답이 유효하지 않습니다. 새로고침하세요.');
        const page = payload?.data, next = payload?.pagination?.next_cursor;
        if (!Array.isArray(page)) throw invalidPage();
        let previous = cursor;
        for (const row of page) {
          const id = row?.change_id;
          if (typeof id !== 'string' || !changeIdPattern.test(id) || (previous && id <= previous)) throw invalidPage();
          previous = id;
        }
        if (next !== null && (!page.length || next !== previous)) throw invalidPage();
        rows.push(...page); cursor = next;
      } while (cursor);
      return rows;
    }
    error(status, payload) { const e = payload?.error; return `${status} ${e?.code || 'INVALID_RESPONSE'}: ${e?.message || '요청 실패'}${e?.request_id ? ' · 요청 ' + e.request_id : ''}`; }
    responseError(status, payload) { return Object.assign(new Error(this.error(status, payload)), { status, code: payload?.error?.code || 'INVALID_RESPONSE' }); }
    async previewCsv(path, file, revision, signal) {
      const headers = { Authorization: 'Bearer ' + this.token, 'Content-Type': 'text/csv', 'X-Expected-Revision': String(revision) };
      if (this.context) headers['X-CaseProof-Request-Context'] = this.context;
      const response = await this.fetcher(path + '/preview-csv', { method: 'POST', headers, body: file, cache: 'no-store', signal, redirect: 'error' });
      const payload = await this.readPayload(response);
      const result = payload?.data;
      if (typeof result?.ready !== 'boolean' || result.revision !== revision || !Array.isArray(result.errors) ||
          (result.ready ? !result.evaluation || result.errors.length !== 0 : result.evaluation !== null)) {
        throw new Error('CSV 점검 응답을 확인할 수 없습니다.');
      }
      return result;
    }
    async mutate(path, body, revision) {
      const serialized = JSON.stringify(body);
      return this.withIntent(async (scope, token, context) => {
        if (this.readIntent(scope)) throw new Error('결과가 미확정인 원래 요청을 먼저 복구하세요.');
        const intent = { version: 1, context, path, body: serialized, revision, key: globalThis.crypto.randomUUID() };
        this.saveIntent(scope, intent);
        return this.send(scope, token, intent, true);
      });
    }
    requireOriginal(scope, original) {
      const saved = this.readIntent(scope);
      if (!saved) throw new Error('복구할 요청이 없습니다. 처리 결과를 다시 확인하세요.');
      if (!original || ['version', 'context', 'path', 'body', 'revision', 'key'].some(key => original[key] !== saved[key])) {
        throw new Error('복구 대상이 바뀌었습니다. 현재 표시된 요청을 다시 확인하세요.');
      }
      return saved;
    }
    async retry(displayed = this.pending()) {
      return this.withIntent(async (scope, token, context) => {
        // A different tab may have resolved the displayed request before this lock.
        const intent = this.requireOriginal(scope, displayed);
        if (intent.context !== context) throw new Error('원래 요청을 보낸 작업공간에서 다시 연결하세요.');
        const response = await this.fetcher('/api/v1/mutations/' + encodeURIComponent(intent.key), {
          headers: { Authorization: 'Bearer ' + token }, cache: 'no-store'
        });
        const payload = await response.json();
        this.requireOriginal(scope, intent);
        if (response.ok) {
          if (!this.matchesIntent({status: payload.original_status}, payload, intent)) throw new Error('원래 요청의 저장 결과를 확인할 수 없습니다.');
          this.saveIntent(scope, null);
          return payload;
        }
        if (response.status !== 404 || payload?.error?.code !== 'NOT_FOUND') throw this.responseError(response.status, payload);
        return this.send(scope, token, intent, false);
      });
    }
    async withIntent(action) {
      if (this.busy) throw new Error('다른 요청이 진행 중입니다.');
      const { scope, token, context } = this;
      if (!scope) throw new Error('로그인이 필요합니다.');
      if (this.storage && !context) throw new Error('이 작업공간에서 요청 복구를 확인할 수 없습니다.');
      this.busy = true;
      try {
        return await this.exclusive(scope, () => action(scope, token, context));
      } finally { this.busy = false; }
    }
    async send(scope, token, intent, firstAttempt) {
      const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'Idempotency-Key': intent.key };
      if (intent.revision !== null) headers['X-Expected-Revision'] = String(intent.revision);
      if (intent.context) headers['X-CaseProof-Request-Context'] = intent.context;
      let response, payload;
      try {
        response = await this.fetcher(intent.path, { method: 'POST', headers, body: intent.body, redirect: 'error' });
        payload = await response.json();
      } catch {
        throw new Error('처리 결과 미확정 · 원래 요청을 복구하세요.');
      }
      this.requireOriginal(scope, intent);
      if (!response.ok) {
        const error = this.responseError(response.status, payload);
        // A later denial says nothing about an earlier interrupted attempt.
        if (firstAttempt && response.status >= 400 && response.status < 500 &&
            typeof payload?.error?.code === 'string' && error.code !== 'REQUEST_CONTEXT_CHANGED') {
          this.saveIntent(scope, null);
          throw error;
        }
        error.message = '처리 결과 미확정 · ' + error.message;
        throw error;
      }
      if (typeof payload?.data?.change_id !== 'string' || (this.storage && !this.matchesIntent(response, payload, intent))) {
        throw new Error('처리 결과 미확정 · 원래 요청을 복구하세요.');
      }
      this.saveIntent(scope, null);
      return payload;
    }
    matchesIntent(response, payload, intent) {
      const change = changeCommand.exec(intent.path);
      const status = !change || change[2] === 'evaluation-runs' ? 201 : 200;
      const revision = (intent.revision ?? 0) + 1;
      return response.status === status && changeIdPattern.test(payload.data.change_id) &&
        (!change || change[1] === payload.data.change_id) && payload.result_revision === revision &&
        payload.data.revision === revision && typeof payload.replayed === 'boolean';
    }
  }
  if (typeof module !== 'undefined') module.exports = { RequestClient, caseTemplate };
  if (typeof document === 'undefined') return;
  const $ = id => document.getElementById(id);
  const client = new RequestClient(undefined, () => window.localStorage, (scope, action) =>
    navigator.locks.request(scope, { ifAvailable: true }, lock => {
      if (!lock) throw new Error('다른 탭에서 이 계정의 요청을 처리 중입니다.');
      return action();
    }));
  let epoch = 0, selection = 0, queueRequest = 0, evidenceRequest = 0, queueReady = false;
  let workspace, rows = [], current, activeDetail, parent, decision, opener, displayedIntent;
  const queueStatuses = new Map([
    ['DRAFT', '작성·평가'], ['PENDING_DOMAIN_REVIEW', '현업 검토 대기'],
    ['PENDING_RELEASE', '최종 검토 대기'], ['REJECTED', '반려'], ['APPROVED_FOR_DEMO', '데모 승인'],
    ['INTEGRITY_INVALID', '기록 무결성 오류'],
  ]);
  const verdictLabels = new Map([['PASS', '통과'], ['FAIL', '실패'], ['INCONCLUSIVE', '미확정']]);
  const resolutionLabels = new Map([['RESOLVED', '적용 규칙 확인'], ['INCONCLUSIVE', '판정 보류']]);
  const gateLabels = new Map([['PASS', '평가 통과'], ['BLOCK', '조건 미충족']]);
  const evidenceLabels = new Map([
    ['VALID', '기록 검증됨'], ['INVALID', '기록 검증 실패'], ['LEGACY_UNVERIFIED', '이전 형식 · 검증 안 됨'],
    ['ELIGIBLE', '출처 요건 충족'], ['BLOCKED', '출처 요건 미충족'], ['NOT_APPLICABLE', '확인 대상 아님'],
    ['NOT_CONFIGURED', '외부 연결 미설정'], ['SKIPPED', '확인 생략'],
  ]);
  function node(tag, text, className) { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; }
  function message(value = '') {
    const target = $('message'), error = value instanceof Error;
    target.textContent = value.message || value;
    target.dataset.kind = error ? 'error' : 'notice';
    target.setAttribute('role', error ? 'alert' : 'status');
    target.setAttribute('aria-live', error ? 'assertive' : 'polite');
    if (error) target.focus();
  }
  function validReason() { const value = $('reason').value; return [...value.trim()].length >= 8 && [...value].length <= 500; }
  function clearDecisionError() {
    $('decision-error-summary').hidden = true; $('reason-error').hidden = true;
    $('reason').removeAttribute('aria-invalid'); $('reason').removeAttribute('aria-describedby');
  }
  function role(name) { return workspace?.actor.roles.includes(name); }
  function pendingNotice(intent) {
    displayedIntent = intent;
    const command = intent && changeCommand.exec(intent.path);
    const operation = {
      'evaluation-runs': '전체 사례 평가', submit: '현업 검토 제출',
      'domain-decision': '현업 검토 결정', 'release-decision': '최종 검토 결정',
    };
    $('pending-operation').textContent = intent ? (command ? operation[command[2]] : '새 변경 요청') + ' · 저장 결과 미확정' : '';
    $('pending-target').textContent = command ? '개정 ' + intent.revision + ' · 요청 ' + command[1] : '';
    $('pending-key').textContent = intent?.key || '';
    $('pending-reference').hidden = !intent;
  }
  function lock() {
    const pending = client.pending();
    const unavailable = client.storageError?.message ||
      (!client.context || !navigator.locks ? '이 브라우저 또는 작업공간에서 요청 복구를 사용할 수 없습니다.' : '');
    const changed = pending && pending.context !== client.context;
    const blocked = client.busy || !!pending || !!unavailable;
    document.querySelectorAll('[data-mutation]').forEach(el => {
      el.disabled = blocked || !!el.dataset.historyBlock || el.dataset.unavailable === 'true' || el.dataset.denied === 'true';
    });
    // Once serialized, keep the submitted inputs visible without accepting edits that would be lost.
    if ($('case-csv')) {
      for (const input of document.querySelectorAll('[data-case-input]')) input.disabled = client.busy;
      for (const id of ['case-csv', 'clear-case-csv', 'download-case-template']) {
        if ($(id)) $(id).disabled = client.busy;
      }
      $('preview-case-csv').disabled = client.busy || $('case-csv-result').getAttribute('aria-busy') === 'true';
    }
    $('recovery').hidden = !pending && !unavailable;
    $('recovery-message').textContent = unavailable || (changed
      ? '복원본이거나 다른 작업공간입니다. 원래 작업공간에 연결하면 이 요청을 확인할 수 있습니다.'
      : '서버의 저장 기록을 먼저 확인합니다. 기록이 없으면 원래 키와 입력으로 같은 요청을 다시 보냅니다.');
    pendingNotice(changed || unavailable ? null : pending);
    $('retry-request').disabled = client.busy || !pending || !!changed || !!unavailable;
    $('switch-role').disabled = client.busy;
    $('new-change').hidden = !role('ANALYST');
  }
  function syncSelectedRow() {
    $('return-queue').hidden = !current;
    $('workbench-jumps').hidden = !current;
    let visible = false;
    document.querySelectorAll('[data-change-id]').forEach(button => {
      const selected = button.dataset.changeId === current?.change_id;
      visible ||= selected;
      button.setAttribute('aria-current', String(selected));
      button.closest('tr')?.classList.toggle('is-selected', selected);
    });
    $('show-current').hidden = visible || !current || !queueReady || !rows.some(row => row.change_id === current.change_id);
  }
  function resetPanels() {
    $('review-record').replaceChildren();
    $('load-review').disabled = !current;
    $('load-review').onclick = null;
    $('evidence').textContent = current ? '조회 시점의 기록과 출처 상태를 확인합니다.' : '변경 요청을 선택하세요.';
    $('load-evidence').disabled = !current;
    $('load-evidence').onclick = null;
  }
  function clearDetail(text = '작업함에서 변경 요청을 선택하세요.') {
    cancelDecision();
    if (parent || $('create-dialog').open) resetCreate();
    current = null;
    activeDetail = null;
    syncSelectedRow();
    $('detail').replaceChildren(node('p', text, 'empty-detail'));
    resetPanels();
  }
  function cancelDecision() {
    decision = null;
    if ($('decision-dialog').open) $('decision-dialog').close();
    $('decision-target').replaceChildren();
    $('decision-brief').replaceChildren();
    $('decision-retry').hidden = true;
    $('decision-retry').onclick = null;
    $('decision-save').dataset.unavailable = 'true';
    $('decision-save').disabled = true;
    $('reason').disabled = true;
    $('reason').value = ''; $('reason-length').textContent = '';
  }
  function withholdDetail(text) {
    ++selection;
    clearDetail(text);
    message(new Error(text));
  }
  const mustWithhold = error => [401, 403, 404].includes(error.status) ||
    ['EVIDENCE_RECORD_TAMPERED', 'EXECUTION_CONFIG_UNVERIFIED', 'AUDIT_INTEGRITY_FAILURE',
      'REQUEST_CONTEXT_CHANGED'].includes(error.code);
  function readFailure(error, panel) {
    if (mustWithhold(error)) {
      withholdDetail(error.message);
      return;
    }
    panel.textContent = '조회하지 못했습니다. 다시 시도하세요.';
    message(error);
  }
  function refs(data, container) {
    const list = node('dl');
    for (const [label, key] of [['팩', 'pack_version_id'], ['요청자', 'requester_id'], ['현업 검토자', 'domain_reviewer_id'], ['최종 승인자', 'release_approver_id']]) {
      list.append(node('dt', label), node('dd', data[key] || '—'));
    }
    if (data.parent_change_id && data.parent_relation !== 'CORRECTS_REJECTED') { const link = node('button', data.parent_change_id, 'btn btn-link p-0'); link.type = 'button'; link.onclick = () => select(data.parent_change_id); const dd = node('dd'); dd.append(link, node('div', data.parent_relation)); list.append(node('dt', '원본 변경'), dd); }
    const versions = node('details'), versionList = node('dl');
    for (const [label, key] of [['후보', 'candidate_snapshot_id'], ['출처 묶음', 'source_bundle_id'], ['평가 모음', 'suite_version_id']]) {
      versionList.append(node('dt', label), node('dd', data[key] || '—'));
    }
    versions.append(node('summary', '요청에 사용한 버전'), versionList);
    container.append(list, versions);
  }
  function button(id, label, action, container, mutation = true) { const b = node('button', label, 'btn'); b.id = id; b.type = 'button'; if (mutation) b.dataset.mutation = ''; b.onclick = action; container.append(b); return b; }
  function matchingPreset(source) {
    const matches = workspace.presets.filter(p => p?.create_body?.suite_version_id === source.suite_version_id &&
      p?.create_body?.pack_version_id === source.pack_version_id);
    if (!matches.length) return { error: '원본과 같은 규칙 팩과 평가 모음이 없습니다. 작업공간 설정을 확인하세요.' };
    if (matches.length > 1) return { error: '원본과 일치하는 규칙 팩이 여러 개입니다. 중복 등록을 확인하세요.' };
    const [preset] = matches;
    const fields = ['product_id', 'workflow', 'rule_key', 'candidate_snapshot_id', 'source_bundle_id',
      'dataset_version_id', 'evaluator_version_id'];
    if (fields.some(key => preset.create_body[key] !== source[key])) {
      return { error: '규칙 팩의 후보나 검토 기준이 원본과 다릅니다. 담당자와 버전 정보를 확인하세요.' };
    }
    return { preset };
  }
  function correctionLink(target, row, original) {
    const id = row.change_id;
    const link = button(original ? 'correction-parent' : 'correction-' + id, undefined, async () => {
      const origin = document.activeElement;
      if (await select(id) && [origin, document.body].includes(document.activeElement)) $('change-heading').focus();
    }, target, false);
    link.className = 'correction-link';
    if (!original) link.dataset.correctionId = id;
    if (original) link.append(node('span', '원본 요청'));
    link.append(node('strong', row.title || '요청 열기', 'correction-title'));
    if (row.status) link.append(node('span', queueStatuses.get(row.status) || row.status, 'correction-status'));
    link.append(node('small', id, 'correction-reference'));
  }
  function correctionLinks(data, target) {
    if (data.parent_relation === 'CORRECTS_REJECTED' && data.parent_change_id) {
      const source = rows.find(item => item.change_id === data.parent_change_id);
      correctionLink(target, source || { change_id: data.parent_change_id }, true);
    }
    if (data.status !== 'REJECTED') return;
    const children = rows.filter(row => row.parent_change_id === data.change_id &&
      row.parent_relation === 'CORRECTS_REJECTED' && row.status !== 'INTEGRITY_INVALID');
    if (!children.length) return;
    const list = node('details', undefined, 'correction-list');
    list.open = children.length <= 2;
    list.append(node('summary', '연결된 수정 요청 ' + children.length + '건'));
    for (const child of children) correctionLink(list, child, false);
    target.append(list);
  }
  function renderStages(stages, currentStatus, rejection) {
    stages.replaceChildren();
    for (const [status, label, stage] of [
      ['DRAFT', '작성·평가'], ['PENDING_DOMAIN_REVIEW', '현업 검토', 'DOMAIN'],
      ['PENDING_RELEASE', '최종 검토', 'RELEASE'], ['APPROVED_FOR_DEMO', '데모 승인'],
    ]) {
      const rejected = stage && stage === rejection;
      const item = node('li', rejected ? label + ' 반려' : label);
      item.dataset.state = rejected ? 'rejected' : status === currentStatus ? 'current' : 'other';
      if (status === currentStatus) item.setAttribute('aria-current', 'step');
      stages.append(item);
    }
  }
  function renderCorrectionDecision(data, review) {
    if (data.status !== 'REJECTED' || current !== data) return;
    const note = review?.decisions?.find(item => item.decision === 'REJECT' &&
      item.output_revision === data.revision && ['DOMAIN', 'RELEASE'].includes(item.stage));
    renderStages($('correction-stages'), data.status, note?.stage);
    const reason = $('correction-reason');
    reason.replaceChildren();
    if (!review) {
      const link = node('a', '검토 기록에서 반려 사유 확인');
      link.href = '#review-title';
      reason.append(link);
    } else {
      const heading = node('h3', '반려 사유');
      if (note?.actor_id) heading.append(node('small', note.actor_id));
      reason.append(heading, node('p', note?.reason || '현재 버전에 기록된 반려 사유가 없습니다.', 'correction-note'));
    }
    const action = $('correct-change');
    if (action) action.onclick = () => openCreate(data, note);
    if (parent === data && $('create-dialog').open) describeParent(data, note);
  }
  function correctionReview(data, target) {
    const section = node('section', undefined, 'correction-review');
    section.setAttribute('aria-label', '반려 기록');
    const reason = node('div');
    reason.id = 'correction-reason';
    reason.setAttribute('aria-live', 'polite');
    section.append(reason);
    if (role('ANALYST')) {
      const action = button('correct-change', '수정 요청 만들기', () => openCreate(data), section);
      action.className = 'btn btn-primary';
      const { error } = matchingPreset(data);
      if (error) {
        const help = node('p', error, 'gate-warning');
        help.id = 'correction-help';
        action.dataset.unavailable = 'true';
        action.setAttribute('aria-describedby', help.id);
        section.append(help);
      }
    }
    target.append(section);
    renderCorrectionDecision(data, null);
  }
  const csvRepairs = new Map([
    ['INVALID_UTF8', '파일을 UTF-8 CSV로 다시 저장하세요.'],
    ['INVALID_CSV', '쉼표와 큰따옴표의 위치를 확인하세요.'],
    ['INVALID_HEADER', '첫 줄을 case_id,claim_days,case_context 순서로 맞추세요.'],
    ['TOO_MANY_ROWS', '머리글을 제외하고 1000행까지 점검할 수 있습니다.'],
    ['INVALID_COLUMN_COUNT', '한 행에 열 세 개가 필요합니다. JSON 전체를 큰따옴표로 감싸세요.'],
    ['INVALID_CASE_ID', '양식에 있는 사례 ID를 그대로 입력하세요.'],
    ['UNKNOWN_CASE_ID', '이 요청에 등록된 사례 ID인지 확인하세요.'],
    ['DUPLICATE_CASE_ID', '같은 사례는 한 행만 남기세요.'],
    ['MISSING_CASE_ID', '빠진 사례의 행을 추가하세요.'],
    ['INVALID_INTEGER', '답변 일수는 0부터 9999까지의 정수로 입력하세요.'],
    ['INVALID_CLAIM_DAYS', '답변 일수는 0부터 9999까지의 정수로 입력하세요.'],
    ['INVALID_CONTEXT', '양식의 JSON 형식과 날짜, 특약 정보를 확인하세요.'],
  ]);

  function csvDetails(target, cases, defaults, revision) {
    const heading = node('div', undefined, 'csv-heading');
    heading.append(node('strong', '입력 점검 완료'), node('span', '개정 ' + revision + ' · ' + cases.length + '건'));
    const detail = node('div'); detail.id = 'csv-case-detail';
    target.append(heading, node('p', '평가할 답변과 조건을 확인하세요. 통과 여부는 평가 후에 알 수 있습니다.'));
    function show(item) {
      const ctx = item.case_context, reference = defaults.get(item.case_id);
      const value = node('div', undefined, 'csv-answer');
      value.append(node('strong', item.case_id), node('span', '답변 ' + item.claim_days + '일'));
      if (reference) value.append(node('small', '입력 기본값 ' + reference.claim_days + '일'));
      const entries = [...dateLabels].map(([key, label]) => [label, ctx[key] || '미입력']);
      entries.push(['기록 기준 시각', ctx.recorded_as_of?.replace('T', ' ').replace(/(\.0{6})?Z$/, ' UTC') || '미입력', 'csv-wide']);
      entries.push(['특약', ctx.rider_context_status === 'CONFIRMED'
        ? (ctx.riders?.length ? '확인 ' + ctx.riders.length + '건' : '없음으로 확인') : '확인되지 않음']);
      detail.replaceChildren(value, facts(entries));
      for (const [index, rider] of (ctx.riders || []).entries()) {
        const conditions = facts([
          ['특약 코드', rider.code, 'csv-wide'],
          ['가입일', rider.enrolled_from || '미입력'],
          ['종료일', rider.enrolled_to || '미입력'],
          ['확인 근거', rider.confirmation_evidence_id || '미입력', 'csv-wide'],
        ]);
        conditions.setAttribute('aria-label', '특약 ' + (index + 1));
        detail.append(conditions);
      }
    }
    if (cases.length > 1) {
      const label = node('label', '입력을 확인할 사례', 'form-label');
      const select = node('select', undefined, 'form-select');
      select.id = 'csv-case-selector'; label.htmlFor = select.id;
      for (const row of cases) {
        const option = node('option', row.case_id + ' · ' + row.claim_days + '일');
        option.value = row.case_id; select.append(option);
      }
      select.value = cases[0].case_id;
      select.onchange = () => show(cases.find(item => item.case_id === select.value));
      target.append(label, select);
    }
    show(cases[0]);
    target.append(detail);
  }

  function csvPreview(data, target, preset, updateSubmission, notifyStale) {
    const form = node('form'), heading = node('div', undefined, 'csv-heading');
    const file = node('input'), label = node('label', '합성 사례 파일', 'form-label'), result = node('div');
    form.id = 'case-csv-form'; file.id = 'case-csv'; label.htmlFor = file.id; file.type = 'file';
    file.accept = '.csv,text/csv'; file.required = true; file.className = 'form-control';
    result.id = 'case-csv-result'; result.setAttribute('aria-live', 'polite'); result.tabIndex = -1;
    const defaults = new Map((preset?.case_inputs || []).map(row => [row.case_id, row]));
    const template = caseTemplate(preset?.case_inputs);
    heading.append(node('h3', '합성 사례 CSV 점검', 'h3'));
    if (template) button('download-case-template', 'CSV 양식 저장', () => {
      if (!valid()) return;
      const url = URL.createObjectURL(new Blob([template], { type: 'text/csv;charset=utf-8' }));
      const link = node('a');
      link.href = url; link.download = 'caseproof-cases.csv';
      try { link.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }, heading, false);
    const hint = node('p', (template ? '양식에는 등록된 사례의 기본값이 들어 있습니다. ' : '') +
      '실제 고객 정보는 넣지 마세요. UTF-8 CSV · 최대 256 KiB');
    hint.id = 'csv-hint'; file.setAttribute('aria-describedby', hint.id);
    const example = node('details');
    example.append(node('summary', 'CSV 열과 작성 방법'),
      node('pre', 'case_id,claim_days,case_context'),
      node('p', '등록된 사례를 한 행씩 넣고 답변 일수를 0~9999 사이 정수로 적으세요. 마지막 열에는 날짜와 특약을 JSON으로 입력합니다.'));
    const actions = node('div', undefined, 'btn-list');
    form.append(heading, hint, example, label, file, actions);
    const inspect = button('preview-case-csv', 'CSV 점검', () => {}, actions, false);
    inspect.type = 'submit';
    const reset = button('clear-case-csv', '파일 선택 해제', () => {
      if (!valid()) return;
      file.value = '';
      file.onchange(); file.focus();
    }, actions, false);
    reset.hidden = true;
    const path = '/api/v1/changes/' + data.change_id + '/evaluation-runs';
    let prepared, pending, checkedFile;
    const e = epoch, s = selection;
    const valid = () => e === epoch && s === selection && current === data && form.isConnected;
    form.append(result);
    const evaluate = button('evaluate-case-csv', '점검한 사례로 평가', () => {
      if (valid() && prepared && checkedFile === file.files?.[0] && !evaluate.disabled && !client.pending()) {
        void mutate(path, prepared, data.revision);
      }
    }, form);
    evaluate.dataset.unavailable = 'true';
    target.append(form);

    function clear() {
      pending?.abort(); pending = null; prepared = null; checkedFile = null;
      result.replaceChildren(); result.removeAttribute('aria-busy'); inspect.disabled = false;
      evaluate.dataset.unavailable = 'true'; lock();
    }
    file.onchange = () => { clear(); reset.hidden = !file.files?.length; updateSubmission(); };
    form.onsubmit = async event => {
      event.preventDefault();
      clear();
      const chosen = file.files?.[0];
      if (!chosen || !valid()) return;
      if (chosen.size > csvLimit) {
        result.textContent = '256 KiB 이하의 합성 사례 CSV를 선택하세요.'; result.focus(); return;
      }
      const controller = new AbortController(); pending = controller; inspect.disabled = true;
      result.textContent = 'CSV 점검 중…'; result.setAttribute('aria-busy', 'true');
      try {
        const preview = await client.previewCsv(path, chosen, data.revision, controller.signal);
        if (!valid() || pending !== controller || chosen !== file.files?.[0]) return;
        result.replaceChildren();
        if (preview.ready) {
          const rows = preview.evaluation.case_inputs;
          if (preview.errors_truncated !== false || preview.evaluation.suite_version_id !== data.suite_version_id ||
              !normalizedEvaluation(preview.evaluation) ||
              (preset && (rows.length !== defaults.size || rows.some(item => !defaults.has(item.case_id))))) {
            throw new Error('CSV 점검 결과가 현재 평가 대상과 다릅니다. 사례 ID와 건수를 확인하세요.');
          }
          csvDetails(result, rows, defaults, data.revision);
          prepared = preview.evaluation; checkedFile = chosen; evaluate.dataset.unavailable = 'false';
        } else {
          const list = node('ol', undefined, 'csv-errors');
          for (const error of preview.errors) {
            const entry = node('li', csvRepairs.get(error.code) || '입력을 확인하세요.');
            entry.append(node('small', [error.row == null ? '파일' : error.row + '행', error.column, error.code, error.case_id]
              .filter(Boolean).join(' · ')));
            list.append(entry);
          }
          result.append(node('strong', preview.errors_truncated ? '처음 50개 오류를 표시합니다.' : '오류를 고친 파일을 다시 선택하세요.'), list);
        }
      } catch (error) {
        if (!valid() || pending !== controller) return;
        if (mustWithhold(error)) return withholdDetail(error.message);
        if (error.status === 409 && ['STALE_REVISION', 'INVALID_STATUS'].includes(error.code)) {
          notifyStale();
          result.textContent = '요청이 변경되어 점검을 중단했습니다. 아래에서 최신 상태를 다시 열고 CSV를 선택하세요.';
          return;
        }
        result.textContent = error.message || 'CSV를 점검할 수 없습니다.';
      } finally {
        if (valid() && pending === controller) {
          pending = null; inspect.disabled = false; result.removeAttribute('aria-busy');
          if ([file, inspect, document.body].includes(document.activeElement)) result.focus();
          lock();
        }
      }
    };
    return evaluate;
  }
  function render(data, run) {
    current = data; syncSelectedRow(); $('detail').replaceChildren(); resetPanels();
    const target = $('detail'), heading = node('h3', data.title, 'detail-heading');
    heading.id = 'change-heading'; heading.tabIndex = -1;
    heading.setAttribute('aria-describedby', 'change-status');
    const id = node('p', data.change_id); id.id = 'change-id'; target.append(heading, id);
    const state = node('strong', data.status); state.id = 'change-status'; state.dataset.status = data.status;
    const meta = node('div', undefined, 'change-meta'); meta.append(state, node('p', 'Revision ' + data.revision)); target.append(meta);
    const stages = node('ol', undefined, 'review-stages'); stages.setAttribute('aria-label', '검토 단계 · 현재 상태만 표시');
    target.append(stages);
    if (data.status === 'REJECTED') {
      stages.id = 'correction-stages';
      correctionReview(data, target);
    } else renderStages(stages, data.status);
    correctionLinks(data, target);
    const result = node('div'); result.id = 'run-result';
    if (run) renderLatest(result, data, run);
    else result.append(node('p', '평가 결과가 없습니다.'));
    target.append(result);
    const actions = node('div', undefined, 'btn-list'); target.append(actions);
    const controls = new Map();
    let updateReady = lock;
    const own = workspace.actor.actor_id === data.requester_id;
    if (role('ANALYST') && own && data.status === 'DRAFT') {
      const match = matchingPreset(data).preset;
      const preset = validCsvCases(match?.case_inputs) ? match : null;
      const inputs = [];
      if (preset) {
        const form = node('form'); form.id = 'case-form';
        form.append(node('h3', run ? '새 평가에 쓸 답변 일수' : '사례별 답변 일수', 'h3'),
          node('p', run ? '입력란은 규칙 팩 기본값으로 시작합니다. 저장된 평가 결과는 위의 근거 보기에서 확인하세요.'
            : '규칙 팩의 기본값이 채워져 있습니다. 평가할 답변에 적힌 일수를 입력하세요.'));
        preset.case_inputs.forEach((item, index) => {
          const row = node('div', undefined, 'case-row'), label = node('label', item.case_id + ' · 답변 일수'), input = node('input');
          label.htmlFor = 'case-' + index; input.id = label.htmlFor; input.type = 'number';
          input.min = '0'; input.max = '9999'; input.step = '1'; input.required = true;
          input.value = String(item.claim_days); input.dataset.caseInput = item.case_id; input.className = 'form-control';
          inputs.push(input); row.append(label, input); form.append(row);
        });
        form.oninput = updateSubmission;
        const evaluate = button('evaluate', '전체 사례 평가', () => {}, form); evaluate.type = 'submit';
        form.onsubmit = event => {
          event.preventDefault();
          if (evaluate.disabled || data !== current || $('case-csv')?.files?.length) return;
          const case_inputs = preset.case_inputs.map((item, i) => ({ ...item, claim_days: Number(inputs[i].value) }));
          mutate('/api/v1/changes/' + data.change_id + '/evaluation-runs', { suite_version_id: data.suite_version_id, case_inputs }, data.revision);
        };
        const source = node('p', 'CSV 파일을 선택했습니다. 수동으로 평가하려면 아래에서 파일 선택을 해제하세요.');
        source.id = 'manual-evaluation-help'; source.hidden = true;
        evaluate.setAttribute('aria-describedby', source.id);
        form.append(source);
        controls.set('evaluate', evaluate); target.append(form);
      } else target.append(node('p', '등록된 평가 입력을 찾지 못했습니다. 서버 팩 설정을 확인하세요.'));
      const csvEvaluation = csvPreview(data, target, preset, updateSubmission, () => markStale());
      if (!preset) controls.set('evaluate', csvEvaluation);
      const ready = run?.completion === 'COMPLETE' && run.gate_summary === 'PASS';
      const submit = button('submit-change', '현업 검토 제출', () => {
        if (!submit.disabled && current === data) return mutate('/api/v1/changes/' + data.change_id + '/submit', {}, data.revision);
      }, actions);
      controls.set('submit', submit); submit.setAttribute('aria-describedby', 'submit-help');
      const guidance = !run ? '전체 사례 평가를 통과하면 현업 검토에 제출할 수 있습니다.'
        : run.completion !== 'COMPLETE' ? '최신 평가를 완료하지 못했습니다. 원인을 확인하고 전체 사례를 다시 평가하세요.'
        : !ready ? '최신 평가를 통과하지 못했습니다. 판정 근거와 입력값을 확인하고 전체 사례를 다시 평가하세요.'
        : '최근에 통과한 평가를 제출합니다. 서버가 출처 요건과 검토 단계, 권한을 다시 확인합니다.';
      const help = node('p', guidance, 'w-100 mb-0'); help.id = 'submit-help'; help.setAttribute('role', 'status'); actions.append(help);
      function updateSubmission() {
        const csv = !!$('case-csv')?.files?.length;
        if (preset) {
          controls.get('evaluate').dataset.unavailable = String(csv);
          $('manual-evaluation-help').hidden = !csv;
          for (const input of inputs) input.readOnly = csv;
        }
        const dirty = csv || inputs.some((input, i) => input.value !== String(preset.case_inputs[i].claim_days));
        submit.dataset.unavailable = String(!ready || dirty);
        help.textContent = submit.dataset.historyBlock === 'stale' ? '열어 둔 평가와 저장 이력이 다릅니다. 최신 상태를 다시 열어 확인하세요.'
          : submit.dataset.historyBlock === 'checking' ? '저장된 최신 평가를 확인 중입니다.'
          : dirty && run ? '입력이 바뀌었습니다. 제출하려면 전체 사례를 다시 평가하세요.'
          : submit.dataset.denied === 'true' ? '현재 조건으로 제출할 수 없습니다. 검토 기록을 확인하세요.' : guidance;
        lock();
      }
      updateReady = updateSubmission;
      updateReady();
    }
    const actor = workspace.actor.actor_id;
    const stage = data.status === 'PENDING_DOMAIN_REVIEW' && role('DOMAIN_REVIEWER') ? 'domain-decision' : data.status === 'PENDING_RELEASE' && role('RELEASE_APPROVER') && actor !== data.domain_reviewer_id ? 'release-decision' : null;
    if (stage && actor !== data.requester_id && actor !== data.owner_id) {
      for (const [value, label] of [['APPROVE', '승인'], ['REJECT', '반려']]) {
        const b = button('decision-' + value, label, () => openDecision(data, stage, value, label, b, loadReview), actions);
        b.dataset.decision = value;
        controls.set(stage.split('-')[0] + '_' + value.toLowerCase(), b);
      }
    }
    const markStale = runHistory(target, data, run, state => {
      for (const control of controls.values()) control.dataset.historyBlock = state;
      if ($('evaluate-case-csv')) $('evaluate-case-csv').dataset.historyBlock = state;
      if (state === 'stale') {
        if ($('latest-evaluation-title')) $('latest-evaluation-title').textContent = '열어 둔 평가 결과';
        else result.textContent = '처음 열었을 때는 평가 기록이 없었습니다.';
        if (decision) cancelDecision();
      }
      updateReady();
    });
    const loadReview = bindReview(data, run, controls, markStale);
    if (data.status === 'REJECTED') loadReview();
    $('load-evidence').onclick = () => loadEvidence(data, markStale);
    const metadata = node('details', undefined, 'change-refs');
    metadata.append(node('summary', '담당자와 버전 정보')); refs(data, metadata); target.append(metadata);
    lock();
    return markStale;
  }
  function facts(entries) {
    const list = node('dl', undefined, 'proof-facts');
    for (const [label, value, className] of entries) list.append(node('dt', label), node('dd', value ?? '—', className));
    return list;
  }
  const reasonLabels = new Map([
    ['SOURCE_NOT_ELIGIBLE', '출처 요건 미충족'], ['CASE_NOT_PASS', '통과하지 못한 사례가 있습니다.'],
    ['EVALUATION_INCOMPLETE', '평가 미완료'], ['INSUFFICIENT_CASE_COVERAGE', '필수 사례 부족'],
    ['INSUFFICIENT_POLICY_VERSION_COVERAGE', '규칙 버전 검증 부족'],
    ['NO_APPLICABLE_APPROVED_RULE', '해당 시점에 적용할 승인 규칙 없음'],
    ['APPROVED_RULE_SELECTED', '승인된 규칙 적용'], ['RIDER_NOT_APPLICABLE', '특약 적용 대상 아님'],
    ['UNKNOWN_RIDER_CONTEXT', '특약 정보 미확인'], ['MISSING_REQUIRED_DATE', '필수 기준일 누락'],
    ['POLICY_CONFLICT', '규칙 간 충돌'],
    ['OUTSIDE_BUSINESS_INTERVAL', '업무 기준일이 적용 기간 밖에 있음'], ['LOWER_PRIORITY', '낮은 우선순위'],
    ['FORBIDDEN', '역할 권한 없음'], ['SEPARATION_OF_DUTIES', '다른 검토자 필요'],
    ['RELEASE_GATE_BLOCKED', '평가 또는 출처 조건 미충족'],
  ]);
  const describeReason = code => reasonLabels.get(code) ?? code;

  function openDecision(data, stage, value, label, control, loadReview) {
    if (control.disabled || current !== data || $('decision-dialog').open) return;
    const final = stage === 'release-decision';
    const title = (final ? '최종 ' : '현업 ') + label;
    const reject = value === 'REJECT';
    decision = { path: '/api/v1/changes/' + data.change_id + '/' + stage, value, revision: data.revision, control, ready: false };
    $('decision-dialog').dataset.intent = value;
    $('decision-title').textContent = title;
    $('decision-save').textContent = title + ' 기록';
    $('decision-effect').textContent = reject ? '이 요청의 검토를 종료합니다. 수정하려면 새 요청을 만들어야 합니다.'
      : final ? '데모 승인을 기록하고 이 요청의 검토를 종료합니다.' : '현업 승인 사유와 함께 최종 검토로 넘깁니다.';
    $('decision-target').replaceChildren(node('strong', data.title),
      node('span', '개정 ' + data.revision + ' · 요청자 ' + data.requester_id), node('code', data.change_id));
    $('reason').value = ''; $('reason-length').textContent = '0 / 500';
    $('decision-retry').onclick = loadReview;
    pendingDecision();
    showDialog('decision-dialog');
    loadReview();
  }

  function pendingDecision() {
    decision.ready = false;
    $('decision-brief').textContent = '검토 조건과 이전 결정 기록을 확인하고 있습니다…';
    $('decision-brief').setAttribute('aria-busy', 'true');
    $('decision-retry').hidden = true;
    $('reason').disabled = true;
    $('decision-save').dataset.unavailable = 'true';
    $('decision-save').disabled = true;
  }

  function confirmDecision(data, run, review) {
    if (decision.control.dataset.denied === 'true') {
      cancelDecision();
      message(new Error('검토 조건이 달라져 결정 창을 닫았습니다. 현재 조건을 확인하세요.'));
      return;
    }
    const evaluation = review.evaluation;
    const final = data.status === 'PENDING_RELEASE';
    const prior = review.decisions[0];
    const priorMatches = final ? review.decisions.length === 1 && prior?.stage === 'DOMAIN' &&
      prior.decision === 'APPROVE' && prior.actor_id === data.domain_reviewer_id && prior.output_revision === data.revision &&
      prior.input_revision === data.revision - 1 && typeof prior.reason === 'string' && prior.reason.trim()
      : review.decisions.length === 0;
    if (!priorMatches || !run || !evaluation || run.id !== data.active_run_id || run.change_id !== data.change_id ||
        run.recorded_revision !== data.revision - (final ? 2 : 1) || evaluation.recorded_revision !== run.recorded_revision ||
        evaluation.completion !== run.completion || evaluation.run_config_sha256 !== run.run_config_sha256 ||
        !contextPattern.test(run.run_config_sha256) || !['PASS', 'BLOCK'].includes(evaluation.current_gate_summary) ||
        !['ELIGIBLE', 'BLOCKED'].includes(review.current_approval_eligibility)) {
      return withholdDetail('결정 대상과 저장 평가 또는 선행 검토 기록이 다릅니다. 새로고침 후 다시 선택하세요.');
    }
    const brief = $('decision-brief');
    const passed = run.case_results.filter(row => row.verdict === 'PASS').length;
    const metrics = node('dl', undefined, 'decision-metrics');
    for (const [label, value, blocked] of [
      ['저장 평가 · 개정 ' + run.recorded_revision, passed + ' / ' + run.case_results.length + '건 통과', run.gate_summary !== 'PASS'],
      ['현재 평가 조건', evaluation.current_gate_summary === 'PASS' ? '충족' : '미충족', evaluation.current_gate_summary !== 'PASS'],
      ['현재 출처', evidenceLabels.get(review.current_approval_eligibility), review.current_approval_eligibility !== 'ELIGIBLE'],
    ]) {
      const cell = node('div');
      cell.append(node('dt', label), node('dd', value, blocked ? 'is-blocked' : ''));
      metrics.append(cell);
    }
    brief.replaceChildren(metrics);
    if (evaluation.gate_reasons.length) brief.append(node('p', evaluation.gate_reasons.map(describeReason).join(' · '), 'gate-warning'));
    if (prior) {
      const note = node('div', undefined, 'decision-prior');
      note.append(node('strong', '현업 승인 사유 · ' + prior.actor_id), node('p', prior.reason));
      brief.append(note);
    }
    brief.setAttribute('aria-busy', 'false');
    decision.ready = true;
    $('reason').disabled = false;
    $('decision-save').dataset.unavailable = 'false';
    lock();
  }

  function revisionNotice(opened, revision, source, reopen) {
    const notice = node('div', undefined, 'revision-notice');
    const description = source === 'review' ? '에 새 평가가 있습니다.' : '의 증거입니다.';
    notice.append(node('strong', '개정 ' + revision + description),
      node('p', '열어 둔 개정 ' + opened.revision + ' 이후 요청이 바뀌었습니다.'));
    button('reopen-from-' + source, '최신 요청 열기', reopen, notice, false);
    return notice;
  }

  function bindReview(data, run, controls, markStale) {
    const trigger = $('load-review'), panel = $('review-record'), s = selection;
    trigger.onclick = async () => {
      if (trigger.disabled || s !== selection) return;
      trigger.disabled = true;
      panel.textContent = '현재 검토 조건을 확인하고 있습니다…';
      if (data.status === 'REJECTED') renderCorrectionDecision(data, null);
      if (decision && $('decision-dialog').open) pendingDecision();
      try {
        const review = await client.get('/api/v1/changes/' + data.change_id + '/review');
        if (s !== selection) return;
        if (review.historical_integrity !== 'VALID') return withholdDetail('기록의 무결성을 확인할 수 없습니다.');
        const evaluation = review.evaluation;
        // Only keep editable draft inputs if the newer review still permits this actor to evaluate.
        if (data.status === 'DRAFT' && review.status === 'DRAFT' && review.change_id === data.change_id &&
            Number.isSafeInteger(review.revision) && review.revision > data.revision &&
            evaluation?.recorded_revision === review.revision && evaluation.run_id && evaluation.run_id !== run?.id &&
            review.actions?.evaluate?.allowed === true && controls.has('evaluate')) {
          const reopen = markStale(evaluation);
          panel.replaceChildren(revisionNotice(data, review.revision, 'review', reopen));
          return;
        }
        if (review.change_id !== data.change_id || review.revision !== data.revision ||
            review.status !== data.status || evaluation?.run_id !== run?.id ||
            evaluation?.gate_summary !== run?.gate_summary) {
          return withholdDetail('열어 둔 변경과 검토 기록이 다릅니다. 새로고침 후 다시 선택하세요.');
        }
        const entries = [['현재 출처 적격성', evidenceLabels.get(review.current_approval_eligibility)]];
        if (evaluation) {
          entries.push(['저장된 평가', gateLabels.get(evaluation.gate_summary) || evaluation.gate_summary],
            ['현재 평가 조건', gateLabels.get(evaluation.current_gate_summary) || evaluation.current_gate_summary]);
        }
        const actionLabels = { evaluate: '평가', submit: '제출', domain_approve: '현업 승인', domain_reject: '현업 반려',
          release_approve: '최종 승인', release_reject: '최종 반려' };
        for (const [key, control] of controls) {
          const action = review.actions[key];
          control.dataset.denied = String(action?.allowed !== true);
          if (key === 'evaluate') $('evaluate-case-csv').dataset.denied = control.dataset.denied;
          entries.push([actionLabels[key], action?.allowed === true ? '조회 시점 허용' : describeReason(action?.reason) || '확인 불가']);
        }
        $('case-form')?.oninput?.();
        lock();
        panel.replaceChildren(facts(entries));
        if (evaluation?.gate_reasons.length) panel.append(node('p', evaluation.gate_reasons.map(describeReason).join(' · '), 'gate-warning'));
        panel.append(node('h3', '결정 사유'));
        if (!review.decisions.length) panel.append(node('p', '아직 기록된 결정이 없습니다.'));
        for (const note of review.decisions) {
          const item = node('div', undefined, 'decision-entry');
          const stage = note.stage === 'DOMAIN' ? '현업 검토' : '최종 검토';
          item.append(node('strong', stage + ' · ' + (note.decision === 'APPROVE' ? '승인' : '반려')),
            node('p', note.reason), node('small', note.actor_id + ' · Revision ' + note.output_revision));
          panel.append(item);
        }
        if (review.seal) {
          const seal = node('details');
          seal.append(node('summary', '승인 당시 출처 ' + review.seal.sources.length + '건'));
          for (const source of review.seal.sources) {
            seal.append(facts([['정책 버전', source.policy_version_id], ['당시 상태', source.status], ['SHA-256', source.payload_sha256]]));
          }
          panel.append(seal);
        }
        if (data.status === 'REJECTED') renderCorrectionDecision(data, review);
        if (decision && $('decision-dialog').open) confirmDecision(data, run, review);
      } catch (error) {
        if (s !== selection) return;
        if (decision && $('decision-dialog').open && !mustWithhold(error)) {
          panel.textContent = '검토 기록을 조회하지 못했습니다.';
          $('decision-brief').textContent = '검토 조건을 확인하지 못했습니다. 연결을 확인하고 다시 시도하세요.';
          $('decision-brief').setAttribute('aria-busy', 'false');
          $('decision-retry').hidden = false;
        } else readFailure(error, panel);
      } finally {
        if (s === selection) trigger.disabled = false;
      }
    };
    return trigger.onclick;
  }

  const snapshotKeys = ['candidate_snapshot_id', 'source_bundle_id', 'dataset_version_id', 'suite_version_id', 'evaluator_version_id'];
  function savedDays(report, run, rows) {
    if (report?.schema !== 'evaluation_day_comparison_v1' || report.run_id !== run.id ||
        report.recorded_revision !== run.recorded_revision || !contextPattern.test(run.run_input_sha256) ||
        report.run_input_sha256 !== run.run_input_sha256 || !Array.isArray(report.cases) ||
        report.cases.length !== rows.length) return null;
    const days = new Map(report.cases.map(c => [c?.case_id, c]));
    if (days.size !== rows.length || new Set(rows.map(r => r.case_id)).size !== rows.length) return null;
    const validDays = value => Number.isInteger(value) && value >= 0 && value <= 9999;
    for (const row of rows) {
      const item = days.get(row.case_id);
      if (!item) return null;
      const { status, actual_days: actual, expected_days: expected, delta_days: delta } = item;
      if (status === 'AVAILABLE') {
        if (row.complete !== true || row.error_code || !validDays(actual) || !validDays(expected) ||
            delta !== actual - expected || row.verdict !== (delta === 0 ? 'PASS' : 'FAIL')) return null;
      } else if (actual !== null || expected !== null || delta !== null ||
                 status !== (row.complete ? 'NOT_RECORDED' : 'INCONCLUSIVE')) return null;
    }
    return days;
  }

  function dayChart(item, sharedScale) {
    if (item.status === 'NOT_RECORDED') return node('p', '이 평가에 저장된 일수가 없습니다.', 'day-note');
    if (item.status === 'INCONCLUSIVE') return node('p', '판정을 확정할 수 없어 일수를 대조할 수 없습니다.', 'gate-warning');
    const { actual_days: actual, expected_days: expected, delta_days: delta } = item;
    const figure = node('figure', undefined, 'day-chart');
    figure.dataset.match = String(delta === 0);
    const caption = delta === 0 ? '평가 결과와 조항 기준이 일치합니다.'
      : '평가 결과가 기준보다 ' + Math.abs(delta) + '일 ' + (delta < 0 ? '짧습니다.' : '깁니다.');
    figure.append(node('figcaption', caption));
    const scale = sharedScale ?? Math.max(actual, expected, 1);
    for (const [label, amount] of [['평가 결과', actual], ['조항 기준', expected]]) {
      const line = node('div'), track = node('span', undefined, 'day-track'), bar = node('span');
      track.setAttribute('aria-hidden', 'true');
      bar.setAttribute('style', 'width:' + (100 * amount / scale) + '%');
      track.append(bar);
      line.append(node('span', label), track, node('strong', amount + '일'));
      figure.append(line);
    }
    return figure;
  }

  function matchingClause(report, run, row) {
    if (report?.version !== 1 || report.run_id !== run.id) return null;
    if (report.availability === 'UNAVAILABLE' && report.reason === 'NO_SAVED_COVERAGE') return { unavailable: true };
    if (report.availability !== 'AVAILABLE' || report.recorded_revision !== run.recorded_revision ||
        !Array.isArray(report.cases) || !Array.isArray(report.clauses) ||
        snapshotKeys.some(key => run[key] !== report[key]) ||
        !contextPattern.test(run.run_input_sha256) || report.run_input_sha256 !== run.run_input_sha256) return null;
    const matches = report.cases.filter(c => c.case_id === row.case_id);
    const c = matches[0];
    if (matches.length !== 1 || c.verdict !== row.verdict || c.complete !== row.complete ||
        (c.error_code ?? null) !== (row.error_code ?? null)) return null;
    const clauses = report.clauses.filter(clause => clause.rule_id === c.selected_rule_id);
    const clause = clauses[0];
    if (c.complete && (!c.selected_rule_id || clauses.length !== 1 || !Array.isArray(clause.case_ids) ||
        !clause.case_ids.includes(c.case_id))) return null;
    return { c, clause: c.complete ? clause : null };
  }

  async function caseProof(report, run, row, needsCorrection, path) {
    const mismatch = () => node('p', '저장된 평가와 조항 기록이 일치하지 않습니다. 다시 조회하세요.', 'gate-warning');
    const match = matchingClause(report, run, row);
    if (!match) return mismatch();
    if (match.unavailable) return node('p', '이 평가에는 저장된 조항별 기록이 없습니다.');
    const { c, clause } = match;
    const content = node('div');
    if (run.schema === 'evaluation_run_v2') {
      try {
        const days = savedDays(await client.get(path + '/day-comparison'), run, run.case_results);
        if (!days) return mismatch();
        content.append(dayChart(days.get(row.case_id)));
      } catch (error) {
        if (mustWithhold(error)) throw error;
        content.append(node('p', '일수 대조를 불러오지 못했습니다. 근거를 닫고 다시 열어 주세요.', 'day-note'));
      }
    } else if (c.verdict === 'FAIL') {
      content.append(node('p', '답변 일수가 적용 조항에서 정한 일수와 다릅니다.', 'gate-warning'));
    } else if (!c.complete) content.append(node('p', '판정을 확정할 수 없습니다.', 'gate-warning'));
    const recorded = c.recorded_as_of?.replace('T', ' ').replace(/(\.0{6})?Z$/, ' UTC');
    const entries = [['업무 기준일', c.basis_date], ['기록 기준 시각', recorded]];
    if (c.complete) entries.unshift(['적용 조항', clause.clause_id], ['적용 규칙', clause.rule_id], ['정책 버전', clause.policy_version]);
    if (c.tie_rule_ids.length) entries.push(['동순위 후보', c.tie_rule_ids.join(', ')]);
    const reasons = [...new Set([c.error_code, ...c.reason_codes].filter(Boolean))];
    if (reasons.length) entries.push(['해석 근거', reasons.map(describeReason).join(' · ')]);
    content.append(facts(entries));
    if (c.candidates.length) {
      const list = node('details');
      list.append(node('summary', '검토한 규칙 후보 ' + c.candidates.length + '건'));
      for (const candidate of c.candidates) {
        list.append(node('p', [candidate.rule_id, candidate.clause_id, candidate.policy_version,
          candidate.eligible ? '적격' : '제외', ...candidate.reason_codes.map(describeReason)].join(' · ')));
      }
      content.append(list);
    }
    if (needsCorrection) {
      const input = [...document.querySelectorAll('[data-case-input]')].find(el => el.dataset.caseInput === row.case_id);
      if (input) button('edit-selected-case', '이 사례의 새 평가 입력으로 이동', () => input.focus(), content, false);
    }
    return content;
  }

  function verdictBreakdown(rows) {
    const breakdown = node('div'), bar = node('div', undefined, 'verdict-bar');
    breakdown.id = 'run-breakdown';
    bar.setAttribute('aria-hidden', 'true');
    breakdown.append(bar);
    for (const [verdict, label] of verdictLabels) {
      const count = rows.filter(row => row.verdict === verdict).length;
      if (!count) continue;
      const segment = node('span'), legend = node('span', label + ' ' + count + '건');
      segment.dataset.verdict = legend.dataset.verdict = verdict;
      segment.setAttribute('style', 'flex-grow:' + count);
      bar.append(segment);
      breakdown.append(legend);
    }
    return breakdown;
  }

  function renderLatest(target, data, run) {
    const s = selection, rows = run.case_results || [];
    const needsReview = row => row.verdict !== 'PASS' || row.complete !== true || row.critical_failure === true || !!row.error_code;
    const flagged = rows.filter(needsReview);
    const heading = node('div', undefined, 'run-heading');
    const label = run.completion === 'COMPLETE' ? gateLabels.get(run.gate_summary) : '평가 미완료';
    const gate = node('strong', label || '확인 필요', 'run-gate');
    gate.append(node('small', run.completion + ' · ' + run.gate_summary));
    gate.dataset.gate = run.gate_summary;
    const title = node('h3', '최신 평가 결과'); title.id = 'latest-evaluation-title';
    heading.append(title, gate);
    const count = node('p', [run.recorded_revision && 'Revision ' + run.recorded_revision,
      '전체 ' + rows.length + '건', '확인 필요 ' + flagged.length + '건'].filter(Boolean).join(' · '), 'run-count');
    target.append(heading, count);
    if (rows.length) target.append(verdictBreakdown(rows));
    const cases = node('div', undefined, 'case-list');
    const proof = node('section', undefined, 'case-proof');
    proof.id = 'case-proof'; proof.hidden = true; proof.tabIndex = -1;
    proof.setAttribute('aria-label', '선택 사례 근거');
    proof.setAttribute('aria-live', 'polite');
    let generation = 0, active;
    function collapse() {
      ++generation;
      active?.setAttribute('aria-expanded', 'false');
      active = null;
      proof.hidden = true;
      proof.replaceChildren();
    }
    proof.onkeydown = event => {
      if (event.key !== 'Escape' || !active) return;
      event.preventDefault();
      active.focus();
      collapse();
    };
    async function inspect(row, control) {
      if (active === control) return collapse();
      const request = ++generation;
      active?.setAttribute('aria-expanded', 'false');
      active = control;
      control.setAttribute('aria-expanded', 'true');
      proof.hidden = false;
      proof.dataset.verdict = row.verdict;
      proof.replaceChildren(node('h4', row.case_id + ' · 판정 근거'), node('p', '기록을 확인하고 있습니다…'));
      const focused = document.activeElement === control;
      try {
        const path = '/api/v1/changes/' + data.change_id + '/evaluation-runs/' + encodeURIComponent(run.id);
        const report = await client.get(path + '/coverage');
        if (s !== selection || request !== generation) return;
        const content = await caseProof(report, run, row, needsReview(row), path);
        if (s !== selection || request !== generation) return;
        proof.replaceChildren(node('h4', row.case_id + ' · 판정 근거'), content);
        if (focused && document.activeElement === control) proof.focus();
      } catch (error) {
        if (s === selection && request === generation) {
          active = null; control.setAttribute('aria-expanded', 'false'); readFailure(error, proof);
        }
      }
    }
    const controls = rows.map((row, index) => {
      const control = button('inspect-case-' + index, undefined, () => inspect(row, control), cases, false);
      control.className = 'case-link'; control.dataset.verdict = row.verdict;
      control.setAttribute('aria-controls', proof.id); control.setAttribute('aria-expanded', 'false');
      control.append(node('strong', row.case_id), node('span', verdictLabels.get(row.verdict) || row.verdict, 'verdict'),
        node('span', resolutionLabels.get(row.resolution_status) || row.resolution_status, 'resolution'),
        node('span', '근거 보기', 'case-open'));
      return control;
    });
    if (flagged.length && flagged.length < rows.length) {
      const filter = button('only-flagged', '확인 필요만 보기', () => {
        const only = filter.getAttribute('aria-pressed') !== 'true';
        filter.setAttribute('aria-pressed', String(only));
        controls.forEach((control, i) => { control.hidden = only && !needsReview(rows[i]); });
        if (active?.hidden) collapse();
      }, target, false);
      filter.setAttribute('aria-pressed', 'false');
    }
    const disclosure = node('details');
    disclosure.append(node('summary', '출처·결과 해시 참조'), node('pre', JSON.stringify({ run_id: run.id, case_results: rows }, null, 2)));
    target.append(cases, proof, disclosure);
  }

  const dimensions = new Map([
    ['presence_changed', '사례 추가·누락'], ['input_changed', '입력 변경'], ['output_changed', '출력 변경'],
    ['source_refs_changed', '출처 변경'], ['result_state_changed', '판정 상태 변경'],
  ]);
  const comparisonReasons = new Map([
    ['CASE_SET_CHANGED', '사례 구성이 다릅니다.'], ['CONFIG_CHANGED', '평가 설정이 다릅니다.'],
    ['INPUT_CHANGED', '평가 입력이 다릅니다.'], ['SOURCE_REFS_CHANGED', '참조한 출처가 다릅니다.'],
    ['VERSION_CHANGED', '평가에 사용한 버전이 다릅니다.'],
  ]);
  function sameRun(summary, selected) {
    return !!summary && !!selected && ['id', 'recorded_revision', 'completion', 'gate_summary', 'run_input_sha256',
      'run_config_sha256', 'payload_sha256', 'adapter_version_id', ...snapshotKeys].every(key => summary[key] === selected[key]);
  }

  function comparisonAudit(evidence, changeId, run) {
    const refs = evidence?.immutable_refs;
    if (evidence?.historical_integrity !== 'VALID' || !Array.isArray(refs?.run_refs)) return null;
    // The server verifies one event and one transition for each ordered revision.
    // Execution references are sparse: match those by identity, never by offset.
    const index = run.recorded_revision - 1;
    const revisions = refs.change_revision_refs;
    const events = refs.audit_event_refs, transitions = refs.transition_refs;
    const validRef = ref => changeIdPattern.test(ref?.id) && contextPattern.test(ref?.payload_sha256);
    if (!Number.isSafeInteger(index) || index < 1 || ![revisions, events, transitions].every(Array.isArray) ||
        revisions.length !== events.length || revisions.length !== transitions.length ||
        revisions.some((entry, i) => entry?.change_id !== changeId || entry.revision !== i + 1) ||
        !validRef(events[index]) || !validRef(transitions[index]) ||
        !refs.run_refs.some(ref => validRef(ref) && ref.id === run.id && ref.payload_sha256 === run.payload_sha256)) return null;
    const entry = node('li'), details = node('details');
    entry.append(node('strong', '개정 ' + run.recorded_revision + ' · 평가 저장'));
    if (run.created_at) entry.append(node('time', run.created_at.replace('T', ' ').replace(/(\.0{6})?Z$/, ' UTC')));
    details.append(node('summary', '감사 이벤트 ' + events[index].id.slice(0, 8)));
    details.append(facts([['이벤트 ID', events[index].id], ['이벤트 SHA-256', events[index].payload_sha256],
      ['전이 ID', transitions[index].id], ['전이 SHA-256', transitions[index].payload_sha256]]));
    entry.append(details);
    return entry;
  }

  function renderComparison(output, result, changeId, valid, historyFailure, noteRevision) {
    const path = '/api/v1/changes/' + changeId + '/evaluation-runs';
    const changed = result.changed_counts.any_changed, total = result.rows.length;
    const changedVerdict = row => row.baseline && row.candidate && row.baseline.verdict !== row.candidate.verdict;
    const verdictCount = result.rows.filter(changedVerdict).length;
    const summary = node('div', undefined, 'comparison-summary');
    const explanation = result.context_reasons.map(code => comparisonReasons.get(code) || code).join(' ');
    const context = result.mode === 'INCOMPLETE' ? ['완료되지 않은 평가가 있습니다.', explanation].join(' ').trim()
      : result.mode === 'CONTEXT_CHANGED' ? explanation || '비교 조건이 다릅니다.' : '입력·출처·설정이 같습니다.';
    const codes = [result.mode, ...result.context_reasons].join(' · ');
    summary.dataset.mode = result.mode;
    summary.append(node('strong', '판정 변경 ' + verdictCount + '건'),
      node('span', changed ? '전체 ' + total + '건 중 ' + changed + '건 변경' : '변경된 사례가 없습니다.'),
      node('p', context));
    output.replaceChildren(summary);
    const wrap = node('div', undefined, 'table-responsive'), table = node('table', undefined, 'table'), head = node('thead'), header = node('tr');
    for (const label of ['사례', '기준 결과', '대상 결과', '변경 항목']) header.append(node('th', label));
    head.append(header); table.append(head);
    const body = node('tbody'); body.id = 'comparison-rows';
    function badge(side) {
      const label = node('strong', verdictLabels.get(side?.verdict) || side?.verdict || '없음', 'comparison-state');
      label.dataset.verdict = side?.verdict || '';
      return label;
    }
    const filters = node('div', undefined, 'comparison-filters');
    const chips = node('div', undefined, 'comparison-chips');
    chips.id = 'comparison-filter'; chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', '사례 필터');
    const choices = new Map([['verdict', '판정 변경'], ['all', '전체 사례'], ['any_changed', '모든 변경'], ...dimensions]);
    const buttons = new Map();
    let filter = 'verdict';
    for (const [key, label] of choices) {
      const chip = button('chip-' + key, label, () => {
        filter = key; page = 0; renderRows();
      }, chips, false);
      chip.className = 'comparison-chip';
      buttons.set(key, chip);
    }
    const search = node('input', undefined, 'form-control');
    search.id = 'comparison-search'; search.type = 'search'; search.placeholder = '사례 ID 검색';
    search.setAttribute('aria-label', '사례 ID 검색');
    const visible = node('p'); visible.id = 'comparison-visible'; visible.setAttribute('role', 'status');
    const empty = node('div'); empty.id = 'comparison-empty';
    const emptyText = node('p'); empty.append(emptyText);
    button('comparison-show-all', '전체 사례 보기', () => {
      search.value = ''; filter = 'all'; page = 0; renderRows(); buttons.get('all').focus();
    }, empty, false);
    const pager = node('nav', undefined, 'comparison-pager'); pager.setAttribute('aria-label', '사례 비교 페이지');
    let page = 0;
    const pageSize = 50;
    const inspector = node('section', undefined, 'comparison-inspector'); inspector.id = 'comparison-case-detail';
    inspector.setAttribute('aria-label', '선택한 사례 근거'); inspector.tabIndex = -1;
    let active;
    function resetInspector() {
      active?.setAttribute('aria-expanded', 'false');
      active = null;
      inspector.hidden = true;
      inspector.replaceChildren();
    }
    function closeInspector() {
      active?.focus();
      resetInspector();
    }
    inspector.onkeydown = event => {
      if (event.key === 'Escape' && active) { event.preventDefault(); closeInspector(); }
    };

    function sideEvidence(side) {
      const raw = node('details');
      raw.append(node('summary', '입출력 해시와 출처 확인'));
      const fields = node('dl');
      for (const field of ['input_sha256', 'output_sha256', 'critical_failure']) {
        fields.append(node('dt', field), node('dd', String(side[field] ?? '미확인')));
      }
      raw.append(fields, node('h6', '출처 참조'));
      if (!side.source_refs.length) raw.append(node('p', '참조 없음'));
      for (const ref of side.source_refs) {
        const entry = node('p');
        entry.append(node('strong', ref.id), node('code', ref.payload_sha256));
        raw.append(entry);
      }
      return raw;
    }

    async function inspectCase(row, control) {
      if (active === control) return closeInspector();
      resetInspector();
      active = control;
      control.setAttribute('aria-expanded', 'true');
      inspector.hidden = false;
      const heading = node('div', undefined, 'comparison-heading');
      heading.append(node('h4', row.case_id));
      button('close-comparison-case', '사례 닫기', closeInspector, heading, false);
      const sides = node('div', undefined, 'comparison-sides');
      const requests = new Map(), panels = [];
      const read = url => {
        if (!requests.has(url)) requests.set(url, client.get(url));
        return url;
      };
      for (const [key, label] of [['baseline', '기준'], ['candidate', '대상']]) {
        const side = row[key], run = result[key];
        const panel = node('div');
        const title = node('h5', label + ' · 개정 ' + run.recorded_revision);
        panel.append(title);
        if (!side) panel.append(node('p', '이 실행에 사례 없음'));
        else {
          title.append(badge(side));
          panel.append(node('small', [side.complete ? '평가 완료' : '평가 미완료',
            resolutionLabels.get(side.resolution_status) || side.resolution_status, side.error_code].filter(Boolean).join(' · ')));
          if (contextPattern.test(run.run_input_sha256)) {
            const base = path + '/' + encodeURIComponent(run.id);
            const values = node('div', '저장된 일수 확인 중…');
            const clause = node('p', '근거 조항 확인 중…', 'comparison-clause');
            values.setAttribute('role', 'status');
            panel.append(clause, values);
            panels.push({ key, values, run, clause, daysUrl: read(base + '/day-comparison'),
              coverageUrl: changeIdPattern.test(run.id) ? read(base + '/coverage') : null });
          }
          panel.append(sideEvidence(side));
        }
        sides.append(panel);
      }
      const audit = node('div', '감사 로그 확인 중…', 'comparison-audit');
      const evidenceUrl = panels.some(p => p.coverageUrl) ? read('/api/v1/changes/' + changeId + '/evidence') : null;
      inspector.append(heading, sides, audit);
      inspector.focus();
      if (!requests.size) { audit.textContent = '연결된 감사 로그가 없습니다.'; return; }
      const current = () => valid() && active === control && heading.isConnected;
      try {
        // Denials must clear the active detail immediately. A transient failure
        // on one side must not mask a later denial on the other side.
        const responses = new Map();
        await Promise.all([...requests].map(async ([url, request]) => {
          try {
            const data = await request;
            if (url === evidenceUrl && ['INVALID', 'LEGACY_UNVERIFIED'].includes(data.historical_integrity)) {
              throw Object.assign(new Error('감사 기록의 무결성을 확인할 수 없습니다.'), { code: 'AUDIT_INTEGRITY_FAILURE' });
            }
            responses.set(url, data);
          } catch (error) { if (mustWithhold(error)) throw error; }
        }));
        if (!current()) return;
        const evidence = responses.get(evidenceUrl);
        const revisions = evidence?.immutable_refs?.change_revision_refs;
        const latest = Array.isArray(revisions) && revisions.at(-1);
        if (evidence?.historical_integrity === 'VALID' && latest?.change_id === changeId &&
            Number.isSafeInteger(latest.revision)) noteRevision(latest);
        const pair = panels.map(({ key, run, daysUrl }) => {
          const cases = result.rows.filter(r => r[key]).map(r => ({ ...r[key], case_id: r.case_id }));
          return savedDays(responses.get(daysUrl), run, cases)?.get(row.case_id);
        });
        const scale = Math.max(1, ...pair.flatMap(item => [item?.actual_days ?? 0, item?.expected_days ?? 0]));
        panels.forEach(({ values, clause, key, run, coverageUrl }, i) => {
          const match = matchingClause(responses.get(coverageUrl), run, { ...row[key], case_id: row.case_id });
          clause.textContent = match?.clause
            ? '근거 조항 ' + match.clause.clause_id + ' · ' + match.clause.policy_version + ' · ' + match.clause.rule_id
            : match?.unavailable ? '저장된 조항 기록이 없습니다.'
            : match ? '적용 조항 미확정' : '근거 조항을 확인할 수 없습니다.';
          if (panels.some(panel => !responses.has(panel.daysUrl))) values.textContent = '일수를 조회하지 못했습니다. 사례를 다시 선택하세요.';
          else if (pair.some(item => !item)) values.textContent = '선택한 실행과 일수 기록이 일치하지 않습니다.';
          else values.replaceChildren(dayChart(pair[i], scale));
        });
        const events = node('ol');
        const runs = [...new Map(panels.map(p => [p.run.id, p.run])).values()];
        for (const run of runs.sort((a, b) => a.recorded_revision - b.recorded_revision)) {
          events.append(comparisonAudit(evidence, changeId, run) ||
            node('li', '개정 ' + run.recorded_revision + ' · 연결된 감사 기록을 확인할 수 없습니다.'));
        }
        audit.replaceChildren(node('h5', '감사 로그'), events);
      } catch (error) {
        if (!current()) return;
        if (mustWithhold(error)) return historyFailure(error, inspector, '사례 비교 권한과 기록을 다시 확인하세요.');
        inspector.replaceChildren(heading, node('p', '근거를 조회하지 못했습니다. 사례를 다시 선택하세요.'));
      }
    }

    const previous = button('comparison-previous', '이전 50개', () => { page--; renderRows(); }, pager, false);
    const position = node('span'); position.id = 'comparison-page'; position.setAttribute('role', 'status'); pager.append(position);
    const next = button('comparison-next', '다음 50개', () => { page++; renderRows(); }, pager, false);
    function renderRows() {
      const query = search.value.trim().toLowerCase();
      for (const [key, chip] of buttons) chip.setAttribute('aria-pressed', String(key === filter));
      const rows = result.rows.filter(row => {
        if (!row.case_id.toLowerCase().includes(query)) return false;
        if (filter === 'verdict') return changedVerdict(row);
        if (filter === 'any_changed') return Object.values(row.changes).some(Boolean);
        return filter === 'all' || row.changes[filter] === true;
      });
      const pages = Math.max(1, Math.ceil(rows.length / pageSize)); page = Math.max(0, Math.min(page, pages - 1));
      const start = page * pageSize, shown = rows.slice(start, start + pageSize);
      body.replaceChildren(); resetInspector();
      shown.forEach(row => {
        const tr = node('tr'), cell = node('td'), inspect = node('button', row.case_id, 'btn btn-link comparison-case');
        inspect.type = 'button'; inspect.setAttribute('aria-controls', inspector.id); inspect.setAttribute('aria-expanded', 'false');
        inspect.onclick = () => inspectCase(row, inspect);
        tr.onclick = event => { if (!inspect.contains(event.target)) inspectCase(row, inspect); };
        cell.append(inspect); tr.append(cell);
        for (const side of [row.baseline, row.candidate]) {
          const status = node('td');
          status.append(badge(side));
          if (side?.error_code) status.append(node('small', side.error_code));
          tr.append(status);
        }
        const changes = Object.keys(row.changes).filter(key => row.changes[key]).map(key => dimensions.get(key) || key);
        tr.append(node('td', changes.join(' · ') || '변경 없음'));
        body.append(tr);
      });
      visible.textContent = choices.get(filter) + ' · ' + rows.length + ' / 전체 ' + total + '건';
      pager.hidden = pages === 1;
      position.textContent = `${page + 1} / ${pages} 페이지 · ${rows.length ? start + 1 : 0}–${start + shown.length}`;
      previous.disabled = page === 0; next.disabled = page >= pages - 1;
      empty.hidden = rows.length !== 0;
      wrap.hidden = !rows.length;
      emptyText.textContent = filter === 'verdict' && !verdictCount
        ? '두 평가에서 판정이 달라진 사례가 없습니다.'
        : '조건에 맞는 사례가 없습니다. 필터를 바꾸거나 검색어를 지우세요.';
    }
    search.oninput = () => { page = 0; renderRows(); };
    filters.append(chips, visible, search); renderRows();
    table.append(body); wrap.append(table);
    const details = node('details'), referenceTitle = node('summary', '실행·입출력·출처 해시 참조');
    referenceTitle.append(node('code', codes)); details.append(referenceTitle); let rawLoaded = false;
    details.ontoggle = () => { if (details.open && !rawLoaded) { details.append(node('pre', JSON.stringify(result, null, 2))); rawLoaded = true; } };
    const list = node('div', undefined, 'comparison-list');
    list.append(empty, wrap, pager);
    const browser = node('div', undefined, 'comparison-browser');
    browser.append(list, inspector);
    output.append(filters, browser,
      node('p', '비교 조건은 전체 실행 기준입니다. 한 사례에 여러 항목이 바뀔 수 있습니다. 평가 간 차이만으로 모델 품질이나 승인 여부를 판단할 수 없습니다.', 'comparison-note'),
      details);
  }

  function matchesOpenRun(opened, run, latest) {
    if (!run || !latest) return !run && !latest;
    if (latest.id !== run.id || latest.recorded_revision > opened.revision) return false;
    const fields = ['recorded_revision', 'completion', 'gate_summary', 'run_input_sha256',
      'run_config_sha256', 'adapter_version_id', ...snapshotKeys];
    return fields.every(key => (run.schema !== 'evaluation_run_v2' && (run[key] == null || latest[key] == null)) ||
      latest[key] === run[key]);
  }

  function runHistory(target, opened, run, block) {
    const id = opened.change_id;
    const e = epoch, s = selection, section = node('section', undefined, 'mt-4');
    section.setAttribute('aria-labelledby', 'run-history-title');
    const title = node('h3', '저장된 평가 비교', 'h3'); title.id = 'run-history-title';
    const history = node('div'); history.id = 'run-history'; history.setAttribute('aria-live', 'polite');
    const header = node('div', undefined, 'history-header');
    header.append(title);
    const update = node('div'); update.id = 'history-update'; update.hidden = true;
    update.setAttribute('role', 'alert');
    section.append(header, update);
    history.append(node('p', '최근 100개 실행을 조회한 뒤 기준·대상 실행을 선택하세요. 이 비교는 최신 평가나 제출 조건을 바꾸지 않습니다.'));
    let historyVersion = 0;
    function historyFailure(error, panel, text) {
      if (mustWithhold(error)) {
        withholdDetail(error.message);
        // Keep only the empty live region to announce which read failed.
        history.removeAttribute('aria-busy');
        history.textContent = text;
        $('detail').append(history);
        return;
      }
      panel.textContent = text;
      message(error);
    }
    async function reopen() {
      if (e !== epoch || s !== selection || current !== opened) return;
      const origin = document.activeElement;
      if (await reloadSelection(opened, caseValues()) && [origin, document.body].includes(document.activeElement)) {
        $('change-heading').focus();
      }
    }
    function markStale(latest) {
      if (!update.hidden) return reopen;
      update.hidden = false;
      block('stale');
      const newer = Number.isSafeInteger(latest?.recorded_revision) && latest.recorded_revision > opened.revision;
      update.append(node('strong', newer ? '개정 ' + latest.recorded_revision + '에 새 평가가 있습니다.' : '열어 둔 요청과 저장된 기록이 다릅니다.'),
        node('p', '저장 이력은 계속 비교할 수 있습니다. 다시 열면 같은 모음의 수동 입력은 유지됩니다. CSV는 다시 선택하세요.'));
      button('refresh-current', '최신 상태 다시 열기', reopen, update, false);
      return reopen;
    }
    const load = button('load-run-history', '평가 이력 조회', async () => {
      const version = ++historyVersion;
      const valid = () => version === historyVersion && e === epoch && s === selection && current?.change_id === id;
      if (!valid()) return;
      if (update.hidden) block('checking');
      load.disabled = true; history.textContent = '평가 이력 불러오는 중…'; history.setAttribute('aria-busy', 'true');
      try {
        const data = await client.get('/api/v1/changes/' + id + '/evaluation-runs');
        if (!valid()) return;
        const latest = data?.runs?.[0];
        if (!Array.isArray(data?.runs) || !matchesOpenRun(opened, run, latest)) markStale(latest);
        history.replaceChildren(node('p', `전체 ${data.total_runs}개 · 최근 ${data.limit}개까지 표시${data.truncated ? ' · 이전 실행은 목록에서 생략되었습니다.' : ''}`));
        if (data.runs.length) {
          const group = node('div', undefined, 'coverage-picker');
          const label = node('label', '조항 검증', 'form-label'), picker = node('select', undefined, 'form-select');
          picker.id = 'coverage-run'; label.htmlFor = picker.id;
          for (const run of data.runs) {
            const option = node('option', 'revision ' + run.recorded_revision); option.value = run.id; picker.append(option);
          }
          const report = node('div'); report.setAttribute('aria-live', 'polite');
          let sequence = 0;
          picker.onchange = () => { ++sequence; report.replaceChildren(); };
          group.append(label, picker); picker.value = data.runs[0].id;
          button('read-coverage', '조항별 검증', async () => {
            const generation = ++sequence;
            const selected = data.runs.find(run => run.id === picker.value);
            const mismatch = () => { report.textContent = '선택한 실행과 조항 기록이 일치하지 않습니다. 평가 이력을 다시 조회하세요.'; };
            if (!selected) return mismatch();
            const active = () => valid() && generation === sequence && picker.value === selected.id;
            report.textContent = '조회 중…';
            try {
              const result = await client.get(`/api/v1/changes/${id}/evaluation-runs/${encodeURIComponent(selected.id)}/coverage`);
              if (!active()) return;
              if (result?.version !== 1 || result.run_id !== selected.id || !changeIdPattern.test(selected.id)) return mismatch();
              if (result.availability === 'UNAVAILABLE') {
                if (result.reason !== 'NO_SAVED_COVERAGE') return mismatch();
                report.textContent = '저장된 조항별 기록이 없습니다.';
                return;
              }
              if (result.availability !== 'AVAILABLE' || !Number.isSafeInteger(selected.recorded_revision) ||
                  result.recorded_revision !== selected.recorded_revision || !contextPattern.test(selected.run_input_sha256) ||
                  result.run_input_sha256 !== selected.run_input_sha256 ||
                  snapshotKeys.some(key => !changeIdPattern.test(selected[key]) || result[key] !== selected[key]) ||
                  !Array.isArray(result.cases) || result.case_count !== result.cases.length || !Array.isArray(result.clauses)) return mismatch();
              report.textContent = result.clause_count === null ? '대상 조항 확인 불가' : '대상 조항 ' + result.clause_count + '개';
              const caption = node('label', '표시할 조항'), filter = node('select'), list = node('div');
              filter.id = 'coverage-filter'; caption.htmlFor = filter.id;
              for (const [value, text] of [['all','전체 조항'],['executed','실행 조항'],['missing','미검증 경계']]) {
                const option = node('option', text); option.value = value; filter.append(option);
              }
              report.append(node('p', '전체 사례 ' + result.case_count + ' · 실행 ' + result.executed_case_count + ' · 판단 불가 ' + result.inconclusive_case_count));
              const cases = new Map(result.cases.map(c => [c.case_id, c]));
              const caseDetail = c => {
                const box = node('details');
                box.append(node('summary', c.case_id + ' · ' + c.verdict),
                  node('p', [c.basis_date, c.recorded_as_of, c.selected_rule_id, ...c.reason_codes, ...c.tie_rule_ids].filter(Boolean).join(' · ')));
                if (c.tie_rule_ids.length) box.append(node('p', '동순위 충돌 후보 · ' + c.tie_rule_ids.join(', ')));
                if (c.reason_codes.includes('NO_APPLICABLE_APPROVED_RULE')) box.append(node('p', '적용 공백 후보'));
                for (const candidate of c.candidates) box.append(node('p', [candidate.rule_id, candidate.clause_id, candidate.policy_version,
                  candidate.eligible ? '적격' : '제외', ...candidate.reason_codes].join(' · ')));
                return box;
              };
              function renderCoverage() {
                list.replaceChildren();
                for (const row of result.clauses) {
                  const missing = row.boundaries.filter(b => !b.case_ids.length);
                  if ((filter.value === 'missing' && !missing.length) || (filter.value === 'executed' && !row.case_ids.length)) continue;
                  const box = node('details'); box.append(node('summary', [row.clause_id, row.rule_id, row.policy_version].join(' · ')),
                    node('p', 'PASS ' + row.passed + ' · FAIL ' + row.failed + ' · 후보 미선택 ' + row.unselected_candidate_count));
                  for (const b of missing) box.append(node('p', '경계 미검증 · ' + b.boundary + ' · ' + b.date));
                  for (const caseId of row.case_ids) box.append(caseDetail(cases.get(caseId)));
                  list.append(box);
                }
              }
              filter.onchange = renderCoverage; renderCoverage();
              report.append(caption, filter, list, node('h4', '사례별 해석'));
              for (const c of result.cases) report.append(caseDetail(c));
            } catch (error) {
              if (active()) historyFailure(error, report, '조항별 기록을 불러오지 못했습니다.');
            }
          }, group, false);
          history.append(group, report);
        }
        if (data.runs.length < 2) { history.append(node('p', '비교하려면 저장된 평가가 2개 이상 필요합니다. 전체 사례를 다시 평가한 뒤 조회하세요.')); return; }
        let request = 0;
        const controls = node('div', undefined, 'run-compare-controls');
        function selector(key, label, index) {
          const group = node('div'), caption = node('label', label, 'form-label'), select = node('select');
          caption.htmlFor = key; select.id = key; select.className = 'form-select';
          data.runs.forEach(run => { const option = node('option', `revision ${run.recorded_revision} · ${run.completion}/${run.gate_summary} · ${run.id}`); option.value = run.id; select.append(option); });
          select.value = data.runs[index].id; group.append(caption, select); controls.append(group); return select;
        }
        const baseline = selector('baseline-run', '기준 실행', 1), candidate = selector('candidate-run', '대상 실행', 0);
        const output = node('div'); output.id = 'run-comparison'; output.setAttribute('aria-live', 'polite');
        const compare = button('compare-runs', '선택한 실행 비교', async () => {
          const sequence = ++request;
          output.textContent = '평가 비교 조회 중…'; output.setAttribute('aria-busy', 'true'); compare.disabled = true;
          try {
            const result = await client.get('/api/v1/changes/' + id + '/evaluation-runs/compare?baseline_run_id=' + encodeURIComponent(baseline.value) + '&candidate_run_id=' + encodeURIComponent(candidate.value));
            if (!valid() || sequence !== request) return;
            const selected = picker => data.runs.find(run => run.id === picker.value);
            if (!sameRun(result.baseline, selected(baseline)) || !sameRun(result.candidate, selected(candidate))) {
              output.textContent = '선택한 실행과 비교 기록이 일치하지 않습니다. 평가 이력을 다시 조회하세요.';
              return;
            }
            renderComparison(output, result, id, () => valid() && sequence === request, historyFailure, latest => {
              if (latest.revision > opened.revision) markStale();
            });
          } catch (error) { if (valid() && sequence === request) historyFailure(error, output, '평가 비교 조회 실패. 선택을 확인하고 다시 조회하세요.'); }
          finally { if (valid() && sequence === request) { compare.disabled = false; output.setAttribute('aria-busy', 'false'); } }
        }, controls, false);
        baseline.onchange = candidate.onchange = () => { ++request; output.textContent = '선택이 바뀌었습니다. 다시 비교하세요.'; output.setAttribute('aria-busy', 'false'); compare.disabled = false; };
        history.append(controls, output);
      } catch (error) { if (valid()) historyFailure(error, history, '평가 이력 조회 실패. 다시 조회하세요.'); }
      finally {
        if (valid()) {
          if (update.hidden) block('');
          load.disabled = false; history.setAttribute('aria-busy', 'false');
        }
      }
    }, header, false);
    section.append(history); target.append(section);
    return markStale;
  }
  function appendPackSummary(overview) {
    const packs = new Map();
    for (const row of rows) {
      if (!row.pack_version_id || row.status === 'INTEGRITY_INVALID') continue;
      const counts = packs.get(row.pack_version_id) || new Map();
      counts.set(row.status, (counts.get(row.status) || 0) + 1);
      packs.set(row.pack_version_id, counts);
    }
    if (!packs.size) return;
    const table = node('table'), header = node('thead'), headings = node('tr'), body = node('tbody');
    table.id = 'pack-summary';
    for (const label of ['규칙 팩', '작성·평가', '검토 대기', '반려', '데모 승인']) {
      const cell = node('th', label);
      cell.scope = 'col';
      headings.append(cell);
    }
    for (const [pack, counts] of [...packs].sort(([a], [b]) => a.localeCompare(b))) {
      const row = node('tr'), name = node('th', pack);
      name.scope = 'row';
      row.append(name);
      const pending = (counts.get('PENDING_DOMAIN_REVIEW') || 0) + (counts.get('PENDING_RELEASE') || 0);
      for (const count of [counts.get('DRAFT'), pending, counts.get('REJECTED'), counts.get('APPROVED_FOR_DEMO')]) {
        row.append(node('td', count || 0, count ? 'has-requests' : ''));
      }
      body.append(row);
    }
    header.append(headings);
    table.append(node('caption', '규칙 팩별 요청 수'), header, body);
    overview.append(table);
  }
  function showQueueOverview() {
    const target = $('detail');
    const overview = node('section');
    overview.id = 'queue-overview';
    target.replaceChildren(overview);
    if (!rows.length) {
      const guidance = role('ANALYST')
        ? '새 변경 요청에서 합성 규칙 팩을 선택하세요. 평가를 마치면 사례별 적용 조항과 업무 기준일을 확인할 수 있습니다.'
        : '아직 검토할 변경 요청이 없습니다. 요청이 등록되면 새로고침하세요.';
      overview.append(node('h3', '첫 검토 시작하기', 'detail-heading'), node('p', guidance));
      return;
    }
    const counts = new Map();
    for (const row of rows) counts.set(row.status, (counts.get(row.status) || 0) + 1);
    const heading = node('h3', '단계별 변경 요청', 'detail-heading');
    heading.append(node('span', '전체 ' + rows.length + '건'));
    overview.append(heading, node('p', '단계를 선택하면 작업함에 해당 요청만 표시됩니다.'));
    for (const [status, label] of queueStatuses) {
      const count = counts.get(status);
      if (!count) continue;
      const entry = button('jump-' + status, undefined, () => {
        $('search').value = '';
        $('status-filter').value = status;
        renderQueue();
        $('queue-title').focus();
      }, overview, false);
      entry.className = 'stage-entry';
      entry.dataset.status = status;
      const bar = node('progress');
      bar.max = rows.length;
      bar.value = count;
      bar.setAttribute('aria-hidden', 'true');
      entry.append(node('span', label), bar, node('strong', count + '건'));
    }
    appendPackSummary(overview);
  }
  function renderQueue() {
    if (!queueReady) return;
    const q = $('search').value.toLowerCase(), state = $('status-filter').value;
    const filtered = rows.filter(r => (!state || r.status === state) && (r.title + r.change_id).toLowerCase().includes(q));
    $('queue-summary').textContent = q || state ? `검색 결과 ${filtered.length}건 / 전체 ${rows.length}건` : `전체 ${rows.length}건`;
    $('queue').replaceChildren(); if (!filtered.length) { $('queue').append(node('p', '표시할 변경 요청이 없습니다.', 'p-3')); syncSelectedRow(); return; }
    const table = node('table', undefined, 'table table-vcenter'), head = node('thead'), hr = node('tr'); hr.append(node('th', '변경 요청')); head.append(hr); table.append(head); const body = node('tbody');
    filtered.forEach(row => {
      const tr = node('tr'), td = node('td'), b = node('button', row.title, 'btn btn-link p-0 text-start');
      b.type = 'button'; b.dataset.changeId = row.change_id;
      b.onclick = async () => {
        if (await select(row.change_id) && document.activeElement === b) $('detail-title').focus();
      };
      const meta = node('div', undefined, 'queue-meta'); meta.append(node('span', row.pack_version_id), node('span', 'Revision ' + row.revision));
      const status = node('div', queueStatuses.get(row.status) ?? row.status, 'queue-status'); status.dataset.status = row.status;
      td.append(b, status, meta); tr.append(td); body.append(tr);
    }); table.append(body); $('queue').append(table); syncSelectedRow();
  }
  async function refresh() {
    const e = epoch, request = ++queueRequest;
    const valid = () => e === epoch && request === queueRequest;
    rows = []; queueReady = false;
    $('queue-summary').textContent = '';
    $('queue').setAttribute('aria-busy', 'true'); $('queue').textContent = '불러오는 중…';
    try {
      const data = await client.get('/api/v1/changes');
      if (!valid()) return false;
      rows = data; queueReady = true; renderQueue();
      if (!current && !client.busy) showQueueOverview();
      return true;
    } catch (error) {
      if (valid()) {
        $('queue').textContent = '목록을 불러오지 못했습니다. 새로고침하세요.';
        clearDetail('목록 조회 실패'); message(error);
      }
      return false;
    } finally {
      if (valid()) $('queue').setAttribute('aria-busy', 'false');
    }
  }
  // A selection made during a write can read the old PASS before the commit,
  // even when the GET response arrives last. Retain only the stale revision
  // boundary for that selection, never the write payload or a new permission.
  function invalidateThrough(id, revision) {
    if (!activeDetail || activeDetail.id !== id || !Number.isSafeInteger(revision)) return;
    activeDetail.staleThrough = Math.max(activeDetail.staleThrough, revision);
    if (current && current.revision <= activeDetail.staleThrough) activeDetail.markStale();
  }
  async function select(id) {
    const e = epoch, s = ++selection; clearDetail('불러오는 중…'); $('detail').setAttribute('aria-busy', 'true'); message();
    const view = { id, staleThrough: 0 };
    activeDetail = view;
    try {
      const data = await client.get('/api/v1/changes/' + id);
      if (e !== epoch || s !== selection) return;
      if (data.historical_integrity === 'LEGACY_UNVERIFIED') {
        return clearDetail('이전 실행 형식의 기록입니다. 기록을 보존하고 새 프로필에서 평가하세요.');
      }
      if (data.historical_integrity !== 'VALID') return clearDetail('기록 무결성이 유효하지 않습니다.');
      const snapshot = data.snapshot || data, run = data.latest_run || data.run;
      if (snapshot.change_id !== id ||
          ('active_run_id' in snapshot && snapshot.active_run_id !== (run?.id ?? null)) ||
          (run?.schema === 'evaluation_run_v2' && (run.change_id !== id || run.tenant_id !== snapshot.tenant_id ||
            !Number.isSafeInteger(run.recorded_revision) || run.recorded_revision < 2 || run.recorded_revision > snapshot.revision ||
            snapshotKeys.some(key => !run[key] || run[key] !== snapshot[key])))) {
        return clearDetail('선택한 요청과 저장된 평가가 일치하지 않습니다. 목록을 새로고침하세요.');
      }
      view.markStale = render(snapshot, run);
      if (snapshot.revision <= view.staleThrough) view.markStale();
      return true;
    } catch (error) {
      if (e === epoch && s === selection) { clearDetail('변경을 불러오지 못했습니다.'); message(error); }
    } finally {
      if (e === epoch && s === selection) $('detail').setAttribute('aria-busy', 'false');
    }
  }
  function caseValues() {
    return new Map([...document.querySelectorAll('[data-case-input]')].map(input => [input.dataset.caseInput, input.value]));
  }
  async function reloadSelection(previous, inputs) {
    // Reauthorize before transferring typed corrections. Never copy an old snapshot or a CSV file.
    const e = epoch, refresh = select(previous.change_id), s = selection;
    if (!await refresh || e !== epoch || s !== selection || current?.change_id !== previous.change_id) return false;
    const summary = { title: current.title, status: current.status, revision: current.revision, pack_version_id: current.pack_version_id };
    rows = rows.map(row => row.change_id === current.change_id ? { ...row, ...summary } : row);
    renderQueue();
    if (snapshotKeys.every(key => current[key] === previous[key]) && current.pack_version_id === previous.pack_version_id) {
      for (const input of document.querySelectorAll('[data-case-input]')) {
        if (inputs.has(input.dataset.caseInput)) input.value = inputs.get(input.dataset.caseInput);
      }
      $('case-form')?.oninput?.();
    }
    return true;
  }
  async function mutate(path, body, revision, retry = false) {
    const e = epoch, s = ++selection, previous = current;
    const command = changeCommand.exec(retry ? displayedIntent?.path : path);
    const expected = retry ? displayedIntent?.revision : revision;
    const origin = document.activeElement;
    const dialogOpener = $('create-dialog').open || $('decision-dialog').open ? opener : null;
    const inputs = caseValues();
    if (!retry && path.endsWith('/evaluation-runs')) {
      const csv = $('case-csv')?.files?.length;
      $(csv ? 'evaluate-case-csv' : 'evaluate').textContent = csv ? 'CSV 평가 기록 중…' : '평가 기록 중…';
      message(csv
        ? '점검한 CSV의 답변으로 평가를 기록하고 있습니다.'
        : '입력란의 답변 일수로 평가를 기록하고 있습니다.');
    } else message();
    const promise = retry ? client.retry(displayedIntent) : client.mutate(path, body, revision);
    lock();
    try {
      const result = await promise;
      if (e !== epoch) return;
      // A successful save replaces the dialog's original target. Escape still restores it.
      if (dialogOpener === opener) opener = null;
      closeDialogs();
      if (s !== selection) {
        invalidateThrough(result.data.change_id, result.result_revision - 1);
        return;
      }
      if (await refresh() && e === epoch && s === selection && await select(result.data.change_id)) {
        message(result.replayed ? '원래 요청의 결과를 복구하고 현재 상태를 확인했습니다.' : '기록했습니다.');
        // Keep deliberate navigation intact if the user moved during the request.
        if ([document.body, origin, dialogOpener].includes(document.activeElement)) $('change-heading').focus();
      }
    }
    catch (error) { if (e === epoch) {
      closeDialogs();
      if (s !== selection) {
        if (command && error.status === 409 && error.code === 'STALE_REVISION') invalidateThrough(command[1], expected);
        message(error); return;
      }
      const actionable = error.status === 409 && ['RELEASE_GATE_BLOCKED', 'EVALUATION_INCOMPLETE', 'SOURCE_NOT_ELIGIBLE', 'STALE_REVISION'].includes(error.code);
      if (actionable && !client.pending() && previous && current?.change_id === previous.change_id && s === selection) {
        if (await reloadSelection(previous, inputs)) message(error);
      } else {
        clearDetail(client.pending() ? '처리 결과가 미확정입니다. 원래 요청 복구를 이용하세요.' : '요청을 처리하지 못했습니다. 최신 변경을 다시 선택하세요.'); message(error);
      }
    } } finally { if (e === epoch) lock(); }
  }
  function closeDialogs() {
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  }
  function showDialog(id) { message(); if (id === 'decision-dialog') clearDecisionError(); opener = document.activeElement; $(id).showModal(); }
  function resetCreate() {
    if ($('create-dialog').open) $('create-dialog').close();
    parent = null;
    $('parent-description').replaceChildren();
    $('parent-description').hidden = true;
    $('create-error').textContent = '';
    $('create-error').hidden = true;
    $('title').value = '';
    $('preset').replaceChildren();
    $('preset').disabled = false;
    $('save-change').dataset.unavailable = 'false';
  }
  function describeParent(source, note) {
    const summary = $('parent-description');
    summary.hidden = false;
    summary.replaceChildren(node('strong', source.title), node('small', '원본 요청 · ' + source.change_id, 'correction-reference'));
    if (note?.reason) {
      const stage = note.stage === 'DOMAIN' ? '현업 반려' : '최종 반려';
      summary.append(node('p', stage + ' · ' + note.reason, 'correction-note'));
    }
  }
  function createError(text) {
    $('create-error').hidden = false;
    $('create-error').textContent = text;
    $('create-error').focus();
  }
  function openCreate(source, note) {
    if (!role('ANALYST') || $('create-dialog').open) return;
    const preset = source ? matchingPreset(source).preset : workspace.presets[0];
    if (source && (source !== current || source.status !== 'REJECTED' || !preset || $('correct-change')?.disabled)) return;
    resetCreate();
    parent = source || null;
    workspace.presets.forEach((entry, index) => {
      const option = node('option', entry.label);
      option.value = String(index);
      $('preset').append(option);
    });
    $('preset').value = preset ? String(workspace.presets.indexOf(preset)) : '';
    $('preset').disabled = !!source || !preset;
    $('save-change').dataset.unavailable = String(!preset);
    // A long correction must open at the source context, above the first editable field.
    $('create-title').autofocus = !!source;
    $('create-title').textContent = source ? '수정 요청 만들기' : '새 변경 요청';
    if (source) {
      describeParent(source, note);
      const title = source.title + ' · 수정';
      $('title').value = title.length <= $('title').maxLength ? title : source.title;
    } else {
      $('title').value = preset?.create_body.title || '';
    }
    lock();
    showDialog('create-dialog');
    if (!preset) createError('등록된 규칙 팩이 없어 초안을 저장할 수 없습니다. 작업공간의 팩 설정을 확인하세요.');
  }
  $('login-form').onsubmit = async event => {
    event.preventDefault(); const token = $('token').value; $('token').value = ''; const e = ++epoch; ++selection; message(); const submit = event.submitter; submit.disabled = true;
    try {
      const data = await client.get('/api/v1/workspace', token);
      if (e !== epoch) return;
      workspace = data;
      client.connect(token, data.actor, data.request_context);
      rows = []; clearDetail();
      $('actor').textContent = `${data.actor.tenant_id} / ${data.actor.actor_id} · ${data.actor.roles.join(', ')}`;
      $('workspace').hidden = false; $('login').hidden = true; $('skip').href = '#main';
      lock();
      if (await refresh() && e === epoch && $('message').dataset.kind !== 'error') $('main').focus();
    } catch (error) {
      if (e === epoch) message(error);
    } finally { submit.disabled = false; }
  };
  $('switch-role').onclick = () => {
    ++epoch; ++selection;
    client.connect(null, null); workspace = null; rows = []; queueReady = false; parent = null;
    clearDetail();
    $('search').value = ''; $('status-filter').value = ''; $('queue-summary').textContent = '';
    $('queue').replaceChildren(); $('title').value = ''; $('parent-description').textContent = '';
    $('actor').textContent = ''; pendingNotice(null); $('preset').replaceChildren();
    closeDialogs();
    $('workspace').hidden = true; $('login').hidden = false; $('skip').href = '#login'; message(); $('token').focus();
  };
  $('refresh').onclick = () => { message(); ++selection; clearDetail(); refresh(); };
  $('return-queue').onclick = () => {
    const selected = document.querySelector('#queue [aria-current="true"]');
    (selected || $('queue-title')).focus();
  };
  $('show-current').onclick = () => {
    const row = rows.find(item => item.change_id === current?.change_id);
    if (!row) return;
    const search = $('search'), state = $('status-filter');
    if (state.value !== row.status) state.value = '';
    if (!(row.title + row.change_id).toLowerCase().includes(search.value.toLowerCase())) search.value = '';
    renderQueue();
    const selected = [...document.querySelectorAll('[data-change-id]')].find(b => b.dataset.changeId === row.change_id);
    selected?.focus();
  };
  $('new-change').onclick = () => openCreate(); $('search').oninput = renderQueue; $('status-filter').onchange = renderQueue;
  $('preset').onchange = () => {
    if (!parent) $('title').value = workspace.presets[$('preset').value]?.create_body.title || '';
  };
  $('create-form').onsubmit = event => {
    event.preventDefault();
    if (!$('create-dialog').open || !role('ANALYST') || $('save-change').disabled) return;
    const preset = workspace.presets[$('preset').value];
    if (!preset?.create_body || (parent && (parent !== current || parent.status !== 'REJECTED' || preset !== matchingPreset(parent).preset))) {
      createError('요청과 규칙 팩이 일치하지 않습니다. 취소한 뒤 요청을 다시 여세요.');
      return;
    }
    const body = { ...preset.create_body, title: $('title').value };
    if (parent) {
      body.parent_change_id = parent.change_id;
      body.parent_relation = 'CORRECTS_REJECTED';
    } else {
      delete body.parent_change_id;
      delete body.parent_relation;
    }
    mutate('/api/v1/changes', body, null);
  };
  $('decision-form').onsubmit = event => {
    event.preventDefault();
    if (!decision?.ready || decision.control.disabled || $('decision-save').disabled || !$('decision-dialog').open) return;
    if (!validReason()) {
      $('decision-error-summary').hidden = false; $('reason-error').hidden = false;
      $('reason').setAttribute('aria-invalid', 'true'); $('reason').setAttribute('aria-describedby', 'reason-error');
      $('decision-error-summary').focus(); return;
    }
    clearDecisionError(); mutate(decision.path, { decision: decision.value, reason: $('reason').value }, decision.revision);
  };
  $('reason-error-link').onclick = event => { event.preventDefault(); $('reason').focus(); };
  $('reason').oninput = () => {
    $('reason-length').textContent = [...$('reason').value].length + ' / 500';
    if (validReason()) clearDecisionError();
  };
  $('retry-request').onclick = () => {
    if (displayedIntent && !$('retry-request').disabled) return mutate(null, null, null, true);
  };
  window.addEventListener('storage', event => {
    if (workspace && (event.key === null || event.key === client.scope)) lock();
  });
  async function loadEvidence(opened, markStale) {
    if (current !== opened) return;
    const id = current.change_id, e = epoch, s = selection, request = ++evidenceRequest;
    const target = $('evidence');
    target.textContent = '확인 중…';
    try {
      const data = await client.get('/api/v1/changes/' + id + '/evidence');
      if (e !== epoch || s !== selection || request !== evidenceRequest) return;
      if (['INVALID', 'LEGACY_UNVERIFIED'].includes(data.historical_integrity)) {
        withholdDetail('기록의 무결성을 확인할 수 없습니다. 최신 증거의 진단을 확인하세요.');
      }
      const list = node('dl', undefined, 'evidence-result');
      for (const [label, key] of [['역사적 무결성', 'historical_integrity'], ['현재 출처 적격성', 'current_approval_eligibility'], ['외부 앵커', 'external_anchor'], ['승인 개정', 'approved_revision'], ['Envelope SHA-256', 'envelope_sha256']]) {
        const raw = data[key];
        const value = node('dd', evidenceLabels.get(raw) ?? raw ?? '—');
        value.dataset.result = String(raw ?? '');
        list.append(node('dt', label), value);
      }
      const details = node('details');
      details.append(node('summary', '증거 원본 JSON'), node('pre', JSON.stringify(data, null, 2)));
      // Evidence carries the full ordered revision chain, including non-evaluation changes.
      const revisions = data.immutable_refs?.change_revision_refs;
      const latest = Array.isArray(revisions) && revisions.at(-1);
      if (data.historical_integrity === 'VALID' && latest?.change_id === id &&
          Number.isSafeInteger(latest.revision) && latest.revision > opened.revision) {
        target.replaceChildren(revisionNotice(opened, latest.revision, 'evidence', markStale()), list, details);
      } else target.replaceChildren(list, details);
    } catch (error) {
      if (e === epoch && s === selection && request === evidenceRequest) readFailure(error, target);
    }
  }
  document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('close', () => {
      if (dialog.id === 'create-dialog' && !dialog.open) resetCreate();
      if (dialog.id === 'decision-dialog' && !dialog.open) cancelDecision();
      if ($('message').dataset.kind === 'error') $('message').focus();
      else if (opener?.isConnected) opener.focus();
    });
  }
}());
