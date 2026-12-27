using System.Text.Json;

namespace CaseProof.Desktop;

// Bind independent GETs to the saved execution, never to the current change
// revision. Submission and decisions legitimately advance the latter.
internal static class StoredEvaluation
{
    private static readonly string[] SnapshotIds =
        ["candidate_snapshot_id", "source_bundle_id", "dataset_version_id", "suite_version_id", "evaluator_version_id"];

    private static bool SameText(JsonElement left, JsonElement right, params string[] keys) =>
        keys.All(key => left.Text(key).Length > 0 && left.Text(key) == right.Text(key));

    internal static bool MatchesReview(JsonElement snapshot, JsonElement review, JsonElement run)
    {
        var evaluation = review.Field("evaluation");
        if (!SameText(snapshot, review, "status")) return false;
        if (run.ValueKind == JsonValueKind.Null)
            return evaluation.ValueKind == JsonValueKind.Null && snapshot.Field("active_run_id").ValueKind == JsonValueKind.Null;

        var id = run.Text("id");
        var revision = run.Number("recorded_revision");
        return Guid.TryParseExact(id, "D", out _) && id == snapshot.Text("active_run_id") && id == evaluation.Text("run_id")
            && revision > 0 && revision <= snapshot.Number("revision") && revision == evaluation.Number("recorded_revision")
            && SameText(run, evaluation, "run_config_sha256", "completion", "gate_summary")
            && SameText(run, snapshot, "change_id", "tenant_id") && SameText(run, snapshot, SnapshotIds)
            && Index(run.Field("case_results")) is not null;
    }

    private static Dictionary<string, JsonElement>? Index(JsonElement cases)
    {
        if (cases.ValueKind != JsonValueKind.Array) return null;
        Dictionary<string, JsonElement> rows = new(StringComparer.Ordinal);
        foreach (var item in cases.Items())
        {
            var id = item.Text("case_id");
            if (id.Length == 0 || !rows.TryAdd(id, item)) return null;
        }
        return rows;
    }

    private static Dictionary<string, JsonElement>? MatchCases(JsonElement run, JsonElement report,
        Func<JsonElement, JsonElement, bool> matches, IReadOnlyDictionary<string, JsonElement>? results = null)
    {
        if (report.Text("run_id") != run.Text("id") || report.Number("recorded_revision") != run.Number("recorded_revision")
            || !SameText(report, run, "run_input_sha256")) return null;

        var cases = Index(report.Field("cases"));
        results ??= Index(run.Field("case_results"));
        if (cases is null || results is null || cases.Count != results.Count) return null;
        foreach (var (id, result) in results)
            if (!cases.TryGetValue(id, out var item) || !matches(result, item)) return null;
        return cases;
    }

    internal static Dictionary<string, JsonElement>? MatchCoverage(JsonElement run, JsonElement report) =>
        MatchCoverage(run, report, null);

    internal static Dictionary<string, JsonElement>? MatchCoverage(JsonElement run, JsonElement report,
        IReadOnlyDictionary<string, JsonElement>? results)
    {
        if (report.Number("version") != 1 || report.Text("availability") != "AVAILABLE"
            || !SameText(report, run, SnapshotIds) || report.Field("clauses").ValueKind != JsonValueKind.Array
            || report.Number("case_count") != (results?.Count ?? run.Field("case_results").GetArrayLength())) return null;

        Dictionary<string, JsonElement> clauses = new(StringComparer.Ordinal);
        foreach (var clause in report.Field("clauses").Items())
            if (!clauses.TryAdd(clause.Text("rule_id"), clause)) return null;
        return MatchCases(run, report, (result, item) =>
        {
            if (!SameText(result, item, "verdict") || result.Field("complete").ValueKind != item.Field("complete").ValueKind
                || result.Field("error_code").ValueKind != item.Field("error_code").ValueKind
                || result.Text("error_code") != item.Text("error_code")
                || item.Field("candidates").ValueKind != JsonValueKind.Array) return false;
            var selected = item.Text("selected_rule_id");
            var resolved = item.Field("reason_codes").Items().Any(reason => reason.Value() == "APPROVED_RULE_SELECTED");
            if (selected.Length == 0)
                return !resolved && item.Field("selected_rule_id").ValueKind == JsonValueKind.Null && !item.Flag("complete");
            if (!resolved || !clauses.TryGetValue(selected, out var clause)) return false;

            var winners = item.Field("candidates").Items()
                .Where(candidate => candidate.Text("rule_id") == selected || candidate.Flag("eligible")).Take(2).ToArray();
            return winners.Length == 1 && winners[0].Flag("eligible") && winners[0].Text("rule_id") == selected
                && SameText(winners[0], clause, "clause_id", "policy_version")
                && (!item.Flag("complete") || clause.Field("case_ids").Items().Any(id => id.Value() == item.Text("case_id")));
        }, results);
    }

    internal static Dictionary<string, JsonElement>? MatchDays(JsonElement run, JsonElement report,
        IReadOnlyDictionary<string, JsonElement>? results = null)
    {
        if (report.Text("schema") != "evaluation_day_comparison_v1") return null;
        return MatchCases(run, report, MatchesDays, results);
    }

    internal static bool MatchesDays(JsonElement result, JsonElement item)
    {
        var actual = item.Field("actual_days");
        var expected = item.Field("expected_days");
        var delta = item.Field("delta_days");
        var status = item.Text("status");
        if (status is "NOT_RECORDED" or "INCONCLUSIVE")
            return (status == "NOT_RECORDED" || result.Text("verdict") == "INCONCLUSIVE")
                && actual.ValueKind == JsonValueKind.Null && expected.ValueKind == JsonValueKind.Null
                && delta.ValueKind == JsonValueKind.Null;

        // Missing, fractional and overflow values must not turn into zero.
        return status == "AVAILABLE" && result.Flag("complete")
            && actual.ValueKind == JsonValueKind.Number && actual.TryGetInt32(out var value) && value is >= 0 and <= 9999
            && expected.ValueKind == JsonValueKind.Number && expected.TryGetInt32(out var basis) && basis is >= 0 and <= 9999
            && delta.ValueKind == JsonValueKind.Number && delta.TryGetInt32(out var difference)
            && difference == value - basis && result.Text("verdict") == (difference == 0 ? "PASS" : "FAIL");
    }
}
