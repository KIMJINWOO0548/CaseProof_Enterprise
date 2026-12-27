using System.Globalization;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace CaseProof.Desktop;

internal sealed record CsvCase(string Id, string Days, string Dates, string Riders);
internal sealed record CsvIssue(string Location, string Code, string Guidance);
internal sealed record CsvReview(IReadOnlyList<CsvCase> Cases, IReadOnlyList<CsvIssue> Issues,
    bool Truncated, JsonElement Evaluation);

// Manual entry and CSV use the same authenticated pack, suite and snapshots.
// The CSV preview itself only returns a normalized evaluation and revision.
internal sealed record EvaluationInputs(string ChangeId, int Revision, string Pack, string Suite, JsonElement RegisteredCases)
{
    internal const string Unavailable = "등록 사례를 확인할 수 없습니다. 규칙 팩과 평가 모음의 버전·중복을 확인하세요.";
    internal const int MaxBytes = 256 * 1024;
    private static readonly string[] Scope =
        ["pack_version_id", "product_id", "workflow", "rule_key", "candidate_snapshot_id", "source_bundle_id",
         "dataset_version_id", "suite_version_id", "evaluator_version_id"];

    internal string Target => $"요청 {ChangeId[..8]}   ·   개정 {Revision}   ·   팩 {Pack}   ·   평가 모음 {Suite[..8]}";

    internal static EvaluationInputs? For(JsonElement change, JsonElement catalog)
    {
        var id = change.Text("change_id");
        var revision = change.Number("revision");
        var suite = change.Text("suite_version_id");
        var pack = change.Text("pack_version_id");
        var actor = catalog.Field("actor");
        if (change.Text("status") != "DRAFT" || revision < 1 || !catalog.Field("capabilities").Flag("synthetic")
            || change.Text("requester_id") != actor.Text("actor_id") || change.Text("tenant_id") != actor.Text("tenant_id")
            || !Guid.TryParseExact(id, "D", out _) || !Guid.TryParseExact(suite, "D", out _) || !Identifier(pack))
            return null;

        var matches = catalog.Field("presets").Items()
            .Where(item => item.Field("create_body").Text("suite_version_id") == suite
                && item.Field("create_body").Text("pack_version_id") == pack).Take(2).ToArray();
        if (matches.Length != 1 || matches[0].Text("pack_id") != pack) return null;
        var body = matches[0].Field("create_body");
        if (Scope.Any(key => body.Text(key).Length == 0 || body.Text(key) != change.Text(key))) return null;
        var cases = matches[0].Field("case_inputs");
        if (cases.ValueKind != JsonValueKind.Array || cases.GetArrayLength() is < 1 or > 1000) return null;
        var ids = new HashSet<string>(StringComparer.Ordinal);
        try
        {
            foreach (var item in cases.Items())
                if (!ids.Add(ReadCase(item).Id)) return null;
        }
        catch (InvalidDataException) { return null; }
        return new EvaluationInputs(id, revision, pack, suite, cases);
    }

    internal byte[] Template()
    {
        var csv = new StringBuilder("case_id,claim_days,case_context\r\n");
        foreach (var item in RegisteredCases.Items())
        {
            // Only registered ASCII identifiers starting with a letter or
            // digit, integer days and schema-checked JSON enter the export.
            var json = JsonSerializer.Serialize(item.Field("case_context")).Replace("\"", "\"\"");
            csv.Append(item.Text("case_id")).Append(',').Append(item.Field("claim_days").GetRawText())
                .Append(",\"").Append(json).Append("\"\r\n");
        }
        var bytes = Encoding.UTF8.GetBytes(csv.ToString());
        if (bytes.Length > MaxBytes) throw new InvalidDataException("등록 양식이 CSV 점검 한도인 256 KiB를 넘습니다.");
        return bytes;
    }

    internal CsvReview Review(JsonElement response)
    {
        var errors = response.Field("errors");
        var evaluation = response.Field("evaluation");
        if (response.Number("revision") != Revision || errors.ValueKind != JsonValueKind.Array
            || response.Field("errors_truncated").ValueKind is not (JsonValueKind.False or JsonValueKind.True))
            throw Mismatch();
        if (response.Field("ready").ValueKind == JsonValueKind.False && evaluation.ValueKind == JsonValueKind.Null
            && errors.GetArrayLength() is > 0 and <= 50)
            return new CsvReview([], errors.Items().Select(Issue).ToArray(), response.Flag("errors_truncated"), default);

        var inputs = evaluation.Field("case_inputs");
        if (!response.Flag("ready") || errors.GetArrayLength() != 0 || response.Flag("errors_truncated")
            || evaluation.Text("suite_version_id") != Suite || inputs.ValueKind != JsonValueKind.Array
            || inputs.GetArrayLength() != RegisteredCases.GetArrayLength()
            || !ExactKeys(evaluation, "suite_version_id", "case_inputs"))
            throw Mismatch();
        var expected = RegisteredCases.Items().Select(item => item.Text("case_id")).ToHashSet(StringComparer.Ordinal);
        var cases = inputs.Items().Select(item => ReadCase(item, normalized: true)).ToList();
        if (cases.Any(row => !expected.Remove(row.Id))) throw Mismatch();
        return new CsvReview(cases, [], false, evaluation);
    }

    private static bool Identifier(string id) => Regex.IsMatch(id, @"\A[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}\z");

    private static bool ExactKeys(JsonElement item, params string[] keys) =>
        item.ValueKind == JsonValueKind.Object && item.EnumerateObject().Count() == keys.Length
        && keys.All(key => item.TryGetProperty(key, out _));

    private static InvalidDataException Mismatch() =>
        new("CSV 점검 결과가 현재 요청의 개정·평가 모음 또는 등록 사례와 일치하지 않습니다. 새로고침 후 다시 점검하세요.");

    private static string Date(JsonElement field)
    {
        if (field.ValueKind == JsonValueKind.Null) return "미입력";
        if (field.ValueKind != JsonValueKind.String || !DateOnly.TryParseExact(field.GetString(), "yyyy-MM-dd",
            CultureInfo.InvariantCulture, DateTimeStyles.None, out _)) throw Mismatch();
        return field.Value();
    }

    private static CsvCase ReadCase(JsonElement item, bool normalized = false)
    {
        var id = item.Text("case_id");
        var days = item.Field("claim_days");
        var context = item.Field("case_context");
        if (!ExactKeys(item, "case_id", "claim_days", "case_context") || !Identifier(id)
            || days.ValueKind != JsonValueKind.Number || !days.TryGetInt32(out var value) || value is < 0 or > 9999
            || !ExactKeys(context, "contract_date", "incident_date", "claim_date", "consultation_date",
                "rider_context_status", "riders", "recorded_as_of"))
            throw Mismatch();
        var observed = context.Field("recorded_as_of");
        var recorded = "미입력";
        if (observed.ValueKind != JsonValueKind.Null)
        {
            if (observed.ValueKind != JsonValueKind.String || !observed.TryGetDateTimeOffset(out var instant)) throw Mismatch();
            // The preview endpoint returns UTC with six fractional digits, even for CSV input with an offset.
            if (normalized && observed.GetString() != instant.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.ffffff'Z'", CultureInfo.InvariantCulture))
                throw Mismatch();
            recorded = instant.UtcDateTime.ToString("yyyy-MM-dd HH:mm:ss.FFFFFF 'UTC'", CultureInfo.InvariantCulture);
        }
        var dates = $"계약일\u00A0{Date(context.Field("contract_date"))}   사고일\u00A0{Date(context.Field("incident_date"))}\n"
            + $"청구일\u00A0{Date(context.Field("claim_date"))}   상담일\u00A0{Date(context.Field("consultation_date"))}\n관측 기준  {recorded}";
        var riders = context.Field("riders");
        if (riders.ValueKind != JsonValueKind.Array) throw Mismatch();
        var status = context.Text("rider_context_status") switch
        {
            "UNKNOWN" => "미확인",
            "CONFIRMED" => riders.GetArrayLength() == 0 ? "특약 없음 · 확인됨" : $"확인됨 · {riders.GetArrayLength()}건",
            _ => throw Mismatch()
        };
        var details = new StringBuilder(status);
        foreach (var rider in riders.Items())
        {
            var evidence = rider.Field("confirmation_evidence_id");
            if (!ExactKeys(rider, "code", "enrolled_from", "enrolled_to", "confirmation_evidence_id")
                || !Identifier(rider.Text("code"))
                || (evidence.ValueKind != JsonValueKind.Null && !Regex.IsMatch(rider.Text("confirmation_evidence_id"),
                    @"\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\z")))
                throw Mismatch();
            var start = rider.Field("enrolled_from");
            var end = rider.Field("enrolled_to");
            var from = Date(start);
            var until = Date(end);
            if (start.ValueKind != JsonValueKind.Null && end.ValueKind != JsonValueKind.Null &&
                string.CompareOrdinal(from, until) >= 0) throw Mismatch();
            details.Append($"\n{rider.Text("code")}\n가입  {from}\n종료  {until}");
            details.Append(evidence.ValueKind == JsonValueKind.Null ? "\n확인 근거 미입력" : $"\n확인 근거  {evidence.Value()}");
        }
        return new CsvCase(id, $"{value}일", dates, details.ToString());
    }

    private static CsvIssue Issue(JsonElement error)
    {
        var line = error.Number("row");
        var location = line > 0 ? $"{line}행" : "파일 전체";
        var column = error.Text("column");
        if (column is "claim_days" or "case_id" or "case_context") location += $" · {column}";
        var code = error.Text("code");
        var guidance = code switch
        {
            "INVALID_UTF8" => "파일 인코딩을 UTF-8로 바꿔 다시 저장하세요.",
            "INVALID_CSV" => "쉼표와 큰따옴표가 올바르게 짝을 이루는지 확인하세요.",
            "INVALID_HEADER" => "첫 행을 case_id,claim_days,case_context 순서로 작성하세요.",
            "TOO_MANY_ROWS" => "머리글을 제외하고 사례를 1,000건 이하로 줄이세요.",
            "INVALID_COLUMN_COUNT" => "열을 3개로 맞추고 조건 JSON을 큰따옴표로 감싸세요.",
            "INVALID_CASE_ID" => "양식에서 사례 ID를 그대로 복사하세요.",
            "UNKNOWN_CASE_ID" => "현재 모음에 없는 사례입니다. 양식의 ID와 대조하세요.",
            "DUPLICATE_CASE_ID" => "한 사례에 한 행만 남기세요.",
            "MISSING_CASE_ID" when Identifier(error.Text("case_id")) => $"누락된 사례 {error.Text("case_id")}의 행을 추가하세요.",
            "INVALID_INTEGER" or "INVALID_CLAIM_DAYS" => "답변 일수를 0부터 9999까지의 정수로 입력하세요.",
            "INVALID_CONTEXT" => "조건 JSON의 날짜·특약 항목과 큰따옴표를 양식과 대조하세요.",
            _ => throw Mismatch()
        };
        return new CsvIssue(location, code, guidance);
    }
}
