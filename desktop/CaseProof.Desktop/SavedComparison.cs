using System.IO;
using System.Text;
using System.Text.Json;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;

namespace CaseProof.Desktop;

public partial class MainWindow
{
    private sealed record RunChoice(JsonElement Summary)
    {
        public string Id => Summary.Text("id");
        public string Label => $"개정 {Summary.Number("recorded_revision")}  ·  {ResultName(Summary.Text("gate_summary"))}  ·  {ShortId(Id)}";
    }

    private sealed record RunComparison(RunChoice Baseline, RunChoice Candidate, List<RunDiffRow> Rows)
    {
        public Dictionary<string, Task<EvidenceSection>> DayReads { get; } = new(StringComparer.Ordinal);
        public Task<ComparisonSources>? Sources { get; set; }
        public string Labels => $"기준  {Baseline.Label}\n대상  {Candidate.Label}";
        public string References => $"기준 평가 실행  {Baseline.Id}\n대상 평가 실행  {Candidate.Id}";
    }

    private sealed record RunDiffRow(JsonElement Data, bool Changed, string Changes)
    {
        public string Id => Data.Text("case_id");
        public string Baseline => ResultName(Data.Field("baseline").Text("verdict", "미기록"));
        public string Candidate => ResultName(Data.Field("candidate").Text("verdict", "미기록"));
        public bool VerdictChanged => Data.Field("baseline").Text("verdict") is "PASS" or "FAIL" or "INCONCLUSIVE"
            && Data.Field("candidate").Text("verdict") is "PASS" or "FAIL" or "INCONCLUSIVE"
            && Baseline != Candidate;
    }

    private bool comparing;
    private bool filteringComparison;

    private async Task CompareRunsAsync()
    {
        if (busy || reading || comparing || client is null || !HasSelection) return;
        var selection = generation;
        var session = client;
        var path = ChangePath + "/evaluation-runs";
        var change = ChangeId;
        var tab = ReviewTabs.SelectedItem;
        bool SameChange() => selection == generation && session == client && ChangeId == change && !closing.IsCancellationRequested;
        bool Current() => SameChange() && tab == ReviewTabs.SelectedItem;

        comparing = true;
        UpdateControls();
        try
        {
            var history = await session.GetAsync(path, closing.Token);
            if (!SameChange()) return;
            var choices = history.Field("runs").Items().Select(run => new RunChoice(run)).ToList();
            if (history.Text("schema") != "evaluation_run_history_v1" || history.Field("runs").ValueKind != JsonValueKind.Array
                || choices.Any(run => !Guid.TryParseExact(run.Id, "D", out _))
                || choices.Select(run => run.Id).Distinct().Count() != choices.Count)
                throw new InvalidDataException("저장된 평가 이력을 확인할 수 없습니다. 새로고침하세요.");
            // History is newest first, even when truncated. Its head may have
            // changed in another window while this draft was open.
            if (Phase == "DRAFT" && ((choices.FirstOrDefault()?.Id ?? "") != RunId ||
                choices.Any(run => run.Summary.Number("recorded_revision") > Revision)))
            {
                draftNotice = DraftNotice.RefreshRequired;
                ClearComparison();
                if (ComparisonTab.IsSelected) RenderProof();
                StatusText.Text = "최신 평가와 화면의 평가가 다릅니다. 새로고침(F5)으로 요청을 다시 여세요.";
                return;
            }
            if (!Current()) return;
            if (choices.Count < 2) { StatusText.Text = "저장된 평가를 비교하려면 실행 두 건이 필요합니다."; return; }
            var baseline = new ComboBox { ItemsSource = choices, DisplayMemberPath = nameof(RunChoice.Label), SelectedIndex = 1 };
            var candidate = new ComboBox { ItemsSource = choices, DisplayMemberPath = nameof(RunChoice.Label), SelectedIndex = 0 };
            AutomationProperties.SetAutomationId(baseline, "BaselineRunInput");
            AutomationProperties.SetAutomationId(candidate, "CandidateRunInput");
            var description = "기준과 대상을 선택하세요. 비교해도 현재 요청의 평가와 승인 조건은 바뀌지 않습니다.";
            if (history.Flag("truncated")) description += $"\n전체 {history.Number("total_runs")}건 중 최근 {choices.Count}건만 표시합니다.";
            if (!Prompt("저장 평가 비교", description, "비교 열기", "CompareRunsConfirmButton",
                [("기준 평가", baseline), ("비교 대상", candidate)], () => baseline.SelectedIndex != candidate.SelectedIndex ? null : "서로 다른 실행을 선택하세요.")) return;
            if (!Current() || baseline.SelectedItem is not RunChoice first || candidate.SelectedItem is not RunChoice second) return;
            var result = await session.GetAsync(path + "/compare?baseline_run_id=" + Uri.EscapeDataString(first.Id)
                + "&candidate_run_id=" + Uri.EscapeDataString(second.Id), closing.Token);
            if (!Current()) return;
            var rows = ComparisonRows(result);
            var count = rows.Count(row => row.Changed);
            if (result.Text("schema") != "evaluation_comparison_v1"
                || !JsonElement.DeepEquals(first.Summary, result.Field("baseline"))
                || !JsonElement.DeepEquals(second.Summary, result.Field("candidate"))
                || result.Field("rows").ValueKind != JsonValueKind.Array
                || result.Field("changed_counts").Number("any_changed") != count)
                throw new InvalidDataException("선택한 평가와 비교 결과가 일치하지 않습니다. 실행을 다시 선택하세요.");

            var comparison = new RunComparison(first, second, rows);
            storedComparison = comparison;
            RunDiffSummary.Text = $"{comparison.Labels}\n달라진 사례  {count}건 / 전체 {rows.Count}건   ·   {ComparisonContext(result)}";
            filteringComparison = true;
            RunDiffVerdict.IsChecked = true;
            filteringComparison = false;
            SetComparisonLayout(showComparison: true);
            FilterComparison();
            if (!ComparisonTab.IsSelected) ReviewTabs.SelectedItem = ComparisonTab;
            OpenProof();
            StatusText.Text = "저장된 평가 두 건을 비교하고 있습니다. 결정 대상은 현재 요청의 최신 평가입니다.";
        }
        catch (Exception error)
        {
            // Changing tabs cancels presentation of a comparison, not an
            // integrity or access refusal for the same selected request.
            if (SameChange() && error is WorkspaceException failure &&
                (failure.Unauthorized || failure.Status == System.Net.HttpStatusCode.Conflict))
            {
                ClearChange();
                ShowError(error);
            }
            else if (Current())
            {
                ClearComparison();
                if (ComparisonTab.IsSelected) RenderProof();
                ShowError(error);
            }
        }
        finally
        {
            comparing = false;
            UpdateControls();
        }
    }

    private static string ComparisonContext(JsonElement result)
    {
        var reasons = result.Field("context_reasons").Items().Select(reason => reason.Value() switch
        {
            "INPUT_CHANGED" => "입력", "CONFIG_CHANGED" => "설정", "CASE_SET_CHANGED" => "사례 구성",
            "SOURCE_REFS_CHANGED" => "출처", "VERSION_CHANGED" => "버전", _ => "기타 평가 조건"
        }).ToList();
        var mode = result.Text("mode") switch
        {
            "SAME_CONTEXT" => "평가 조건 동일",
            "INCOMPLETE" => "미완료 사례 포함",
            _ => "평가 조건 다름"
        };
        return reasons.Count == 0 ? mode : $"{mode} ({string.Join(", ", reasons)} 변경)";
    }

    private static List<RunDiffRow> ComparisonRows(JsonElement result)
    {
        var labels = new[] { ("presence_changed", "사례 구성"), ("input_changed", "입력"),
            ("output_changed", "결과"), ("source_refs_changed", "출처"), ("result_state_changed", "판정 상태") };
        List<RunDiffRow> rows = [];
        HashSet<string> seen = new(StringComparer.Ordinal);
        foreach (var item in result.Field("rows").Items())
        {
            var flags = item.Field("changes");
            var id = item.Text("case_id");
            if (id.Length == 0 || !seen.Add(id) || labels.Any(pair => flags.Field(pair.Item1).ValueKind is not (JsonValueKind.True or JsonValueKind.False)))
                throw new InvalidDataException("비교 사례가 부족하거나 중복되었습니다. 두 평가를 다시 선택하세요.");
            var changes = labels.Where(pair => flags.Flag(pair.Item1)).Select(pair => pair.Item2).ToList();
            rows.Add(new RunDiffRow(item, changes.Count > 0, changes.Count == 0 ? "변경 없음" : string.Join(", ", changes)));
        }
        return rows;
    }

    private void ClearComparison()
    {
        storedComparison = null;
        ClearComparedDays();
        RunDiffGrid.ItemsSource = null;
        RunDiffSummary.Text = "";
        RunDiffApplied.Text = "";
        SetComparisonLayout(showComparison: false);
    }

    private void SetComparisonLayout(bool showComparison)
    {
        RunDiffPanel.Visibility = showComparison ? Visibility.Visible : Visibility.Collapsed;
        Grid.SetRow(CurrentReferences, showComparison ? 2 : 1);
        CurrentReferences.IsExpanded = !showComparison;
        ComparisonGrid.MaxHeight = showComparison ? 178 : 370;
    }

    private void FilterComparison()
    {
        if (filteringComparison || storedComparison is not { } comparison) return;
        var selected = RunDiffGrid.SelectedItem as RunDiffRow;
        var filter = RunDiffFilter.Children.OfType<RadioButton>().Single(chip => chip.IsChecked == true);
        var rows = comparison.Rows.Where(row => filter == RunDiffVerdict ? row.VerdictChanged
            : filter == RunDiffChanged ? row.Changed
            : filter != RunDiffAttention || row.Data.Field("candidate").Text("verdict") != "PASS").ToList();
        RunDiffApplied.Text = $"{filter.Content}  ·  {rows.Count}건 / 전체 {comparison.Rows.Count}건";
        filteringComparison = true;
        RunDiffGrid.ItemsSource = rows;
        RunDiffGrid.SelectedItem = rows.FirstOrDefault(row => row == selected) ?? rows.FirstOrDefault();
        filteringComparison = false;
        RunDiffEmpty.Visibility = rows.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
        RunDiffEmpty.Text = filter == RunDiffVerdict
            ? "판정이 바뀐 사례가 없습니다. 전체를 선택하면 동일한 판정도 볼 수 있습니다."
            : "조건에 맞는 사례가 없습니다. 전체를 선택하세요.";
        if (ComparisonTab.IsSelected) RenderComparisonProof(comparison);
    }

    private void RenderComparisonProof(RunComparison comparison)
    {
        ClearComparedDays();
        showingCaseEvidence = false;
        ProofTitle.Text = "판정 근거와 감사 로그";
        var audit = new StringBuilder(comparison.References);
        if (RunDiffGrid.SelectedItem is RunDiffRow row)
        {
            ProofStatus.Text = row.Id;
            var body = new StringBuilder($"{row.Baseline} → {row.Candidate}\n{(row.Changed ? "변경 항목  " : "")}{row.Changes}");
            audit.AppendLine().AppendLine($"사례  {row.Id}");
            AppendComparisonSide("기준", row.Data.Field("baseline"), body, audit);
            AppendComparisonSide("대상", row.Data.Field("candidate"), body, audit);
            ProofContent.Text = body.ToString();
            if (row.Data.Field("baseline").ValueKind == JsonValueKind.Object
                && row.Data.Field("candidate").ValueKind == JsonValueKind.Object)
                _ = ShowComparedDaysAsync(comparison, row);
        }
        else
        {
            ProofStatus.Text = "선택한 사례 없음";
            ProofContent.Text = comparison.Labels;
        }
        SetProofAudit(audit.ToString().TrimEnd());
        ApplyPaneLayout();
        if (RunDiffGrid.SelectedItem is RunDiffRow target) _ = ShowComparisonSourcesAsync(comparison, target);
    }

    private static void AppendComparisonSide(string label, JsonElement result, StringBuilder body, StringBuilder audit)
    {
        body.AppendLine().Append($"{label}  ·  ");
        if (result.ValueKind != JsonValueKind.Object)
        {
            body.Append("이 실행에 없는 사례");
            return;
        }
        var sources = result.Field("source_refs").Items().ToList();
        body.Append($"{(result.Flag("complete") ? "완료" : "미완료")}  ·  고정 출처 {sources.Count}건");
        if (result.Text("error_code") is { Length: > 0 } code) body.AppendLine().Append(Explain(code, code));
        if (result.Flag("critical_failure")) body.AppendLine().Append("중대 실패 기록");
        audit.AppendLine().AppendLine($"{label}  ·  {result.Text("resolution_status")}")
            .AppendLine($"입력 SHA-256  {result.Text("input_sha256")}")
            .AppendLine($"결과 SHA-256  {result.Text("output_sha256")}");
        foreach (var source in sources)
            audit.AppendLine($"출처  {source.Text("id")}").AppendLine(source.Text("payload_sha256"));
    }
}
