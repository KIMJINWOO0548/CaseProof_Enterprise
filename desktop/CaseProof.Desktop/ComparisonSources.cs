using System.IO;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Windows;

namespace CaseProof.Desktop;

public partial class MainWindow
{
    private sealed record ComparisonSources(EvidenceSection Before, EvidenceSection After, JsonElement References);

    private async Task ShowComparisonSourcesAsync(RunComparison comparison, RunDiffRow row)
    {
        if (client is not { } session) return;
        var selection = daySelection;
        bool Current() => daySelection == selection && session == client && !closing.IsCancellationRequested
            && ReferenceEquals(storedComparison, comparison) && ComparisonTab.IsSelected
            && ReferenceEquals(RunDiffGrid.SelectedItem, row);
        RunDiffProof.Visibility = Visibility.Visible;
        RunDiffProof.Text = "근거 조항과 감사 로그를 확인하고 있습니다…";
        try
        {
            // Coalesce in-flight reads. A later user selection can recover from a failed read.
            if (comparison.Sources is { IsCompleted: true } old &&
                (!old.IsCompletedSuccessfully || old.Result.Before.RetryOnSelection || old.Result.After.RetryOnSelection))
                comparison.Sources = null;
            var sources = await (comparison.Sources ??= ReadComparisonSourcesAsync(session, comparison));
            if (!Current()) return;
            var refs = sources.References;
            var audit = new StringBuilder(ProofAuditContent.Text);
            string Clause(EvidenceSection report, string side)
            {
                if (row.Data.Field(side).ValueKind != JsonValueKind.Object) return "이 평가에 없는 사례";
                if (!report.Cases.TryGetValue(row.Id, out var item)) return report.Notice;
                var rule = item.Text("selected_rule_id");
                if (rule.Length == 0) return "확정된 조항 없음";
                var winner = item.Field("candidates").Items().First(c => c.Text("rule_id") == rule && c.Flag("eligible"));
                return $"{winner.Text("clause_id")} · {winner.Text("policy_version")} · {item.Text("basis_date", "기준일 미기록")}";
            }
            string Event(string label, RunChoice run)
            {
                var revision = run.Summary.Number("recorded_revision");
                // The verified revision, transition and event arrays share one entry per revision.
                var revisions = refs.Field("change_revision_refs").Items().ToArray();
                var events = refs.Field("audit_event_refs").Items().ToArray();
                var transitions = refs.Field("transition_refs").Items().ToArray();
                var digest = run.Summary.Text("payload_sha256");
                if (revision < 1 || revision > revisions.Length || events.Length != revisions.Length ||
                    transitions.Length != revisions.Length || revisions[revision - 1].Text("change_id") != ChangeId ||
                    revisions[revision - 1].Number("revision") != revision || digest.Length != 64 ||
                    !refs.Field("run_refs").Items().Any(r => r.Text("id") == run.Id && r.Text("payload_sha256") == digest))
                    return $"{label} · 감사 기록 확인 불가";
                var entry = events[revision - 1];
                var transition = transitions[revision - 1];
                if (entry.Text("id").Length == 0 || transition.Text("id").Length == 0 || entry.Text("payload_sha256").Length != 64)
                    return $"{label} · 감사 기록 확인 불가";
                audit.AppendLine().AppendLine().AppendLine($"{label} · 개정 {revision}")
                    .AppendLine($"전이  {transition.Text("id")}")
                    .AppendLine($"감사 이벤트  {entry.Text("id")}").Append(entry.Text("payload_sha256"));
                return $"{label} · 개정 {revision} · 평가 저장\n{DisplayUtc(run.Summary.Text("created_at"))}  ·  {ShortId(entry.Text("id"))}";
            }
            RunDiffProof.Text = $"근거 조항 · 버전 · 업무 기준일\n기준  {Clause(sources.Before, "baseline")}\n대상  {Clause(sources.After, "candidate")}"
                + $"\n\n감사 로그 · 평가 실행\n{Event("기준", comparison.Baseline)}\n{Event("대상", comparison.Candidate)}";
            ProofAuditContent.Text = audit.ToString();
        }
        catch (Exception error)
        {
            if (!Current()) return;
            RunDiffProof.Text = "근거를 확인할 수 없습니다. 두 실행을 다시 선택하세요.";
            ShowError(error);
        }
    }

    private async Task<ComparisonSources> ReadComparisonSourcesAsync(WorkspaceClient session, RunComparison comparison)
    {
        var path = ChangePath;
        async Task<EvidenceSection> Read(RunChoice run, string side)
        {
            var results = comparison.Rows.Where(item => item.Data.Field(side).ValueKind == JsonValueKind.Object)
                .ToDictionary(item => item.Id, item => item.Data.Field(side), StringComparer.Ordinal);
            return await ReadCaseEvidenceAsync(session, $"{path}/evaluation-runs/{run.Id}/coverage", run.Summary,
                "조항 근거", (summary, report) => StoredEvaluation.MatchCoverage(summary, report, results));
        }
        try
        {
            var evidence = await session.GetAsync(path + "/evidence", closing.Token);
            if (evidence.Text("historical_integrity") != "VALID")
                throw new InvalidDataException("감사 기록의 무결성을 확인할 수 없습니다. 요청을 새로고침하세요.");
            if (session != client || !ReferenceEquals(storedComparison, comparison)) throw new OperationCanceledException();
            var refs = evidence.Field("immutable_refs");
            var latest = refs.Field("change_revision_refs").Items().LastOrDefault();
            if (Phase == "DRAFT" && latest.Text("change_id") == ChangeId && latest.Number("revision") > Revision)
            {
                draftNotice = DraftNotice.RefreshRequired;
                UpdateControls();
            }
            var before = Read(comparison.Baseline, "baseline");
            var after = Read(comparison.Candidate, "candidate");
            await Task.WhenAll(before, after);
            return new(before.Result, after.Result, refs);
        }
        catch (Exception error) when (error is InvalidDataException or WorkspaceException { Unauthorized: true }
            or WorkspaceException { Status: HttpStatusCode.Conflict })
        {
            if (session == client && ReferenceEquals(storedComparison, comparison))
            {
                ClearChange();
                ShowError(error);
            }
            throw;
        }
    }
}
