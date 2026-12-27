using System.IO;
using System.Net;
using System.Text.Json;
using Microsoft.Win32;

namespace CaseProof.Desktop;

public partial class MainWindow
{
    private const string CsvFilter = "UTF-8 합성 사례 CSV (*.csv)|*.csv";

    private void ExportCsv()
    {
        if (!ExportCsvButton.IsEnabled || client is not { } session || registeredInputs is not { } target) return;
        try
        {
            var bytes = target.Template();
            var dialog = new SaveFileDialog
            {
                Title = "합성 CSV 양식 저장 · 새 파일 이름 지정", Filter = CsvFilter,
                AddExtension = true, DefaultExt = ".csv", OverwritePrompt = false, AddToRecent = false
            };
            if (dialog.ShowDialog(this) != true || !CurrentInputs(session, target)) return;
            if (!Path.GetExtension(dialog.FileName).Equals(".csv", StringComparison.OrdinalIgnoreCase))
            {
                StatusText.Text = "파일 이름의 확장자를 .csv로 지정하세요.";
                return;
            }
            // CreateNew also refuses a file created after the dialog closed.
            using (var file = new FileStream(dialog.FileName, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                file.Write(bytes);
            StatusText.Text = $"등록된 합성 사례 {target.RegisteredCases.GetArrayLength()}건을 새 CSV 양식에 저장했습니다.";
        }
        catch (InvalidDataException error) { ShowError(error); }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or ArgumentException)
        {
            StatusText.Text = "새 파일을 만들지 못했습니다. 기존 파일은 덮어쓰지 않습니다. 다른 이름이나 폴더를 선택하세요.";
        }
    }

    private async Task PreviewCsvAsync()
    {
        if (!PreviewCsvButton.IsEnabled || client is not { } session || registeredInputs is not { } target) return;
        var chooser = new OpenFileDialog
        {
            Title = "합성 사례 CSV 선택 · 256 KiB 이하", Filter = CsvFilter,
            CheckFileExists = true, Multiselect = false, AddToRecent = false
        };
        if (chooser.ShowDialog(this) != true || !CurrentInputs(session, target)) return;

        // Until a new evaluation or explicit reload, the old PASS belongs
        // to different inputs and must not be offered as this file's result.
        draftNotice = DraftNotice.UnrecordedCsv;
        SetBusy(true);
        StatusText.Text = "합성 CSV를 점검하고 있습니다. 아직 평가를 실행하지 않았습니다.";
        JsonElement evaluation = default;
        try
        {
            byte[] contents;
            using (var file = new FileStream(chooser.FileName, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (file.Length > EvaluationInputs.MaxBytes) throw new InvalidDataException("256 KiB 이하의 합성 사례 CSV를 선택하세요.");
                contents = new byte[file.Length];
                await file.ReadExactlyAsync(contents, closing.Token);
            }
            if (!CurrentInputs(session, target)) return;
            var response = await session.PreviewCsvAsync(target.ChangeId, target.Revision, contents, closing.Token);
            if (!CurrentInputs(session, target)) return;
            if (response.Number("revision") != target.Revision) draftNotice = DraftNotice.RefreshRequired;
            var review = target.Review(response);
            var dialog = new CsvReviewWindow(this, target, review);
            var confirmed = dialog.ShowDialog() == true;
            if (confirmed && review.Issues.Count == 0) evaluation = review.Evaluation;
            else StatusText.Text = review.Issues.Count == 0
                ? "미리보기를 취소했습니다. CSV 입력으로 평가를 실행하지 않았습니다."
                : "CSV의 오류를 수정한 뒤 파일을 다시 선택하세요.";
        }
        catch (WorkspaceException error)
        {
            if (error.Code == "STALE_REVISION") draftNotice = DraftNotice.RefreshRequired;
            else if (error.Status is HttpStatusCode.Conflict or HttpStatusCode.NotFound) ClearChange();
            ShowError(error);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            StatusText.Text = "CSV를 읽을 수 없습니다. 파일이 열려 있는지, 읽기 권한이 있는지 확인하세요.";
        }
        catch (Exception error) { ShowError(error); }
        finally
        {
            SetBusy(false);
            if (CurrentInputs(session, target)) PreviewCsvButton.Focus();
        }
        if (evaluation.ValueKind == JsonValueKind.Object && CurrentInputs(session, target))
            await MutateAsync(ChangePath + "/evaluation-runs", evaluation, target.Revision);
    }
}
