using System.Text.Json;
using System.Windows.Controls;

namespace CaseProof.Desktop;

public partial class MainWindow
{
    private sealed record ComparedDays(CaseFinding Finding, string Context)
    {
        public string OutcomeCode => "COMPARISON";
    }

    private int daySelection;

    private void ClearComparedDays()
    {
        daySelection++;
        RunDiffProof.Text = "";
        RunDiffProof.Visibility = System.Windows.Visibility.Collapsed;
        RunDiffGrid.RowDetailsVisibilityMode = DataGridRowDetailsVisibilityMode.Collapsed;
        RunDiffGrid.Tag = null;
    }

    private async Task ShowComparedDaysAsync(RunComparison comparison, RunDiffRow row)
    {
        if (client is not { } session) return;
        var selection = daySelection;
        bool Current() => selection == daySelection && ReferenceEquals(storedComparison, comparison)
            && client == session && ComparisonTab.IsSelected && ReferenceEquals(RunDiffGrid.SelectedItem, row)
            && !closing.IsCancellationRequested;

        Task<EvidenceSection> Read(RunChoice run, string side)
        {
            // A report covers every case in one saved run. Share the in-flight
            // read across case and filter changes, only within this comparison.
            if (!comparison.DayReads.TryGetValue(run.Id, out var task) || task.IsFaulted || task.IsCanceled
                || task.IsCompletedSuccessfully && task.Result.RetryOnSelection)
            {
                task = ReadComparisonSideAsync(session, comparison, run, side);
                comparison.DayReads[run.Id] = task;
            }
            return task;
        }

        try
        {
            var first = Read(comparison.Baseline, "baseline");
            var second = Read(comparison.Candidate, "candidate");
            await Task.WhenAll(first, second);
            if (!Current()) return;
            var before = first.Result.Cases.GetValueOrDefault(row.Id);
            var after = second.Result.Cases.GetValueOrDefault(row.Id);
            if (before.Text("status") == "AVAILABLE" && after.Text("status") == "AVAILABLE")
            {
                var left = before.Number("actual_days");
                var right = after.Number("actual_days");
                var expected = before.Number("expected_days");
                var other = after.Number("expected_days");
                var context = expected == other ? $"두 평가의 조항 기준  {expected}일" : $"조항 기준  {expected}일 → {other}일";
                RunDiffGrid.Tag = new ComparedDays(new CaseFinding($"평가 결과 일수  ·  {left}일 → {right}일",
                    left, right, "", "", "기준 평가", "대상 평가"), context);
            }
            else
            {
                var message = new[] { first.Result.Notice, second.Result.Notice }.FirstOrDefault(text => text.Length > 0)
                    ?? (before.Text("status") == "INCONCLUSIVE" || after.Text("status") == "INCONCLUSIVE"
                        ? "판정을 확정하지 못한 사례가 있습니다." : "두 평가 모두에 기록된 일수가 필요합니다.");
                RunDiffGrid.Tag = new ComparedDays(new CaseFinding("일수 비교 불가", null, null, "", ""), message);
            }
            RunDiffGrid.RowDetailsVisibilityMode = DataGridRowDetailsVisibilityMode.VisibleWhenSelected;
        }
        catch (Exception error)
        {
            if (Current()) ShowError(error);
        }
    }

    private async Task<EvidenceSection> ReadComparisonSideAsync(WorkspaceClient session, RunComparison comparison, RunChoice choice, string side)
    {
        var cases = comparison.Rows.Where(row => row.Data.Field(side).ValueKind == JsonValueKind.Object)
            .ToDictionary(row => row.Id, row => row.Data.Field(side), StringComparer.Ordinal);
        if (RunId == choice.Id && days.Cases.Count == cases.Count
            && choice.Summary.Text("run_input_sha256") == execution.Text("run_input_sha256")
            && choice.Summary.Number("recorded_revision") == execution.Number("recorded_revision")
            && cases.All(pair => StoredEvaluation.MatchesDays(pair.Value, days.Cases.GetValueOrDefault(pair.Key))))
            return days;
        try
        {
            return await ReadCaseEvidenceAsync(session, $"{ChangePath}/evaluation-runs/{choice.Id}/day-comparison",
                choice.Summary, "일수 비교", (run, report) => StoredEvaluation.MatchDays(run, report, cases));
        }
        catch (WorkspaceException error) when (error.Unauthorized || error.Status == System.Net.HttpStatusCode.Conflict)
        {
            // Withdraw the active request immediately, even if the other GET is pending.
            if (session == client && ReferenceEquals(storedComparison, comparison))
            {
                ClearChange();
                ShowError(error);
            }
            return new([]);
        }
    }
}
