using System.Globalization;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Input;

namespace CaseProof.Desktop;

public partial class MainWindow : Window
{
    private sealed record ChangeRow(string Id, string Title, string Status, string StatusCode, string Revision, string Pack);
    private sealed record ReviewField(string Item, string Value);
    private sealed record CaseRow(string Id, string OutcomeCode, string Outcome, string Source, string BasisDate,
        JsonElement Data, JsonElement Coverage, CaseFinding Finding);
    private sealed record HistoryRow(string Revision, string Action, string Actor, string Time, string Reason);
    private readonly CancellationTokenSource closing = new();
    private WorkspaceClient? client;
    private RequestIntent? displayedRecovery;
    private List<ChangeRow> queue = [];
    private JsonElement selected;
    private JsonElement review;
    private JsonElement execution;
    private RunComparison? storedComparison;
    private List<CaseRow> caseRows = [];
    private int generation;
    private bool updatingQueue;
    private bool updatingCases;
    private bool showingCaseEvidence;
    private enum DraftNotice { None, UnrecordedCsv, RefreshRequired }
    private DraftNotice draftNotice;
    private EvaluationInputs? registeredInputs;
    private bool MaySubmit => draftNotice == DraftNotice.None && !comparing && Allow("submit");
    private bool busy;
    private bool reading;
    private bool queueOpen = true;
    private bool proofOpen = true;
    private double queueWidth = 236;
    private double proofWidth = 304;
    private string ChangeId => selected.Text("change_id");
    private int Revision => selected.Number("revision");
    private string Phase => selected.Text("status");
    private string RunId => execution.Text("id", review.Field("evaluation").Text("run_id"));
    private string ChangePath => $"/api/v1/changes/{ChangeId}";
    private bool HasSelection => ChangeId.Length != 0;

    public MainWindow()
    {
        InitializeComponent();
        var workArea = SystemParameters.WorkArea;
        Width = Math.Min(Width, Math.Max(MinWidth, workArea.Width));
        Height = Math.Min(Height, Math.Max(MinHeight, workArea.Height));
        SourceInitialized += (_, _) => NativeWindowAppearance.Apply(this);
        foreach (var control in new FrameworkElement[] { EndpointInput, TokenInput, LoginButton, QueueList, ToggleQueueButton,
            ToggleProofButton, RefreshButton, NewChangeButton, SwitchRoleButton, RecoveryButton, SubmitButton, EvaluateButton,
            ApproveButton, RejectButton, EvidenceButton, ProofContent, ActorText, StatusText, ChangeTitle, EvaluationGrid,
            HistoryGrid, SearchInput, FilterInput, CompareRunsButton, PreviewCsvButton })
            AutomationProperties.SetAutomationId(control, control.Name);
        Loaded += (_, _) => { ApplyPaneLayout(); TokenInput.Focus(); };
        SizeChanged += (_, _) => ApplyPaneLayout();
        Closed += (_, _) => { closing.Cancel(); client?.Dispose(); };
        LoginButton.Click += async (_, _) => await ConnectAsync();
        TokenInput.KeyDown += async (_, key) =>
        {
            if (key.Key == Key.Enter && LoginButton.IsEnabled) { key.Handled = true; await ConnectAsync(); }
        };
        PreviewKeyDown += HandleShortcut;
        SwitchRoleButton.Click += (_, _) => SignOut("다른 역할의 토큰으로 연결하세요.");
        QueueList.SelectionChanged += async (_, _) =>
        {
            if (!updatingQueue && QueueList.SelectedItem is ChangeRow row && !busy)
                await LoadChangeAsync(row.Id);
        };
        SearchInput.TextChanged += (_, _) => FilterQueue();
        FilterInput.SelectionChanged += (_, _) => FilterQueue();
        ToggleQueueButton.Click += (_, _) => ToggleQueue();
        ToggleProofButton.Click += (_, _) => ToggleProof();
        RefreshButton.Click += async (_, _) => await RefreshAsync();
        NewChangeButton.Click += async (_, _) => await CreateChangeAsync();
        CorrectButton.Click += async (_, _) => await CreateChangeAsync(true);
        OpenOriginalButton.Click += async (_, _) => await OpenLinkedRequestAsync(OriginalId);
        OpenCorrectionButton.Click += async (_, _) => await OpenLinkedRequestAsync(visitedCorrections.GetValueOrDefault(ChangeId, ""));
        RevealQueueSelectionButton.Click += (_, _) => RevealQueueSelection();
        EvaluateButton.Click += async (_, _) => await EvaluateAsync();
        PreviewCsvButton.Click += async (_, _) => await PreviewCsvAsync();
        ExportCsvButton.Click += (_, _) => ExportCsv();
        SubmitButton.Click += async (_, _) =>
        {
            if (MaySubmit) await MutateAsync(ChangePath + "/submit", JsonSerializer.SerializeToElement(new { }), Revision);
        };
        ApproveButton.Click += async (_, _) => await DecideAsync(true);
        RejectButton.Click += async (_, _) => await DecideAsync(false);
        EvidenceButton.Click += async (_, _) => await ShowEvidenceAsync();
        CompareRunsButton.Click += async (_, _) => await CompareRunsAsync();
        OpenRunComparisonButton.Click += async (_, _) => await CompareRunsAsync();
        RunDiffFilter.SelectionChanged += (_, _) => FilterComparison();
        RunDiffGrid.SelectionChanged += (_, _) =>
        {
            if (filteringComparison || storedComparison is not { } comparison || !ComparisonTab.IsSelected) return;
            RenderComparisonProof(comparison);
            OpenProof();
        };
        CopyReferenceButton.Click += (_, _) =>
        {
            if (!HasSelection) return;
            var audit = ProofAuditExpander.IsExpanded && ProofAuditContent.Text.Length > 0;
            var comparison = ComparisonTab.IsSelected ? storedComparison : null;
            try
            {
                Clipboard.SetText(audit ? ProofAuditContent.Text
                    : comparison?.References ?? $"{ChangeId} / 개정 {Revision} / 평가 {RunId}");
                StatusText.Text = audit ? "펼친 감사 참조를 복사했습니다."
                    : comparison is not null ? "비교한 두 평가 실행 참조를 복사했습니다." : "선택한 요청 참조를 복사했습니다.";
            }
            catch (System.Runtime.InteropServices.ExternalException error) { ShowError(error); }
        };
        RecoveryButton.Click += async (_, _) => await MutateAsync(null, default, null);
        CaseFilterInput.SelectionChanged += (_, _) => FilterCases();
        NextCaseButton.Click += (_, _) =>
        {
            if (NextAttentionCase() is not { } next) return;
            EvaluationGrid.SelectedItem = next;
            EvaluationGrid.ScrollIntoView(next);
            EvaluationGrid.CurrentCell = new DataGridCellInfo(next, EvaluationGrid.Columns[1]);
            EvaluationGrid.Focus();
        };
        EvaluationGrid.SelectionChanged += (_, _) =>
        {
            if (updatingCases || !HasSelection) return;
            RenderSelectedCase(open: true);
            UpdateCaseNavigation();
        };
        ReviewTabs.SelectionChanged += (_, change) =>
        {
            if (!ReferenceEquals(change.Source, ReviewTabs)) return;
            if (!ComparisonTab.IsSelected) ClearComparedDays();
            if (OverviewTab.IsSelected && HasSelection)
            {
                ClearChange();
                SyncQueueSelection();
                StatusText.Text = "단계를 선택하면 작업함에 해당 요청을 표시합니다.";
                return;
            }
            if (!HasSelection) return;
            if (EvaluationTab.IsSelected) RenderSelectedCase(open: false);
            else if (ComparisonTab.IsSelected && storedComparison is { } comparison) RenderComparisonProof(comparison);
            else RenderProof();
        };

        Columns(ComparisonGrid, ("확인 항목", nameof(ReviewField.Item), 1), ("값 / 고정 참조", nameof(ReviewField.Value), 3));
        Columns(EvaluationGrid, ("판정", nameof(CaseRow.Outcome), 0.75), ("검증 사례", nameof(CaseRow.Id), 2.2),
            ("조항 · 버전", nameof(CaseRow.Source), 1.15), ("업무 기준일", nameof(CaseRow.BasisDate), 1.15),
            ("일수 차이", "Finding.Difference", 0.9));
        if (TryFindResource("CaseOutcomeText") is Style outcomeStyle && EvaluationGrid.Columns[0] is DataGridTextColumn outcomeColumn)
            outcomeColumn.ElementStyle = outcomeStyle;
        if (TryFindResource("TrailingGridText") is Style numericStyle)
            foreach (var column in EvaluationGrid.Columns.Skip(3).OfType<DataGridTextColumn>())
                column.ElementStyle = numericStyle;
        Columns(RunDiffGrid, ("검증 사례", nameof(RunDiffRow.Id), 1.7), ("기준 판정", nameof(RunDiffRow.Baseline), 1),
            ("대상 판정", nameof(RunDiffRow.Candidate), 1), ("변경 항목", nameof(RunDiffRow.Changes), 2),
            ("기준 · 대상", nameof(RunDiffRow.Pair), 1.25));
        RunDiffGrid.Columns[4].DisplayIndex = 3;
        if (TryFindResource("ComparedOutcome") is Style comparedOutcome)
            foreach (var column in RunDiffGrid.Columns.Skip(1).Take(2).OfType<DataGridTextColumn>())
                column.ElementStyle = comparedOutcome;
        Columns(HistoryGrid, ("개정", nameof(HistoryRow.Revision), 0.6), ("결정", nameof(HistoryRow.Action), 1),
            ("담당자", nameof(HistoryRow.Actor), 0.8), ("기록 시각", nameof(HistoryRow.Time), 1.6), ("사유", nameof(HistoryRow.Reason), 2));
        ApplyPaneLayout();
        UpdateControls();
    }

    private static void Columns(DataGrid grid, params (string Title, string Path, double Weight)[] columns)
    {
        grid.AutoGenerateColumns = false;
        grid.Columns.Clear();
        var text = (Style)grid.FindResource("TableText");
        foreach (var (title, path, weight) in columns)
            grid.Columns.Add(new DataGridTextColumn
            {
                Header = title, Binding = new Binding(path), ElementStyle = text,
                Width = new DataGridLength(weight, DataGridLengthUnitType.Star), MinWidth = 65
            });
    }

    private async Task ConnectAsync()
    {
        if (busy) return;
        var value = TokenInput.Password;
        TokenInput.Clear();
        LoginStatus.Text = "작업공간을 확인하고 있습니다…";
        SetBusy(true);
        WorkspaceClient? candidate = null;
        try
        {
            var testStore = Environment.GetEnvironmentVariable("CASEPROOF_DESKTOP_STATE_DIR");
            candidate = new WorkspaceClient(EndpointInput.Text, value, string.IsNullOrWhiteSpace(testStore) ? null : Path.GetFullPath(testStore));
            await candidate.ConnectAsync(closing.Token);
            client?.Dispose();
            client = candidate;
            candidate = null;
            var actor = client.Catalog.Field("actor");
            ActorText.Text = $"{actor.Text("actor_id")}  /  {string.Join(" · ", actor.Field("roles").Items().Select(r => RoleName(r.Value())))}";
            ConnectionText.Text = $"{actor.Text("tenant_id")}  ·  {client.Endpoint.Authority}";
            LoginPane.Visibility = Visibility.Collapsed;
            WorkspacePane.Visibility = Visibility.Visible;
            LoginStatus.Text = "";
            await RefreshCoreAsync();
            ReviewTabs.SelectedItem = OverviewTab;
            if (ActualWidth > 950) SearchInput.Focus();
        }
        catch (Exception error) { ShowError(error); }
        finally { candidate?.Dispose(); SetBusy(false); }
    }

    private void SignOut(string message)
    {
        generation++;
        reading = false;
        client?.Dispose();
        client = null;
        visitedCorrections.Clear();
        queue.Clear();
        StageRows.ItemsSource = null;
        QueueTotal.Text = WaitingCount.Text = "";
        SearchInput.Text = "";
        FilterInput.SelectedIndex = 0;
        FilterQueue();
        ClearChange();
        WorkspacePane.Visibility = Visibility.Collapsed;
        LoginPane.Visibility = Visibility.Visible;
        ActorText.Text = "";
        ConnectionText.Text = "";
        StatusText.Text = "";
        LoginStatus.Text = message;
        TokenInput.Clear();
        TokenInput.Focus();
        UpdateControls();
    }

    private void ShowError(Exception error)
    {
        if (closing.IsCancellationRequested) return;
        if (error is WorkspaceException { Unauthorized: true } && client is not null)
        {
            SignOut("현재 계정의 접근을 확인할 수 없습니다. 유효한 역할로 다시 연결하세요.");
            return;
        }
        var copy = error switch
        {
            TaskCanceledException => "서버 응답 시간이 지났습니다. 연결 또는 원래 요청 상태를 확인하세요.",
            System.Net.Http.HttpRequestException => "서버에 연결할 수 없습니다. 서버 주소와 실행 상태를 확인하세요.",
            WorkspaceException problem => Explain(problem.Code, problem.Message),
            _ => error.Message
        };
        if (client is null) LoginStatus.Text = copy;
        else StatusText.Text = copy;
    }

    private static string Explain(string reason, string fallback = "현재 조건에서는 이 조작을 수행할 수 없습니다.") => reason switch
    {
        "SEPARATION_OF_DUTIES" => "요청자·현업 검토자·최종 승인자는 서로 다른 담당자여야 합니다.",
        "REQUESTER_ONLY" => "원래 요청자만 초안을 평가하거나 현업 검토로 보낼 수 있습니다.",
        "STALE_REVISION" => "선택한 요청의 개정이 바뀌었습니다. 최신 상태에서 근거를 다시 확인하세요.",
        "RELEASE_GATE_BLOCKED" or "GATE_BLOCKED" => "전체 평가가 승인 기준을 충족하지 못했습니다.",
        "EVALUATION_INCOMPLETE" => "미확정 사례와 누락된 입력을 확인한 뒤 전체 사례를 평가하세요.",
        "SOURCE_NOT_ELIGIBLE" => "현재 출처가 적격하지 않습니다. 선택한 조항과 출처 상태를 확인하세요.",
        "AUDIT_INTEGRITY_FAILURE" => "감사 기록의 무결성을 확인하지 못해 요청을 닫았습니다. 원본 기록을 확인하세요.",
        "EVIDENCE_RECORD_TAMPERED" or "EVALUATION_RECORD_TAMPERED" => "평가 근거의 무결성을 확인하지 못해 요청을 닫았습니다. 원본 기록을 확인하세요.",
        "INVALID_STATUS" => "현재 검토 단계에서는 이 작업을 할 수 없습니다.",
        "ADAPTER_TIMEOUT" => "평가 응답이 제한 시간 안에 도착하지 않았습니다.",
        "ADAPTER_ERROR" => "평가 결과를 읽을 수 없어 일수를 비교하지 못했습니다.",
        "SNAPSHOT_MISMATCH" => "평가에 사용한 출처와 조항의 기준이 다릅니다.",
        "SOURCE_UNRESOLVED" => "평가에 적용할 출처를 확정하지 못했습니다.",
        "SOURCE_NOT_APPROVED" => "평가 당시 승인된 출처를 확인할 수 없습니다.",
        "CONTRADICTING_CONTEXT" => "사례의 적용 조건이 서로 맞지 않습니다.",
        "RIDER_POLICY_UNRESOLVED" or "UNKNOWN_RIDER" => "특약에 적용할 규칙을 확인할 수 없습니다.",
        "PACK_UNAVAILABLE" or "INVALID_PACK" => "적용할 규칙 팩을 확인할 수 없습니다.",
        "MISSING_REQUIRED_DATE" => "필수 기준일이 없어 적용 조항을 확정하지 못했습니다.",
        "UNKNOWN_RIDER_CONTEXT" or "MISSING_RIDER_CONTEXT" => "특약 적용 사실을 확인해야 판정을 내릴 수 있습니다.",
        "NO_APPLICABLE_APPROVED_RULE" => "주어진 기준일에 적용할 승인 조항이 없습니다.",
        "POLICY_CONFLICT" => "적용할 조항을 하나로 확정하지 못했습니다. 규칙과 우선순위를 확인하세요.",
        "FORBIDDEN" => "현재 계정에 이 단계의 조작 권한이 없습니다.",
        "REQUEST_CONTEXT_CHANGED" => "서버 작업공간이 바뀌어 중단했습니다. 원래 작업공간에 다시 연결하세요.",
        "NOT_FOUND" => "요청을 찾을 수 없습니다. 목록을 확인하거나 최신 CaseProof 서버에 연결하세요.",
        _ => fallback
    };

    private static string RoleName(string role) => role switch
    {
        "ANALYST" => "요청자", "DOMAIN_REVIEWER" => "현업 검토자", "RELEASE_APPROVER" => "최종 승인자",
        "AUDITOR" => "감사자", _ => role
    };

    private static string PhaseName(string phase) => phase switch
    {
        "DRAFT" => "초안 · 평가", "PENDING_DOMAIN_REVIEW" => "현업 검토 대기", "PENDING_RELEASE" => "최종 승인 대기",
        "APPROVED_FOR_DEMO" => "데모 승인 완료", "REJECTED" => "반려", _ => phase
    };

    private static string ResultName(string value) => value switch
    {
        "VALID" => "검증됨", "INVALID" => "무결성 실패", "LEGACY_UNVERIFIED" => "이전 형식 · 미검증",
        "PASS" => "통과", "FAIL" => "실패", "BLOCK" or "BLOCKED" => "차단", "COMPLETE" => "완료", "INCOMPLETE" => "미완료",
        "INCONCLUSIVE" => "미확정", "ELIGIBLE" => "적격", "RESOLVED" => "규칙 확인", "NOT_CONFIGURED" => "미설정",
        "NOT_APPLICABLE" => "해당 없음", "" => "—", _ => value
    };

    private bool Allow(string action) => HasSelection && review.Field("actions").Field(action).Flag("allowed");
    private bool IsReviewStage => Phase is "PENDING_DOMAIN_REVIEW" or "PENDING_RELEASE";
    private string DecisionAction(bool approve) => (Phase == "PENDING_RELEASE" ? "release_" : "domain_") + (approve ? "approve" : "reject");

    private void SetBusy(bool value) { busy = value; UpdateControls(); }

    private void UpdateControls()
    {
        OverviewTab.IsEnabled = !busy && !reading;
        StageRows.IsEnabled = !busy && !reading;
        ShowAllRequests.IsEnabled = !busy && !reading;
        LoginButton.IsEnabled = !busy;
        SwitchRoleButton.IsEnabled = !busy;
        RefreshButton.IsEnabled = client is not null && !busy;
        QueueList.IsEnabled = !busy;
        var pending = false;
        var sameContext = false;
        var pendingSummary = "";
        displayedRecovery = null;
        var storageAvailable = true;
        if (client is not null)
        {
            try { (pending, sameContext, displayedRecovery, pendingSummary) = client.Pending(); }
            catch (IOException error) { storageAvailable = false; StatusText.Text = error.Message; }
        }
        RecoveryButton.Visibility = pending ? Visibility.Visible : Visibility.Collapsed;
        RecoveryButton.IsEnabled = !busy && !reading && displayedRecovery is not null;
        RecoveryButton.ToolTip = pending && !sameContext ? "원래 요청을 보낸 서버 작업공간에 다시 연결하세요."
            : displayedRecovery is null ? pendingSummary : "서버에 저장된 원래 요청부터 확인합니다. 저장 기록이 없으면 같은 요청을 다시 보냅니다.";
        var canWrite = client?.CanWrite == true && !busy && !reading && !pending && storageAvailable;
        NewChangeButton.Visibility = client?.HasRole("ANALYST") == true ? Visibility.Visible : Visibility.Collapsed;
        NewChangeButton.IsEnabled = canWrite;
        CorrectButton.Visibility = Phase == "REJECTED" && client?.HasRole("ANALYST") == true ? Visibility.Visible : Visibility.Collapsed;
        CorrectButton.IsEnabled = canWrite;
        OpenOriginalButton.IsEnabled = OpenCorrectionButton.IsEnabled = RevealQueueSelectionButton.IsEnabled = !busy && !reading;
        var editable = Phase == "DRAFT" && client?.HasRole("ANALYST") == true;
        var canEvaluate = editable && Allow("evaluate");
        var missingInputs = canEvaluate && registeredInputs is null;
        EvaluateButton.Visibility = PreviewCsvButton.Visibility = SubmitButton.Visibility = editable ? Visibility.Visible : Visibility.Collapsed;
        EvaluateButton.IsEnabled = PreviewCsvButton.IsEnabled = canWrite && !comparing && canEvaluate
            && draftNotice != DraftNotice.RefreshRequired && registeredInputs is not null;
        ExportCsvButton.Visibility = canEvaluate && registeredInputs is not null ? Visibility.Visible : Visibility.Collapsed;
        ExportCsvButton.IsEnabled = PreviewCsvButton.IsEnabled;
        SubmitButton.IsEnabled = canWrite && MaySubmit;
        ApproveButton.Visibility = RejectButton.Visibility = IsReviewStage ? Visibility.Visible : Visibility.Collapsed;
        ApproveButton.IsEnabled = canWrite && IsReviewStage && Allow(DecisionAction(true));
        RejectButton.IsEnabled = canWrite && IsReviewStage && Allow(DecisionAction(false));
        ApproveButton.Content = Phase == "PENDING_RELEASE" ? "데모 승인 기록" : "현업 검토 기록";
        EvidenceButton.IsEnabled = HasSelection && !reading && !busy;
        CompareRunsButton.IsEnabled = OpenRunComparisonButton.IsEnabled = EvidenceButton.IsEnabled && !comparing;
        CompareRunsButton.Visibility = CopyReferenceButton.Visibility = HasSelection ? Visibility.Visible : Visibility.Collapsed;
        UpdateCaseNavigation();
        if (pending && !sameContext) DecisionStatus.Text = "복원본에서는 기존 요청을 다시 보내지 않습니다. 원래 작업공간으로 돌아가세요.";
        else if (pending) DecisionStatus.Text = displayedRecovery is null ? pendingSummary : $"복구 대상 · {pendingSummary}";
        else if (client is not null && !client.CanWrite) DecisionStatus.Text = "읽기 전용 · 이 서버의 요청 복구 컨텍스트를 확인하지 못했습니다.";
        else if (reading) DecisionStatus.Text = "현재 개정과 승인 조건을 확인하고 있습니다…";
        else if (!HasSelection) DecisionStatus.Text = "작업함에서 변경 요청을 선택하세요.";
        else if (draftNotice == DraftNotice.RefreshRequired)
            DecisionStatus.Text = "저장된 평가가 바뀌었습니다. 새로고침(F5) 후 최신 결과를 확인하세요.";
        else if (draftNotice == DraftNotice.UnrecordedCsv)
            DecisionStatus.Text = "CSV 미반영 · 다시 평가하거나 새로고침(F5) 후 저장본을 확인하세요.";
        else if (comparing && Phase == "DRAFT")
            DecisionStatus.Text = "최신 평가 이력을 확인하고 있습니다…";
        else if (missingInputs)
            DecisionStatus.Text = EvaluationInputs.Unavailable;
        else if (IsReviewStage && !Allow(DecisionAction(true)))
            DecisionStatus.Text = Explain(review.Field("actions").Field(DecisionAction(true)).Text("reason"));
        else if (Phase == "DRAFT" && RunId.Length == 0 && Allow("evaluate"))
            DecisionStatus.Text = "전체 사례를 평가한 뒤 현업 검토를 요청할 수 있습니다.";
        else if (Phase == "DRAFT" && !Allow("submit"))
            DecisionStatus.Text = Explain(review.Field("actions").Field("submit").Text("reason"), "전체 평가 결과를 확인한 후 현업 검토로 보내세요.");
        else DecisionStatus.Text = Phase switch
        {
            "APPROVED_FOR_DEMO" => "결정 당시 평가와 출처를 근거에서 확인하세요.",
            "PENDING_DOMAIN_REVIEW" => "현업 검토를 기록할 수 있습니다.",
            "PENDING_RELEASE" => "최종 승인을 기록할 수 있습니다.",
            "REJECTED" => "반려 기록은 원본에 보존됩니다.",
            "DRAFT" => "검토를 요청할 수 있습니다.",
            _ => "이 요청의 결정 이력을 확인하세요."
        };
        DecisionBar.Tag = pending || missingInputs || draftNotice != DraftNotice.None || IsReviewStage && !Allow(DecisionAction(true)) ? "hold" : "normal";
    }

    private void FilterQueue()
    {
        if (QueueList is null || SearchInput is null || FilterInput is null || QueueSummary is null) return;
        var term = SearchInput.Text.Trim();
        var filter = (FilterInput.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "";
        var filtered = queue.Where(row => (filter.Length == 0 || row.StatusCode == filter)
            && (term.Length == 0 || $"{row.Title} {row.Id} {row.Pack}".Contains(term, StringComparison.OrdinalIgnoreCase))).ToList();
        updatingQueue = true;
        QueueList.ItemsSource = filtered;
        updatingQueue = false;
        SyncQueueSelection();
        QueueSummary.Text = term.Length > 0 || filter.Length > 0 ? $"검색 결과 {filtered.Count}건 / 전체 {queue.Count}건" : $"전체 {queue.Count}건";
    }

    private void SyncQueueSelection()
    {
        var item = QueueList.Items.OfType<ChangeRow>().FirstOrDefault(row => row.Id == ChangeId);
        RevealQueueSelectionButton.Visibility = HasSelection && item is null && queue.Any(row => row.Id == ChangeId)
            ? Visibility.Visible : Visibility.Collapsed;
        if (Equals(QueueList.SelectedItem, item)) return;
        updatingQueue = true;
        QueueList.SelectedItem = item;
        updatingQueue = false;
    }

    private async Task RefreshAsync()
    {
        if (busy || client is null) return;
        var previous = ChangeId;
        SetBusy(true);
        try
        {
            await RefreshCoreAsync();
            if (previous.Length != 0 && queue.Any(row => row.Id == previous))
            {
                if (!await LoadChangeAsync(previous)) return;
            }
            else if (previous.Length != 0) ClearChange();
            StatusText.Text = "최신 요청 목록을 확인했습니다.";
        }
        catch (Exception error) { ShowError(error); }
        finally { SetBusy(false); }
    }

    private async Task RefreshCoreAsync()
    {
        var session = client!;
        try
        {
            var results = await session.ChangesAsync(count => QueueSummary.Text = $"조회 중 · {count}건 수신", closing.Token);
            queue = results.Select(row => new ChangeRow(row.Text("change_id"), row.Text("title"), PhaseName(row.Text("status")), row.Text("status"),
                row.Number("revision").ToString(CultureInfo.InvariantCulture), row.Text("pack_version_id"))).ToList();
            PopulateOverview();
            FilterQueue();
        }
        catch
        {
            queue.Clear();
            FilterQueue();
            StageRows.ItemsSource = null;
            QueueTotal.Text = WaitingCount.Text = "";
            QueueSummary.Text = "목록 조회 실패 · 새로고침으로 다시 확인";
            ClearChange();
            throw;
        }
    }

    private void ClearChange()
    {
        selected = review = execution = default;
        draftNotice = DraftNotice.None;
        registeredInputs = null;
        ClearComparison();
        coverage = new([]);
        days = new([]);
        caseRows.Clear();
        FindingPanel.Content = null;
        EmptyCases.Visibility = Visibility.Collapsed;
        showingCaseEvidence = false;
        ChangeTitle.Text = "변경 요청 현황";
        ChangeMeta.Text = reading ? "" : "단계를 선택하면 작업함에 해당 요청만 표시됩니다.";
        ChangeMeta.ToolTip = null;
        RevealQueueSelectionButton.Visibility = Visibility.Collapsed;
        RenderCorrectionLinks();
        StageText.Text = "";
        StatusBadge.Tag = "neutral";
        ReviewSignal.Text = "";
        RunBreakdown.Visibility = Visibility.Collapsed;
        SelectedOutcome.Text = "";
        ComparisonGrid.ItemsSource = EvaluationGrid.ItemsSource = HistoryGrid.ItemsSource = null;
        EvaluationGrid.Tag = "";
        CaseFilterSummary.Text = "";
        ProofTitle.Text = "검토 근거";
        ProofStatus.Text = "선택한 요청의 근거가 표시됩니다.";
        ProofContent.Text = "";
        SetProofAudit(null);
        ApplyPaneLayout();
        UpdateControls();
    }

    private async Task<bool> LoadChangeAsync(string id, bool inspectingEvidence = false)
    {
        if (client is null || !Guid.TryParseExact(id, "D", out _)) return false;
        var session = client;
        var request = ++generation;
        var previouslySelected = ChangeId;
        var keepCsvNotice = inspectingEvidence && id == previouslySelected && draftNotice == DraftNotice.UnrecordedCsv;
        var previousRun = RunId;
        var previousCase = (EvaluationGrid.SelectedItem as CaseRow)?.Id;
        reading = true;
        ClearChange();
        if (id != previouslySelected) CaseFilterInput.SelectedIndex = 0;
        ChangeTitle.Text = "요청과 판정 근거를 불러오는 중…";
        var path = $"/api/v1/changes/{id}";
        try
        {
            for (var attempt = 0; attempt < 2; attempt++)
            {
                var reviewTask = session.GetAsync(path + "/review", closing.Token);
                var snapshotTask = session.GetAsync(path, closing.Token);
                await Task.WhenAll(reviewTask, snapshotTask);
                if (request != generation || session != client) return false;
                var snapshot = snapshotTask.Result.Field("snapshot");
                var currentReview = reviewTask.Result;
                if (snapshotTask.Result.Text("historical_integrity") != "VALID" || currentReview.Text("historical_integrity") != "VALID")
                {
                    ChangeTitle.Text = "안전하게 확인할 수 없는 기록입니다.";
                    ChangeMeta.Text = ResultName(currentReview.Text("historical_integrity", snapshotTask.Result.Text("historical_integrity")));
                    StatusText.Text = "요청의 무결성을 확인하지 못했습니다.";
                    return false;
                }
                if (snapshot.Text("change_id") != id || currentReview.Text("change_id") != id || snapshot.Number("revision") != currentReview.Number("revision"))
                    continue;
                var currentExecution = snapshotTask.Result.Field("latest_run");
                if (!StoredEvaluation.MatchesReview(snapshot, currentReview, currentExecution))
                    throw new InvalidDataException("저장된 평가와 검토 기록이 일치하지 않습니다. 새로고침하세요.");
                var run = currentExecution.Text("id");
                var runPath = $"{path}/evaluation-runs/{run}";
                var clauseTask = ReadCaseEvidenceAsync(session, runPath + "/coverage", currentExecution, "조항 근거", StoredEvaluation.MatchCoverage);
                var dayTask = ReadCaseEvidenceAsync(session, runPath + "/day-comparison", currentExecution, "일수 비교",
                    (saved, report) => StoredEvaluation.MatchDays(saved, report));
                await Task.WhenAll(clauseTask, dayTask);
                if (request != generation || session != client || closing.IsCancellationRequested) return false;
                selected = snapshot;
                if (keepCsvNotice && Phase == "DRAFT") draftNotice = DraftNotice.UnrecordedCsv;
                review = currentReview;
                execution = currentExecution;
                coverage = clauseTask.Result;
                days = dayTask.Result;
                if (id != previouslySelected) ReviewTabs.SelectedItem = EvaluationTab;
                RenderChange(run == previousRun && Phase is not ("APPROVED_FOR_DEMO" or "REJECTED") ? previousCase : null);
                StatusText.Text = "현재 개정의 승인 조건을 확인했습니다.";
                return true;
            }
            throw new InvalidDataException("조회 중 요청의 개정이 바뀌었습니다. 목록에서 다시 선택하세요.");
        }
        catch (Exception error)
        {
            if (request != generation || session != client) return false;
            ClearChange();
            if (error is WorkspaceException { Code: "INVALID_RESPONSE" })
                StatusText.Text = "Windows 검토를 지원하는 최신 CaseProof 서버인지 확인하세요.";
            else ShowError(error);
            return false;
        }
        finally { if (request == generation) { reading = false; UpdateControls(); } }
    }

    private void RenderChange(string? previousCase)
    {
        registeredInputs = client is null ? null : EvaluationInputs.For(selected, client.Catalog);
        var evaluation = review.Field("evaluation");
        ChangeTitle.Text = selected.Text("title");
        ChangeMeta.Text = $"요청 {ShortId(ChangeId)}   ·   개정 {Revision}   ·   평가 {(RunId.Length == 0 ? "미실행" : ShortId(RunId))}";
        ChangeMeta.ToolTip = $"요청 ID  {ChangeId}\n평가 실행  {(RunId.Length == 0 ? "미실행" : RunId)}";
        StageText.Text = PhaseName(Phase);
        RenderCorrectionLinks();
        var cases = execution.Field("case_results").Items().ToList();
        EmptyCases.Visibility = cases.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
        EmptyCasesHint.Text = Allow("evaluate")
            ? registeredInputs is null ? EvaluationInputs.Unavailable
                : OriginalId.Length > 0 ? "원본의 반려 사유를 확인하고 전체 사례 평가에서 수정한 답변을 입력하세요."
                : "전체 사례 평가에서 답변 일수를 입력하거나 합성 CSV를 점검하세요."
            : "요청자가 평가를 실행하면 사례별 판정과 적용 조항을 확인할 수 있습니다.";
        var passed = cases.Count(item => item.Text("verdict") == "PASS");
        var failed = cases.Count(item => item.Text("verdict") == "FAIL");
        var unresolved = cases.Count - passed - failed;
        ReviewSignal.Text = cases.Count == 0
            ? "평가 실행 없음"
            : $"검증 {cases.Count}건   ·   통과 {passed}   ·   실패 {failed}" + (unresolved == 0 ? "" : $"   ·   미확정 {unresolved}");
        ShowDistribution(passed, failed, unresolved);
        StatusBadge.Tag = Phase switch
        {
            "APPROVED_FOR_DEMO" => "accepted", "REJECTED" => "hold", "DRAFT" => "neutral", _ => "active"
        };
        ComparisonGrid.ItemsSource = new ReviewField[]
        {
            new("적용 규칙", selected.Text("rule_key")), new("상품 / 작업", $"{selected.Text("product_id")}  /  {selected.Text("workflow")}"),
            new("전체 평가", $"{ResultName(evaluation.Text("completion"))}  /  {ResultName(evaluation.Text("gate_summary"))}"),
            new("현재 검토 기준", ResultName(evaluation.Text("current_gate_summary"))),
            new("현재 출처 적격성", ResultName(review.Text("current_approval_eligibility"))),
            new("요청자", selected.Text("requester_id")), new("출처 묶음", ShortId(selected.Text("source_bundle_id"))),
            new("평가 모음", ShortId(selected.Text("suite_version_id")))
        };
        caseRows = cases.OrderBy(row => row.Text("verdict") switch { "FAIL" => 0, "PASS" => 2, _ => 1 })
            .Select(CreateCaseRow).ToList();
        HistoryGrid.ItemsSource = review.Field("decisions").Items().Select(row => new HistoryRow($"{row.Number("input_revision")} → {row.Number("output_revision")}",
            $"{(row.Text("stage") == "DOMAIN" ? "현업 검토" : "최종 결정")} · {(row.Text("decision") == "APPROVE" ? "승인" : "반려")}",
            row.Text("actor_id"), row.Text("occurred_at"), row.Text("reason"))).ToList();
        FilterCases(initial: true, previousCase);
        SyncQueueSelection();
    }

    private static string ShortId(string id) => id.Length > 8 && Guid.TryParseExact(id, "D", out _) ? id[..8] : id;

    private static string DisplayUtc(string timestamp) =>
        DateTimeOffset.TryParse(timestamp, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var parsed)
            ? parsed.ToUniversalTime().ToString("yyyy-MM-dd HH:mm 'UTC'", CultureInfo.InvariantCulture)
            : timestamp;

    private void SetProofAudit(string? data)
    {
        ProofTextScroll.ScrollToTop();
        ProofAuditExpander.IsExpanded = false;
        ProofAuditContent.Text = data ?? "";
        ProofAuditExpander.Visibility = string.IsNullOrWhiteSpace(data) ? Visibility.Collapsed : Visibility.Visible;
    }

    private void RenderProof()
    {
        showingCaseEvidence = false;
        EvaluationGrid.Tag = "";
        var seal = review.Field("seal");
        ProofTitle.Text = seal.ValueKind == JsonValueKind.Object ? "결정 당시 근거" : "검토 근거";
        ProofStatus.Text = $"기록 {ResultName(review.Text("historical_integrity"))}  ·  현재 출처 {ResultName(review.Text("current_approval_eligibility"))}";
        var output = new StringBuilder();
        var audit = new StringBuilder().AppendLine($"요청 ID  {ChangeId}")
            .AppendLine($"출처 묶음  {selected.Text("source_bundle_id")}")
            .AppendLine($"평가 모음  {selected.Text("suite_version_id")}");
        output.AppendLine($"현재 개정  {Revision}");
        if (OriginalId.Length > 0)
        {
            output.AppendLine($"반려 원본  {ShortId(OriginalId)}");
            audit.AppendLine($"반려 원본  {OriginalId}");
        }
        output.AppendLine($"외부 앵커  {ResultName(review.Text("external_anchor"))}");
        if (RunId.Length > 0)
        {
            output.AppendLine($"현재 평가 실행  {ShortId(RunId)}");
            audit.AppendLine($"현재 평가 실행  {RunId}");
        }
        if (Phase == "REJECTED")
        {
            ProofTitle.Text = "반려 기록";
            output.Insert(0, RejectionContext() + Environment.NewLine + Environment.NewLine);
        }
        else if (seal.ValueKind == JsonValueKind.Object)
        {
            output.AppendLine().AppendLine($"승인 당시 개정  {seal.Number("approved_revision")}")
                .AppendLine($"검토 대상 개정  {seal.Number("preapproval_revision")}")
                .AppendLine($"고정 평가 실행  {ShortId(seal.Text("run_id"))}");
            audit.AppendLine().AppendLine($"승인 당시 개정  {seal.Number("approved_revision")}")
                .AppendLine($"고정 평가 실행  {seal.Text("run_id")}")
                .AppendLine($"고정 출처 묶음  {seal.Text("source_bundle_id")}")
                .AppendLine($"승인 봉인 SHA-256  {review.Text("envelope_sha256")}");
            foreach (var source in seal.Field("sources").Items())
                output.AppendLine($"출처 버전  {source.Text("policy_version_id")}");
            var note = review.Field("decisions").Items().FirstOrDefault(item => item.Text("id") == seal.Text("decision_id"));
            if (note.ValueKind == JsonValueKind.Object)
                output.AppendLine().AppendLine($"결정자  {note.Text("actor_id")}").AppendLine($"결정 시각  {DisplayUtc(note.Text("occurred_at"))}").AppendLine($"사유  {note.Text("reason")}");
        }
        else
        {
            foreach (var reason in review.Field("evaluation").Field("gate_reasons").Items())
                output.AppendLine(Explain(reason.Value(), reason.Value()));
            if (RunId.Length > 0) output.AppendLine("사례를 선택하면 적용 규칙과 출처를 확인할 수 있습니다.");
        }
        ProofContent.Text = output.ToString().TrimEnd();
        SetProofAudit(audit.ToString().TrimEnd());
        ApplyPaneLayout();
    }

    private async Task ShowEvidenceAsync()
    {
        if (client is null || !HasSelection) return;
        var id = ChangeId;
        await LoadChangeAsync(id, inspectingEvidence: true);
        if (ChangeId == id)
        {
            ClearCaseEvidenceSelection();
            RenderProof();
            OpenProof();
        }
    }

    private void ClearCaseEvidenceSelection()
    {
        updatingCases = true;
        EvaluationGrid.SelectedItem = null;
        updatingCases = false;
        showingCaseEvidence = false;
        EvaluationGrid.Tag = "";
        UpdateCaseNavigation();
    }

    private async Task CreateChangeAsync(bool correction = false)
    {
        if (client is null || !client.HasRole("ANALYST") || correction && Phase != "REJECTED") return;
        var presets = client.Catalog.Field("presets").Items().ToList();
        if (correction) presets = presets.Where(preset => preset.Field("create_body").Text("suite_version_id") == selected.Text("suite_version_id")).ToList();
        if (presets.Count == 0) { StatusText.Text = "현재 요청에 맞는 합성 팩이 없습니다."; return; }
        var pack = new ComboBox { ItemsSource = presets.Select(preset => preset.Text("label")).ToList(), SelectedIndex = 0, IsEnabled = !correction };
        var initialTitle = correction ? selected.Text("title") : "";
        if (correction && initialTitle.Length <= 495) initialTitle += " · 수정";
        var title = new TextBox { MaxLength = 500, Text = initialTitle };
        AutomationProperties.SetAutomationId(pack, "NewChangePackInput");
        AutomationProperties.SetAutomationId(title, "NewChangeTitleInput");
        if (!Prompt(correction ? "수정 요청 만들기" : "새 변경 요청",
            correction ? "반려된 요청과 연결된 새 초안을 만듭니다. 원래 요청은 그대로 남습니다." : "합성 규칙 팩을 선택하고 요청 제목을 입력하세요.",
            "초안 저장", "NewChangeConfirmButton",
            [("합성 규칙 팩", pack), ("요청 제목", title)], () => title.Text.Trim().Length == 0 ? "요청 제목을 입력하세요." : null,
            decisionContext: correction ? RejectionContext() : null)) return;
        var payload = presets[pack.SelectedIndex].Field("create_body").EnumerateObject().ToDictionary(item => item.Name, item => item.Value, StringComparer.Ordinal);
        payload["title"] = JsonSerializer.SerializeToElement(title.Text.Trim());
        if (correction)
        {
            payload["parent_change_id"] = JsonSerializer.SerializeToElement(ChangeId);
            payload["parent_relation"] = JsonSerializer.SerializeToElement("CORRECTS_REJECTED");
        }
        await MutateAsync("/api/v1/changes", JsonSerializer.SerializeToElement(payload), null);
    }

    private bool CurrentInputs(WorkspaceClient session, EvaluationInputs target) =>
        !closing.IsCancellationRequested && ReferenceEquals(client, session) && ReferenceEquals(target, registeredInputs)
        && ChangeId == target.ChangeId && Revision == target.Revision && selected.Text("pack_version_id") == target.Pack
        && selected.Text("suite_version_id") == target.Suite && Allow("evaluate") && draftNotice != DraftNotice.RefreshRequired;

    private async Task EvaluateAsync()
    {
        if (!EvaluateButton.IsEnabled || client is not { } session || registeredInputs is not { } target) return;
        var cases = target.RegisteredCases.Items().ToList();
        var entries = cases.Select(item => new TextBox { Text = item.Number("claim_days").ToString(CultureInfo.InvariantCulture), MaxLength = 4 }).ToList();
        for (var i = 0; i < entries.Count; i++) AutomationProperties.SetAutomationId(entries[i], $"EvaluationInput{i}");
        var fields = cases.Select((item, index) => ($"{item.Text("case_id")} · 답변 일수", (Control)entries[index])).ToArray();
        static bool Days(string text, out int number) => int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out number) && number <= 9999;
        var introduction = $"{target.Target}\n\n규칙 팩의 기본값입니다. 평가할 답변에 맞게 일수를 입력하세요.\n저장된 평가와 CSV 입력은 이 창에 불러오지 않습니다.";
        if (!Prompt("전체 사례 평가", introduction, "평가 실행", "EvaluationConfirmButton",
            fields, () => entries.All(entry => Days(entry.Text, out _)) ? null : "답변 일수는 0부터 9999까지의 정수로 입력하세요.")
            || !CurrentInputs(session, target)) return;

        var inputs = cases.Select((item, index) => new
        {
            case_id = item.Text("case_id"), claim_days = int.Parse(entries[index].Text, CultureInfo.InvariantCulture), case_context = item.Field("case_context")
        }).ToArray();
        var payload = JsonSerializer.SerializeToElement(new { suite_version_id = target.Suite, case_inputs = inputs });
        await MutateAsync(ChangePath + "/evaluation-runs", payload, target.Revision);
    }

    private async Task DecideAsync(bool approve)
    {
        if (busy || reading || !IsReviewStage || !Allow(DecisionAction(approve))) return;
        var reason = new TextBox { AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MinHeight = 105, MaxLength = 500 };
        AutomationProperties.SetAutomationId(reason, "DecisionReasonInput");
        var title = approve ? Phase == "PENDING_RELEASE" ? "데모 승인 기록" : "현업 검토 기록" : "반려 기록";
        var change = ChangeId;
        var revision = Revision;
        var run = RunId;
        var action = DecisionAction(approve);
        var path = ChangePath + (Phase == "PENDING_RELEASE" ? "/release-decision" : "/domain-decision");
        var context = EvaluationGrid.SelectedItem is CaseRow row
            ? $"참고 사례  {row.Id}\n조항 · 버전  {row.Source}\n업무 기준일  {row.BasisDate}"
            : "선택한 사례 없음 · 현재 요청의 전체 평가를 대상으로 합니다.";
        if (ComparisonTab.IsSelected && storedComparison is not null)
            context = "결정은 현재 요청의 최신 평가에 기록됩니다.\n" + context;
        if (!Prompt(title, $"요청 {ShortId(change)} · 개정 {revision} · 평가 {ShortId(run)}", "결정 저장", "DecisionConfirmButton",
            [("검토 사유 (8–500자)", reason)], () => reason.Text.Trim().Length < 8 ? "검토 사유를 8자 이상 입력하세요." : null,
            decisionContext: context)) return;
        if (busy || reading || ChangeId != change || Revision != revision || RunId != run || !Allow(action))
        {
            StatusText.Text = "검토 화면이 변경됐습니다. 최신 개정과 근거를 확인한 뒤 다시 기록하세요.";
            return;
        }
        await MutateAsync(path, JsonSerializer.SerializeToElement(new { decision = approve ? "APPROVE" : "REJECT", reason = reason.Text.Trim() }), revision);
    }

    private async Task MutateAsync(string? path, JsonElement body, int? revision)
    {
        if (busy || client is null) return;
        var session = client;
        // SetBusy refreshes the controls and re-reads the shared pending slot.
        // Pin the action the user saw before allowing that refresh.
        var expected = displayedRecovery;
        if (path is null && expected is null) return;
        SetBusy(true);
        StatusText.Text = path is null ? "서버에서 원래 요청의 저장 결과를 확인하고 있습니다…" : "서버에 기록하고 있습니다…";
        try
        {
            var result = path is null ? await session.RecoverAsync(expected!, closing.Token) : await session.WriteAsync(path, body, revision, closing.Token);
            var receipt = result.Replayed || path is null ? "원래 요청의 저장 결과를 확인했습니다" : "저장했습니다";
            try
            {
                await RefreshCoreAsync();
                if (!await LoadChangeAsync(result.ChangeId))
                {
                    if (client == session) StatusText.Text = $"{receipt} · 개정 {result.Revision}. {StatusText.Text}";
                    return;
                }
            }
            catch (Exception error)
            {
                ShowError(error);
                if (client == session) StatusText.Text = $"{receipt} · 개정 {result.Revision}. 최신 화면을 새로고침하세요.";
                return;
            }
            if (client != session) return;
            if (path?.EndsWith("-decision", StringComparison.Ordinal) == true || path is null && Phase == "APPROVED_FOR_DEMO") OpenProof();
            StatusText.Text = $"{receipt} · {result.ChangeId} / 개정 {result.Revision}";
        }
        catch (Exception error)
        {
            var pending = false;
            try { pending = session.Pending().Exists; }
            catch (IOException) { }
            if (session == client && HasSelection && error is WorkspaceException failure)
            {
                if (failure.Code is "AUDIT_INTEGRITY_FAILURE" or "EVIDENCE_RECORD_TAMPERED" or
                    "EVALUATION_RECORD_TAMPERED" or "REQUEST_CONTEXT_CHANGED") ClearChange();
                else if (!pending && failure.Code is ("STALE_REVISION" or "INVALID_STATUS"))
                {
                    if (!await LoadChangeAsync(ChangeId)) return;
                }
            }
            ShowError(error);
            if (pending && client == session && error is not (InvalidOperationException or IOException
                or WorkspaceException { Code: "REQUEST_CONTEXT_CHANGED" }))
                StatusText.Text = "저장 결과 확인 대기 · 원래 요청 복구를 이용하세요.";
        }
        finally { SetBusy(false); }
    }

    private void ApplyPaneLayout()
    {
        if (QueueColumn is null || ProofColumn is null) return;
        var compact = ActualWidth < 796;
        Wordmark.Visibility = ActualWidth >= 1070 ? Visibility.Visible : Visibility.Collapsed;
        OverviewGraphic.Visibility = ActualWidth >= 1150 ? Visibility.Visible : Visibility.Collapsed;
        ShowOverviewGuide.Visibility = HasSelection || reading ? Visibility.Collapsed : Visibility.Visible;
        ProofTextScroll.Visibility = InspectorHeader.Visibility = ShowOverviewGuide.Visibility == Visibility.Visible
            ? Visibility.Collapsed : Visibility.Visible;
        SelectedOutcome.Visibility = showingCaseEvidence ? Visibility.Visible : Visibility.Collapsed;
        var row = EvaluationGrid.SelectedItem as CaseRow;
        var selectedCase = proofOpen && showingCaseEvidence && EvaluationTab.IsSelected && row is not null;
        var inline = compact && selectedCase;
        var chart = selectedCase && !compact && row!.Finding.HasDays && ActualWidth >= 1000;
        FindingPanel.Content = selectedCase && !inline && !chart ? row : null;
        FindingPanel.Visibility = FindingPanel.Content is null ? Visibility.Collapsed : Visibility.Visible;
        EvaluationGrid.Tag = inline ? ProofContent.Text : "";
        var showQueue = queueOpen;
        var showProof = proofOpen && !inline && (HasSelection || ActualWidth >= 1060);
        if (ActualWidth < 1060 && showProof) showQueue = false;
        QueuePane.Visibility = showQueue ? Visibility.Visible : Visibility.Collapsed;
        ProofPane.Visibility = showProof ? Visibility.Visible : Visibility.Collapsed;
        QueueColumn.MinWidth = showQueue ? 170 : 0;
        ProofColumn.MinWidth = showProof ? 222 : 0;
        QueueColumn.Width = showQueue ? new GridLength(ActualWidth < 900 ? Math.Min(220, queueWidth) : queueWidth) : new GridLength(0);
        ProofColumn.Width = showProof ? new GridLength(ActualWidth < 900 ? Math.Min(240, proofWidth) : proofWidth) : new GridLength(0);
        QueueSplitterColumn.Width = new GridLength(showQueue ? 5 : 0);
        ProofSplitterColumn.Width = new GridLength(showProof ? 5 : 0);
        EvaluationGrid.RowDetailsVisibilityMode = inline || chart ? DataGridRowDetailsVisibilityMode.VisibleWhenSelected : DataGridRowDetailsVisibilityMode.Collapsed;
        if (EvaluationGrid.Columns.Count >= 5)
        {
            var columns = EvaluationGrid.Columns;
            if (columns[2].Visibility != (compact ? Visibility.Collapsed : Visibility.Visible))
                Dispatcher.InvokeAsync(ShowCaseContextColumns, System.Windows.Threading.DispatcherPriority.ContextIdle);
            columns[4].Visibility = caseRows.Any(row => row.Finding.HasDays) ? Visibility.Visible : Visibility.Collapsed;
        }
        if (RunDiffGrid.Columns.Count >= 5)
        {
            RunDiffGrid.Columns[1].Visibility = RunDiffGrid.Columns[2].Visibility = compact ? Visibility.Collapsed : Visibility.Visible;
            RunDiffGrid.Columns[4].Visibility = compact ? Visibility.Visible : Visibility.Collapsed;
        }
        ToggleQueueButton.Content = compact ? "목록" : showQueue ? "목록 접기" : "목록 열기";
        ToggleProofButton.Content = compact ? "근거" : showProof || inline ? "근거 접기" : "근거 열기";
    }

    private void ShowCaseContextColumns()
    {
        // WPF finishes changing the viewport at Loaded priority. Hiding
        // columns before then can leave every star column at its minimum.
        EvaluationGrid.Columns[2].Visibility = EvaluationGrid.Columns[3].Visibility =
            ActualWidth < 796 ? Visibility.Collapsed : Visibility.Visible;
    }

    private void ToggleQueue()
    {
        if (QueuePane.Visibility == Visibility.Visible)
        {
            queueWidth = Math.Max(170, QueueColumn.ActualWidth);
            queueOpen = false;
        }
        else
        {
            queueOpen = true;
            if (ActualWidth < 1060 && ProofPane.Visibility == Visibility.Visible) proofOpen = false;
        }
        ApplyPaneLayout();
        if (queueOpen) QueueList.Focus();
    }

    private void ToggleProof()
    {
        if (!proofOpen) { OpenProof(); return; }
        if (ProofPane.Visibility == Visibility.Visible) proofWidth = Math.Max(222, ProofColumn.ActualWidth);
        proofOpen = false;
        ApplyPaneLayout();
        if (showingCaseEvidence && EvaluationTab.IsSelected && EvaluationGrid.SelectedItem is CaseRow)
            EvaluationGrid.Focus();
        else ToggleProofButton.Focus();
    }

    private void OpenProof() { proofOpen = true; ApplyPaneLayout(); }

    private void FocusPane(bool backwards)
    {
        List<(UIElement Area, UIElement Target)> panes = [];
        if (QueuePane.IsVisible) panes.Add((QueuePane, QueueList));
        var reviewTarget = EvaluationTab.IsSelected ? EvaluationGrid
            : ComparisonTab.IsSelected && RunDiffGrid.IsVisible ? RunDiffGrid : (UIElement)ReviewTabs;
        panes.Add((ReviewTabs, reviewTarget));
        if (ProofContent.IsVisible) panes.Add((ProofPane, ProofContent));
        var decision = new[] { RecoveryButton, ApproveButton, SubmitButton, EvaluateButton, RejectButton, CorrectButton }
            .FirstOrDefault(button => button.IsVisible && button.IsEnabled);
        panes.Add((DecisionBar, decision is null ? DecisionBar : decision));
        var current = panes.FindIndex(pane => pane.Area.IsKeyboardFocusWithin);
        if (current < 0 && SearchInput.IsKeyboardFocusWithin && QueuePane.IsVisible) current = 0;
        var target = current < 0 ? backwards ? panes.Count - 1 : 0
            : (current + (backwards ? panes.Count - 1 : 1)) % panes.Count;
        Keyboard.Focus(panes[target].Target);
    }

    private async void HandleShortcut(object sender, KeyEventArgs key)
    {
        if (client is null) return;
        if (key.Key == Key.F5 && !busy) { key.Handled = true; await RefreshAsync(); }
        else if (key.Key == Key.F6 && Keyboard.Modifiers is ModifierKeys.None or ModifierKeys.Shift)
        {
            key.Handled = true;
            FocusPane(Keyboard.Modifiers == ModifierKeys.Shift);
        }
        else if (key.Key == Key.Escape && proofOpen) { key.Handled = true; ToggleProof(); }
        else if (key.Key == Key.F && Keyboard.Modifiers == ModifierKeys.Control)
        {
            key.Handled = true;
            if (QueuePane.Visibility != Visibility.Visible) ToggleQueue();
            SearchInput.Focus(); SearchInput.SelectAll();
        }
        else if (key.Key == Key.N && Keyboard.Modifiers == ModifierKeys.Control && NewChangeButton.IsEnabled)
        { key.Handled = true; await CreateChangeAsync(); }
    }
}
