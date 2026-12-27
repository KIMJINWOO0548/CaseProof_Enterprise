using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Windows.Controls;

namespace CaseProof.Desktop;

public partial class MainWindow
{
    private sealed record CaseFinding(string Summary, int? FirstDays, int? SecondDays, string Difference, string Notice,
        string FirstLabel = "평가 결과 일수", string SecondLabel = "조항 기준")
    {
        public bool HasDays => FirstDays is not null;
        public int Scale => Math.Max(1, Math.Max(FirstDays ?? 0, SecondDays ?? 0));
    }

    private sealed record EvidenceSection(Dictionary<string, JsonElement> Cases, string Notice = "", bool RetryOnSelection = false);
    private EvidenceSection coverage = new([]);
    private EvidenceSection days = new([]);

    private async Task<EvidenceSection> ReadCaseEvidenceAsync(WorkspaceClient session, string path,
        JsonElement run, string name, Func<JsonElement, JsonElement, Dictionary<string, JsonElement>?> validate)
    {
        if (run.ValueKind == JsonValueKind.Null) return new([]);

        try
        {
            var report = await session.GetAsync(path, closing.Token);
            if (report.Text("run_id") == run.Text("id") && report.Text("availability") == "UNAVAILABLE")
                return new([], $"이 평가에 보관된 {name}가 없습니다.");
            return validate(run, report) is { } verified
                ? new(verified) : new([], $"저장된 평가와 {name}가 일치하지 않습니다. 새로고침하세요.", RetryOnSelection: true);
        }
        catch (WorkspaceException error) when (error.Status == HttpStatusCode.NotFound)
        {
            return new([], $"서버에서 이 평가의 {name}를 제공하지 않습니다.");
        }
        catch (WorkspaceException error) when (!error.Unauthorized && error.Status != HttpStatusCode.Conflict)
        {
            return new([], Explain(error.Code, $"{name}를 불러오지 못했습니다. 새로고침하세요."), RetryOnSelection: true);
        }
        catch (Exception error) when (error is HttpRequestException or JsonException)
        {
            return new([], $"{name}를 읽을 수 없습니다. 연결을 확인하고 새로고침하세요.", RetryOnSelection: true);
        }
        catch (TaskCanceledException) when (!closing.IsCancellationRequested)
        {
            return new([], $"{name} 응답 시간이 지났습니다. 새로고침하세요.", RetryOnSelection: true);
        }
    }

    private CaseFinding DescribeResult(JsonElement result)
    {
        days.Cases.TryGetValue(result.Text("case_id"), out var item);
        if (item.Text("status") == "AVAILABLE")
        {
            var delta = item.Number("delta_days");
            var summary = delta switch
            {
                > 0 => $"기준보다 {delta}일 깁니다.",
                < 0 => $"기준보다 {-delta}일 짧습니다.",
                _ => "조항의 기준 일수와 일치합니다."
            };
            return new(summary, item.Number("actual_days"), item.Number("expected_days"), $"{delta:+0;-0;0}일", "");
        }
        var fallback = result.Text("verdict") switch
        {
            "FAIL" => "평가 결과가 조항의 기준과 다릅니다.",
            "PASS" => "평가 결과가 조항의 기준과 일치합니다.",
            _ => Explain(result.Text("error_code"), "평가를 완료하지 못해 판정을 보류했습니다.")
        };
        var notice = item.Text("status") == "NOT_RECORDED" ? "이 평가에는 일수가 기록되지 않았습니다." : days.Notice;
        return new(fallback, null, null, "—", notice);
    }

    private CaseRow CreateCaseRow(JsonElement data)
    {
        var id = data.Text("case_id");
        var code = data.Text("verdict");
        coverage.Cases.TryGetValue(id, out var detail);
        var rule = detail.Text("selected_rule_id");
        var candidate = detail.Field("candidates").Items()
            .FirstOrDefault(item => rule.Length > 0 && item.Text("rule_id") == rule && item.Flag("eligible"));
        var clause = candidate.Text("clause_id");
        var source = clause.Length > 0
            ? $"{clause} / {candidate.Text("policy_version", "버전 없음")}"
            : detail.ValueKind == JsonValueKind.Object ? "미확정" : "조항 조회 불가";
        return new CaseRow(id, code, ResultName(code), source, detail.Text("basis_date", "미기록"), data, detail, DescribeResult(data));
    }

    private void FilterCases(bool initial = false, string? previousCase = null)
    {
        var filter = (CaseFilterInput.SelectedItem as ComboBoxItem)?.Tag?.ToString();
        var visible = caseRows.Where(row => filter switch
        {
            "ATTENTION" => row.OutcomeCode != "PASS",
            "PASS" => row.OutcomeCode == "PASS",
            _ => true
        }).ToList();
        var keep = previousCase ?? (EvaluationGrid.SelectedItem as CaseRow)?.Id;
        var selectedCase = visible.FirstOrDefault(row => row.Id == keep);
        if (initial && selectedCase is null && Phase is not ("APPROVED_FOR_DEMO" or "REJECTED"))
            selectedCase = visible.FirstOrDefault();

        updatingCases = true;
        EvaluationGrid.ItemsSource = visible;
        EvaluationGrid.SelectedItem = selectedCase;
        updatingCases = false;

        CaseFilterSummary.Text = caseRows.Count == 0
            ? "평가 실행 없음"
            : $"표시 {visible.Count}건 / 전체 {caseRows.Count}건";
        if (HasSelection)
        {
            if (EvaluationTab.IsSelected && selectedCase is not null) RenderSelectedCase(open: false);
            else if (initial && (Phase == "REJECTED" || filter is not ("ATTENTION" or "PASS"))) RenderProof();
            else if (EvaluationTab.IsSelected) RenderSelectedCase(open: false);
        }
        UpdateCaseNavigation();
    }

    private CaseRow? NextAttentionCase()
    {
        var nextIndex = EvaluationGrid.SelectedIndex + 1;
        return EvaluationGrid.Items.OfType<CaseRow>().Skip(nextIndex)
            .FirstOrDefault(row => row.OutcomeCode != "PASS");
    }

    private void UpdateCaseNavigation()
    {
        CaseFilterInput.IsEnabled = !busy && !reading && caseRows.Count > 0;
        NextCaseButton.IsEnabled = !busy && !reading && NextAttentionCase() is not null;
    }

    private void RenderSelectedCase(bool open)
    {
        if (EvaluationGrid.SelectedItem is not CaseRow row)
        {
            showingCaseEvidence = false;
            EvaluationGrid.Tag = "";
            ProofTitle.Text = "사례 근거";
            ProofStatus.Text = "선택한 사례 없음";
            ProofContent.Text = EvaluationGrid.Items.Count == 0
                ? "이 필터에서 표시할 사례 근거가 없습니다."
                : "검증 사례를 선택하면 해당 근거를 표시합니다.";
            SetProofAudit(null);
            ApplyPaneLayout();
            return;
        }

        showingCaseEvidence = true;
        var output = new StringBuilder();
        var audit = new StringBuilder().AppendLine($"평가 실행  {RunId}").AppendLine($"사례  {row.Id}")
            .AppendLine($"평가 개정  {execution.Number("recorded_revision")}");
        var error = row.Data.Text("error_code");
        if (error.Length > 0) audit.AppendLine($"평가 오류  {error}");
        if (row.Coverage.ValueKind == JsonValueKind.Object)
        {
            var rule = row.Coverage.Text("selected_rule_id");
            output.AppendLine($"조항 · 버전  {row.Source}")
                .AppendLine($"업무 기준일  {row.BasisDate}")
                .AppendLine($"관측 기준  {DisplayUtc(row.Coverage.Text("recorded_as_of", "미기록"))}")
                .AppendLine($"적용 규칙  {(rule.Length > 0 ? rule : "미확정")}")
                .AppendLine($"평가 당시 조항  {(rule.Length > 0 ? "적격" : "미확정")}");
            foreach (var candidate in row.Coverage.Field("candidates").Items())
            {
                audit.AppendLine($"근거 후보  {candidate.Text("clause_id")} / {candidate.Text("policy_version")}")
                    .AppendLine($"  규칙  {candidate.Text("rule_id")} · 출처  {candidate.Text("source_id")}")
                    .AppendLine($"  {(candidate.Flag("eligible") ? "적격" : "제외")}  {string.Join(", ", candidate.Field("reason_codes").Items().Select(code => code.Value()))}");
            }
            foreach (var reason in row.Coverage.Field("reason_codes").Items())
                audit.AppendLine($"조항 선택 사유  {reason.Value()}");
        }
        else
        {
            output.AppendLine(coverage.Notice);
        }
        output.AppendLine($"현재 요청의 출처  {ResultName(review.Text("current_approval_eligibility"))}");
        if (row.Finding.Notice.Length > 0) output.AppendLine(row.Finding.Notice);
        output.Append($"평가 실행  {ShortId(RunId)}");

        foreach (var source in row.Data.Field("source_refs").Items())
            audit.AppendLine($"고정 출처  {source.Text("id")}").AppendLine(source.Text("payload_sha256"));
        foreach (var key in new[] { "input_sha256", "output_sha256" })
        {
            var value = row.Data.Field(key).Value();
            if (value.Length > 0) audit.AppendLine($"{key}  {value}");
        }

        ProofTitle.Text = "평가 사례 근거";
        SelectedOutcome.Text = row.Outcome;
        SelectedOutcome.Tag = row.OutcomeCode;
        ProofStatus.Text = $"{row.Id}  ·  {row.Outcome}";
        ProofContent.Text = output.ToString();
        SetProofAudit(audit.ToString().TrimEnd());
        if (open) OpenProof();
        else ApplyPaneLayout();
    }
}
