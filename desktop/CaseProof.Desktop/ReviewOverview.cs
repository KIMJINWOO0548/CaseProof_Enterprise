using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace CaseProof.Desktop;

public partial class MainWindow
{
    private sealed record StageRow(string Code, string Label, string CountId, string ButtonId,
        int Count, double Fraction, Brush Color);

    // Summaries always describe the complete authorized queue, even when the list is filtered.
    private void PopulateOverview()
    {
        StageRow Stage(string code, string name, string brush)
        {
            var count = queue.Count(row => row.StatusCode == code);
            return new StageRow(code, PhaseName(code), name + "Count", "Show" + name + "s",
                count, queue.Count == 0 ? 0 : (double)count / queue.Count, (Brush)FindResource(brush));
        }

        StageRows.ItemsSource = new[]
        {
            Stage("DRAFT", "Draft", "BlueBrush"),
            Stage("PENDING_DOMAIN_REVIEW", "Review", "WarningBrush"),
            Stage("PENDING_RELEASE", "Release", "AccentBrush"),
            Stage("REJECTED", "Rejection", "DangerBrush"),
            Stage("APPROVED_FOR_DEMO", "Approval", "SuccessBrush")
        };
        QueueTotal.Text = queue.Count.ToString();
        var waiting = queue.Count(row => row.StatusCode is "PENDING_DOMAIN_REVIEW" or "PENDING_RELEASE");
        WaitingCount.Text = queue.Count == 0 ? "등록된 요청이 없습니다." : $"현업 검토 또는 최종 승인을 기다리는 요청 {waiting}건";
    }

    private void ShowStage(object sender, RoutedEventArgs args)
    {
        if (sender is not Button button || busy || reading || client is null) return;
        SearchInput.Clear();
        FilterInput.SelectedValue = button.Tag as string ?? "";
        if (!queueOpen) ToggleQueue();
        if (QueueList.Items.Count == 0) FilterInput.Focus();
        else QueueList.Focus();
    }

    private void ShowDistribution(int passed, int failed, int unresolved)
    {
        RunBreakdown.Visibility = passed + failed + unresolved == 0 ? Visibility.Collapsed : Visibility.Visible;
        AttentionTotal.Text = $"확인 필요 {failed + unresolved}건";
        PassedWidth.Width = new GridLength(passed, GridUnitType.Star);
        FailedWidth.Width = new GridLength(failed, GridUnitType.Star);
        UnresolvedWidth.Width = new GridLength(unresolved, GridUnitType.Star);
    }
}
