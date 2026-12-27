using System.Windows;
using System.Windows.Media;

namespace CaseProof.Desktop;

public partial class CsvReviewWindow : Window
{
    internal CsvReviewWindow(Window owner, EvaluationInputs target, CsvReview review)
    {
        InitializeComponent();
        Owner = owner;
        SourceInitialized += (_, _) => NativeWindowAppearance.Apply(this);
        Loaded += (_, _) => CancelDialogButton.Focus();
        Width = Math.Min(980, owner.ActualWidth - 48);
        CsvTarget.Text = target.Target;
        if (review.Issues.Count > 0)
        {
            Height = Math.Min(owner.ActualHeight - 40, 285 + 65 * Math.Min(review.Issues.Count, 7));
            ReviewTitle.Text = "CSV에서 수정할 항목";
            ReviewStatus.Text = review.Truncated ? $"오류 {review.Issues.Count}건까지 표시" : $"오류 {review.Issues.Count}건";
            ReviewStatus.Background = (Brush)FindResource("WarningSoftBrush");
            ReviewStatus.Foreground = (Brush)FindResource("WarningBrush");
            ReviewHelp.Text = "평가를 실행하지 않았습니다. 원본 파일을 고친 뒤 CSV 점검에서 다시 선택하세요.";
            CsvErrorsGrid.ItemsSource = review.Issues;
            CsvErrorsGrid.Visibility = Visibility.Visible;
            CancelDialogButton.Content = "닫기";
            return;
        }

        Height = Math.Min(owner.ActualHeight - 40, 300 + 100 * Math.Min(review.Cases.Count, 5));
        ReviewTitle.Text = "평가할 답변과 적용 조건";
        ReviewStatus.Text = $"미리보기 · {review.Cases.Count}건";
        ReviewHelp.Text = "아직 저장되지 않았습니다. 평가를 실행하면 표시된 전체 사례의 결과가 저장됩니다.";
        CsvCasesGrid.ItemsSource = review.Cases;
        CsvCasesGrid.Visibility = EvaluationConfirmButton.Visibility = Visibility.Visible;
    }

    private void ConfirmEvaluation(object sender, RoutedEventArgs e) => DialogResult = true;
}
