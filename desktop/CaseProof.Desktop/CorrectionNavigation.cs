using System.Text.Json;
using System.Windows;

namespace CaseProof.Desktop;

public partial class MainWindow
{
    // The list projection has no child links. Remember only visited corrections
    // in this signed-in session and authorize every open through LoadChangeAsync.
    private readonly Dictionary<string, string> visitedCorrections = new(StringComparer.Ordinal);

    private string OriginalId => selected.Text("parent_relation") == "CORRECTS_REJECTED"
        ? selected.Text("parent_change_id") : "";

    private string RejectionContext()
    {
        var notes = review.Field("decisions").Items().Where(note => note.Text("decision") == "REJECT"
            && note.Number("input_revision") == Revision - 1 && note.Number("output_revision") == Revision).Take(2).ToList();
        if (notes.Count != 1 || notes[0].Text("stage") is not ("DOMAIN" or "RELEASE") || notes[0].Text("reason").Length == 0)
            return "현재 개정의 반려 사유를 확인할 수 없습니다.";
        var note = notes[0];
        var stage = note.Text("stage") == "DOMAIN" ? "현업 검토" : "최종 검토";
        return $"{stage} 반려  ·  {note.Text("actor_id")}\n{DisplayUtc(note.Text("occurred_at"))}\n반려 사유  {note.Text("reason")}";
    }

    private void RenderCorrectionLinks()
    {
        var parent = OriginalId;
        var hasParent = Guid.TryParseExact(parent, "D", out _) && parent != ChangeId;
        if (hasParent) visitedCorrections[parent] = ChangeId;
        var child = visitedCorrections.GetValueOrDefault(ChangeId, "");
        var hasChild = Phase == "REJECTED" && child.Length != 0 && queue.Any(item => item.Id == child);
        OpenOriginalButton.Content = hasParent ? $"반려 원본 보기  ·  {ShortId(parent)}" : "";
        OpenOriginalButton.Visibility = hasParent ? Visibility.Visible : Visibility.Collapsed;
        OpenCorrectionButton.Content = hasChild ? $"최근 본 수정본  ·  {ShortId(child)}" : "";
        OpenCorrectionButton.Visibility = hasChild ? Visibility.Visible : Visibility.Collapsed;
        CorrectionLinks.Visibility = hasParent || hasChild ? Visibility.Visible : Visibility.Collapsed;
    }

    private async Task OpenLinkedRequestAsync(string id)
    {
        if (busy || reading || id.Length == 0) return;
        if (await LoadChangeAsync(id))
        {
            OpenProof();
            ReviewTabs.Focus();
        }
    }

    private void RevealQueueSelection()
    {
        if (busy || reading || !HasSelection) return;
        var row = queue.FirstOrDefault(item => item.Id == ChangeId);
        if (row is null) return;
        if (FilterInput.SelectedValue is string status && status.Length > 0 && status != row.StatusCode)
            FilterInput.SelectedIndex = 0;
        if (!QueueList.Items.Contains(row)) SearchInput.Clear();
        if (!QueuePane.IsVisible) ToggleQueue();
        SyncQueueSelection();
        QueueList.ScrollIntoView(row);
        QueueList.Focus();
    }
}
