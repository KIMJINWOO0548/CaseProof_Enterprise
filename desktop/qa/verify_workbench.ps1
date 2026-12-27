param(
    [Parameter(Mandatory)][string]$DesktopExe,
    [Parameter(Mandatory)][string]$PythonExe,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [switch]$CompareStoredRuns,
    [switch]$VerifyRedesign,
    [switch]$AssertCaseControlsOnly,
    [ValidateRange(30, 180)][int]$StartupTimeoutSeconds = 30,
    [ValidateSet('All', 'Evidence', 'Days', 'Corrections', 'Comparison', 'RecoverySwap', 'TouchLayout', 'StaleDraft', 'DraftConflicts', 'CsvReview', 'CsvBoundary', 'ManualInputs')][string[]]$Scenario = @('All')
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$desktop = (Resolve-Path -LiteralPath $DesktopExe).Path
$python = (Resolve-Path -LiteralPath $PythonExe).Path
$output = (New-Item -ItemType Directory -Path $OutputDirectory -Force).FullName
$practice = (New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('CaseProof-DesktopQA-' + [guid]::NewGuid().ToString('N')))).FullName
$priorAppState = $env:CASEPROOF_DESKTOP_STATE_DIR
$env:CASEPROOF_DESKTOP_STATE_DIR = Join-Path $practice 'client-state'
$approvedTitle = '자동차 서류 제출 기한 개정'
$notes = [Collections.Generic.List[string]]::new()
$captures = [Collections.Generic.List[object]]::new()
$touchBounds = [Collections.Generic.List[object]]::new()
$comparisonError = $null
$nativeFrame = $null
$narrowActionBounds = $null
$wideWorkflowBounds = $null
$inlineEvidenceBounds = $null
$app = $null
$service = $null

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class CaseProofQaWindow {
    public struct Rect { public int Left, Top, Right, Bottom; }
    private delegate bool EnumWindowsProc(IntPtr window, IntPtr state);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr state);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, EnumWindowsProc callback, IntPtr state);
    [DllImport("user32.dll")] private static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder name, int count);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint message, IntPtr wParam, string text, uint flags, uint timeout, out IntPtr value);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint message, IntPtr wParam, System.Text.StringBuilder text, uint flags, uint timeout, out IntPtr value);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint from, uint to, bool attach);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool BringWindowToTop(IntPtr hwnd);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] public static extern int GetWindowStyle(IntPtr hwnd, int index);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hwnd, IntPtr insertAfter, int x, int y, int width, int height, uint flags);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out Rect rect, int size);
    [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] private static extern int DwmGetColorAttribute(IntPtr hwnd, int attr, out uint color, int size);

    public static string GetColor(IntPtr hwnd, int attr) {
        uint value;
        if (DwmGetColorAttribute(hwnd, attr, out value, 4) != 0 || value > 0xFFFFFF) return null;
        return String.Format("#{0:X2}{1:X2}{2:X2}", value & 0xFF, (value >> 8) & 0xFF, (value >> 16) & 0xFF);
    }

    public static bool GetVisibleFrame(IntPtr hwnd, out Rect rect) {
        return DwmGetWindowAttribute(hwnd, 9, out rect, Marshal.SizeOf<Rect>()) == 0;
    }

    public static bool Owned(IntPtr hwnd, int expected) {
        uint pid;
        return hwnd != IntPtr.Zero && GetWindowThreadProcessId(hwnd, out pid) != 0 && pid == expected;
    }

    public static IntPtr[] VisibleWindows(int owner) {
        var windows = new List<IntPtr>();
        EnumWindows((wnd, unused) => { if (IsWindowVisible(wnd) && Owned(wnd, owner)) windows.Add(wnd); return true; }, IntPtr.Zero);
        return windows.ToArray();
    }

    // The shell's accessibility tree can omit the file name and OK
    // controls. Use only the owned chooser's visible native children.
    public static bool SelectCsv(IntPtr chooser, int owner, string path, bool saving) {
        if (!Owned(chooser, owner)) return false;
        var edits = new List<IntPtr>();
        var ok = IntPtr.Zero;
        EnumChildWindows(chooser, (child, unused) => {
            if (!Owned(child, owner) || !IsWindowVisible(child)) return true;
            var name = new System.Text.StringBuilder(80);
            GetClassName(child, name, name.Capacity);
            if (name.ToString() == "Edit") edits.Add(child);
            if (name.ToString() == "Button" && GetDlgCtrlID(child) == 1) ok = child;
            return true;
        }, IntPtr.Zero);
        if (edits.Count != 1 || ok == IntPtr.Zero) return false;
        string ReadFileName() {
            var text = new System.Text.StringBuilder(1024);
            if (SendMessageTimeout(edits[0], 0x000D, (IntPtr)text.Capacity, text, 2, 5000, out var copied) == IntPtr.Zero)
                throw new InvalidOperationException("Cannot confirm the owned CSV file name.");
            return text.ToString();
        }
        if (saving && ReadFileName().Length != 0)
            throw new InvalidOperationException("The app must wait for a name chosen by the user.");
        const uint WM_SETTEXT = 0x000C, BM_CLICK = 0x00F5;
        if (SendMessageTimeout(edits[0], WM_SETTEXT, IntPtr.Zero, path, 2, 5000, out var result) == IntPtr.Zero || result == IntPtr.Zero)
            throw new InvalidOperationException("The owned file chooser rejected the synthetic path.");
        if (!Owned(chooser, owner) || !Owned(ok, owner) || ReadFileName() != path)
            throw new InvalidOperationException("The owned CSV chooser did not retain the requested path.");
        return PostMessage(ok, BM_CLICK, IntPtr.Zero, IntPtr.Zero);
    }

    public static bool Activate(IntPtr hwnd, int owner) {
        if (!Owned(hwnd, owner)) return false;
        var previous = GetForegroundWindow();
        if (previous == hwnd) return true;
        uint pid;
        uint foregroundThread = GetWindowThreadProcessId(previous, out pid);
        uint ownThread = GetCurrentThreadId();
        bool joined = foregroundThread != 0 && foregroundThread != ownThread && AttachThreadInput(ownThread, foregroundThread, true);
        try { BringWindowToTop(hwnd); SetForegroundWindow(hwnd); }
        finally { if (joined) AttachThreadInput(ownThread, foregroundThread, false); }
        return Owned(GetForegroundWindow(), owner);
    }
}
'@

$priorDpi = [CaseProofQaWindow]::SetThreadDpiAwarenessContext([IntPtr](-4))

function Assert-Qa([bool]$Condition, [string]$Description) {
    if (!$Condition) { throw $Description }
}

function Wait-Qa([string]$Description, [scriptblock]$Probe, [int]$TimeoutSeconds = 18) {
    $elapsed = [Diagnostics.Stopwatch]::StartNew()
    do {
        $value = & $Probe
        if ($value) { return $value }
        Start-Sleep -Milliseconds 100
    } while ($elapsed.Elapsed.TotalSeconds -lt $TimeoutSeconds)
    throw "Timed out: $Description"
}

function Mark-Qa([string]$Description) {
    $notes.Add($Description)
    Write-Host "PASS: $Description"
}

function Find-Ui([string]$ControlId) {
    if (!$app -or $app.HasExited) { return }
    foreach ($handle in [CaseProofQaWindow]::VisibleWindows($app.Id)) {
        try {
            $window = [Windows.Automation.AutomationElement]::FromHandle($handle)
            $contains = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty, $ControlId)
            $element = $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $contains)
            if ($element -and $element.Current.ProcessId -eq $app.Id) { return $element }
        } catch [Windows.Automation.ElementNotAvailableException] {}
    }
}

function Read-Ui([string]$ControlId) {
    $element = Find-Ui $ControlId
    if (!$element) { return }
    $pattern = $null
    if ($element.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
        return $pattern.Current.Value
    }
    return $element.Current.Name
}

function Invoke-Ui([string]$ControlId) {
    $element = Wait-Qa "enabled UI Automation control $ControlId" {
        $candidate = Find-Ui $ControlId
        if ($candidate -and $candidate.Current.IsEnabled -and !$candidate.Current.IsOffscreen) { $candidate }
    }
    ([Windows.Automation.InvokePattern]$element.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)).Invoke()
}

function Refresh-Workbench {
    Invoke-Ui 'RefreshButton'
    Wait-Qa 'desktop finished refreshing its request queue' {
        $button = Find-Ui 'RefreshButton'
        $button -and $button.Current.IsEnabled -and (Read-Ui 'StatusText') -eq '최신 요청 목록을 확인했습니다.'
    } | Out-Null
}

function Select-Ui([Windows.Automation.AutomationElement]$Element) {
    ([Windows.Automation.SelectionItemPattern]$Element.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern)).Select()
}

function Test-VisibleUi([string]$ControlId) {
    $element = Find-Ui $ControlId
    return $element -and !$element.Current.IsOffscreen
}

function Select-CaseFilter([string]$FilterId, [string]$ControlId = 'CaseFilterInput') {
    $filter = Wait-Qa 'visible case filter control' {
        $element = Find-Ui $ControlId
        if ($element -and !$element.Current.IsOffscreen) { $element }
    }
    $toggle = [Windows.Automation.ExpandCollapsePattern]$filter.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    $toggle.Expand()
    $item = Wait-Qa "case filter item $FilterId" {
        $condition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty, $FilterId)
        $candidate = $filter.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
        if ($candidate) { $candidate } else { Find-Ui $FilterId }
    }
    Select-Ui $item
    $toggle.Collapse()
}

function Get-DataGridRows([string]$GridId) {
    $grid = Find-Ui $GridId
    if (!$grid -or $grid.Current.IsOffscreen) { return }
    $condition = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::DataItem)
    foreach ($row in $grid.FindAll([Windows.Automation.TreeScope]::Children, $condition)) { $row }
}

function Get-DataRowText([Windows.Automation.AutomationElement]$Row) {
    $cells = @($Row.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition))
    return (@($Row.Current.Name) + @($cells | ForEach-Object {
        $value = $null
        if ($_.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$value)) { $value.Current.Value }
        $_.Current.Name
    })) -join ' '
}

function Select-EvaluationCase([string]$CaseId) {
    $row = Wait-Qa "stored case $CaseId in evaluation grid" {
        Get-DataGridRows 'EvaluationGrid' | Where-Object { (Get-DataRowText $_).Contains($CaseId) } | Select-Object -First 1
    }
    Select-Ui $row
}

function Set-Ui([string]$ControlId, [string]$Value) {
    $element = Wait-Qa "visible UI Automation edit $ControlId" {
        $candidate = Find-Ui $ControlId
        if ($candidate -and !$candidate.Current.IsOffscreen) { $candidate }
    }
    $pattern = $null
    if ($element.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$pattern) -and !$pattern.Current.IsReadOnly) {
        try { $pattern.SetValue($Value); return } catch [System.Runtime.InteropServices.COMException] { }
    }
    if ($ControlId -ne 'TokenInput' -or $Value -notmatch '^[0-9a-f]+$') { throw "No writable edit pattern for $ControlId." }
    Assert-Qa ([CaseProofQaWindow]::Activate($mainWindow, $app.Id)) 'Could not foreground the owned test window.'
    $element.SetFocus()
    Assert-Qa ([CaseProofQaWindow]::Owned([CaseProofQaWindow]::GetForegroundWindow(), $app.Id)) 'Refusing typing in unrelated window.'
    [Windows.Forms.SendKeys]::SendWait($Value)
}

function Activate-Case([string]$Title) {
    $list = Find-Ui 'QueueList'
    if (!$list -or $list.Current.IsOffscreen) {
        Assert-Qa ([CaseProofQaWindow]::Activate($mainWindow, $app.Id)) 'Could not focus the owned queue test window.'
        Assert-Qa ([CaseProofQaWindow]::Owned([CaseProofQaWindow]::GetForegroundWindow(), $app.Id)) 'Refusing shortcut in unrelated window.'
        [Windows.Forms.SendKeys]::SendWait('^f')
        Wait-Qa 'Ctrl+F focus in the newly open request list' {
            $focused = [Windows.Automation.AutomationElement]::FocusedElement
            $focused.Current.ProcessId -eq $app.Id -and $focused.Current.AutomationId -eq 'SearchInput'
        } | Out-Null
        Mark-Qa 'Ctrl+F reopened the collapsed native queue and focused search.'
    }
    $item = Wait-Qa "queue row $Title" {
        $list = Find-Ui 'QueueList'
        if (!$list -or $list.Current.IsOffscreen -or !$list.Current.IsEnabled) { return }
        $filter = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::ListItem)
        $name = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $Title)
        foreach ($candidate in $list.FindAll([Windows.Automation.TreeScope]::Descendants, $filter)) {
            if ($candidate.Current.Name.Contains($Title) -or $candidate.FindFirst([Windows.Automation.TreeScope]::Descendants, $name)) { $candidate; break }
        }
    }
    Select-Ui $item
    Wait-Qa "detail for $Title" { (Read-Ui 'ChangeTitle') -eq $Title } | Out-Null
}

function Start-Desktop {
    $script:app = Start-Process -FilePath $desktop -WorkingDirectory (Split-Path $desktop -Parent) -WindowStyle Normal -PassThru
    $script:mainWindow = Wait-Qa 'CaseProof main window' {
        $app.Refresh()
        if ($app.HasExited) { throw 'The CaseProof Windows process exited during startup.' }
        if ([CaseProofQaWindow]::Owned($app.MainWindowHandle, $app.Id)) { $app.MainWindowHandle }
    } $StartupTimeoutSeconds
    $screen = [Windows.Forms.Screen]::FromHandle($mainWindow).WorkingArea
    $x = $screen.Left + 8
    $y = $screen.Top + 8
    $width = [Math]::Min(1440, $screen.Width - 16)
    $height = [Math]::Min(900, $screen.Height - 16)
    Assert-Qa ([CaseProofQaWindow]::SetWindowPos($mainWindow, [IntPtr]::Zero, $x, $y, $width, $height, 0x14)) 'Could not size the test window.'
}

function Stop-Desktop {
    if (!$app -or $app.HasExited) { return }
    $app.CloseMainWindow() | Out-Null
    if (!$app.WaitForExit(3000)) { $app.Kill(); $app.WaitForExit() }
}

function Login-Role([string]$Role) {
    if (Find-Ui 'SwitchRoleButton') {
        $roleButton = Find-Ui 'SwitchRoleButton'
        if (!$roleButton.Current.IsOffscreen) { Invoke-Ui 'SwitchRoleButton' }
    }
    Set-Ui 'EndpointInput' $fixture.url
    Set-Ui 'TokenInput' $fixture.tokens.$Role
    Invoke-Ui 'LoginButton'
    Wait-Qa "login of synthetic role $Role" {
        $refresh = Find-Ui 'RefreshButton'
        $refresh -and $refresh.Current.IsEnabled -and (Test-VisibleUi 'ActorText') -and
            (Read-Ui 'ActorText') -match [regex]::Escape($Role)
    } 25 | Out-Null
}

function Capture-Desktop([string]$Filename, [IntPtr]$WindowHandle = $mainWindow) {
    Assert-Qa ([CaseProofQaWindow]::Owned($WindowHandle, $app.Id)) 'Refusing to capture an unrelated process.'
    $rect = [CaseProofQaWindow+Rect]::new()
    Assert-Qa ([CaseProofQaWindow]::GetWindowRect($WindowHandle, [ref]$rect)) 'Cannot read window dimensions.'
    $windowWidth = $rect.Right - $rect.Left
    $windowHeight = $rect.Bottom - $rect.Top
    $image = [Drawing.Bitmap]::new($windowWidth, $windowHeight)
    $frame = [CaseProofQaWindow+Rect]::new()
    try {
        $graphics = [Drawing.Graphics]::FromImage($image)
        try {
            $handle = $graphics.GetHdc()
            try { $printed = [CaseProofQaWindow]::PrintWindow($WindowHandle, $handle, 2) } finally { $graphics.ReleaseHdc($handle) }
        } finally { $graphics.Dispose() }
        Assert-Qa $printed "PrintWindow failed for $Filename."
        $unique = [Collections.Generic.HashSet[int]]::new()
        for ($col = 16; $col -lt $windowWidth; $col += 19) {
            for ($row = 16; $row -lt $windowHeight; $row += 17) { $null = $unique.Add($image.GetPixel($col, $row).ToArgb()) }
        }
        Assert-Qa ($unique.Count -gt 7) "PrintWindow yielded a blank capture for $Filename."
        $width = $windowWidth
        $height = $windowHeight
        if ([CaseProofQaWindow]::GetVisibleFrame($WindowHandle, [ref]$frame) -and
            $frame.Left -ge $rect.Left -and $frame.Right -le $rect.Right -and
            $frame.Top -ge $rect.Top -and $frame.Bottom -le $rect.Bottom) {
            $width = $frame.Right - $frame.Left
            $height = $frame.Bottom - $frame.Top
            $visible = [Drawing.Rectangle]::new($frame.Left - $rect.Left, $frame.Top - $rect.Top, $width, $height)
            $cropped = $image.Clone($visible, $image.PixelFormat)
            try { $cropped.Save((Join-Path $output $Filename), [Drawing.Imaging.ImageFormat]::Png) } finally { $cropped.Dispose() }
        } else { $image.Save((Join-Path $output $Filename), [Drawing.Imaging.ImageFormat]::Png) }
    } finally { $image.Dispose() }
    $captures.Add([ordered]@{ file = $Filename; width_pixels = $width; height_pixels = $height; window_width_pixels = $windowWidth;
                              window_height_pixels = $windowHeight; dpi = [CaseProofQaWindow]::GetDpiForWindow($WindowHandle) })
}

function Api-Qa([string]$Method, [string]$Path, [string]$Role, $Payload = $null, [int]$Revision = 0) {
    $request = @{ Uri = $fixture.url + '/api/v1' + $Path; Method = $Method; TimeoutSec = 8
        Headers = @{ Authorization = 'Bearer ' + $fixture.tokens.$Role } }
    if ($Method -eq 'Post') {
        $request.Headers['Idempotency-Key'] = 'desktop_qa_' + [guid]::NewGuid().ToString('N')
        if ($Revision) { $request.Headers['X-Expected-Revision'] = [string]$Revision }
        $request.ContentType = 'application/json; charset=utf-8'
        $request.Body = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Payload -Depth 18 -Compress))
    }
    return (Invoke-RestMethod @request).data
}

function Confirm-NativeDecision([string]$Reason, [string]$ExpectedClause = '') {
    Invoke-Ui 'ApproveButton'
    if ($ExpectedClause) {
        Wait-Qa 'decision dialog includes the current case and clause version' {
            $context = Read-Ui 'DecisionContext'
            (Test-VisibleUi 'DecisionContext') -and (Test-VisibleUi 'DecisionReasonInput') -and
                $context -and $context.Contains($ExpectedClause) -and $context -match 'v1'
        } | Out-Null
        $dialog = Wait-Qa 'native decision dialog window' {
            $condition = [Windows.Automation.PropertyCondition]::new(
                [Windows.Automation.AutomationElement]::AutomationIdProperty, 'DecisionContext')
            foreach ($handle in [CaseProofQaWindow]::VisibleWindows($app.Id)) {
                if ($handle -eq $mainWindow) { continue }
                $window = [Windows.Automation.AutomationElement]::FromHandle($handle)
                if ($window.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)) { $handle; break }
            }
        }
        Capture-Desktop '10-native-decision-evidence.png' $dialog
        Mark-Qa 'The decision dialog includes the selected stored case clause and version alongside the reason.'
        if (![Windows.Forms.SystemInformation]::HighContrast) {
            $frame = [CaseProofQaWindow+Rect]::new()
            Assert-Qa ([CaseProofQaWindow]::GetVisibleFrame($dialog, [ref]$frame)) 'Could not measure the decision dialog frame.'
            $bounds = (Find-Ui 'DecisionReasonInput').Current.BoundingRectangle
            $scale = [CaseProofQaWindow]::GetDpiForWindow($dialog) / 96
            $left = [int]($bounds.Left - $frame.Left)
            $top = [int]($bounds.Top - $frame.Top - 24 * $scale)
            $bottom = [int]($bounds.Top - $frame.Top - 4 * $scale)
            $bright = 0
            $image = [Drawing.Bitmap]::new((Join-Path $output '10-native-decision-evidence.png'))
            try {
                for ($y = [Math]::Max(0, $top); $y -lt [Math]::Min($image.Height, $bottom); $y++) {
                    for ($x = [Math]::Max(0, $left); $x -lt [Math]::Min($image.Width, $left + 170 * $scale); $x++) {
                        $pixel = $image.GetPixel($x, $y)
                        if ($pixel.R -gt 145 -and $pixel.G -gt 145 -and $pixel.B -gt 145) { $bright++ }
                    }
                }
            } finally { $image.Dispose() }
            Assert-Qa ($bright -ge 40) 'The native reason label is not visibly contrasted against its dark background.'
            Mark-Qa 'The native reason label remains visibly contrasted in the rendered dark confirmation window.'
        }
    }
    Set-Ui 'DecisionReasonInput' $Reason
    Invoke-Ui 'DecisionConfirmButton'
}

function Open-AuditDisclosure([string]$Description) {
    $audit = Wait-Qa $Description {
        $control = Find-Ui 'ProofAuditExpander'
        if ($control -and !$control.Current.IsOffscreen) { $control }
    }
    $toggle = [Windows.Automation.ExpandCollapsePattern]$audit.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    Assert-Qa ($toggle.Current.ExpandCollapseState -eq [Windows.Automation.ExpandCollapseState]::Collapsed) 'Audit references must start collapsed.'
    $toggle.Expand()
    return $toggle
}

function Close-AuditDisclosure([Windows.Automation.ExpandCollapsePattern]$Toggle) {
    $Toggle.Collapse()
    Wait-Qa 'audit references folded again' {
        $Toggle.Current.ExpandCollapseState -eq [Windows.Automation.ExpandCollapseState]::Collapsed
    } | Out-Null
}

function Test-RedesignedInspector([string]$ChangeId) {
    $visibleProof = Read-Ui 'ProofContent'
    Assert-Qa ([bool]$visibleProof -and $visibleProof -notmatch '(?i)\b[0-9a-f]{64}\b') 'Opening a case puts raw SHA-256 hashes in the default proof text.'
    $cases = @((Api-Qa Get "/changes/$ChangeId" reviewer).latest_run.case_results)
    $caseResult = $cases[0]
    Assert-Qa ($caseResult.input_sha256 -match '^[0-9a-f]{64}$' -and $caseResult.output_sha256 -match '^[0-9a-f]{64}$') 'The real selected evaluation case is missing its input/output references.'
    $passed = @($cases | Where-Object verdict -eq 'PASS').Count
    $failed = @($cases | Where-Object verdict -eq 'FAIL').Count
    Assert-Qa ((Read-Ui 'ReviewSignal') -match "검증 $($cases.Count)건.+통과 $passed.+실패 $failed") 'The review signal does not match the stored evaluation case counts.'
    $meta = Read-Ui 'ChangeMeta'
    Assert-Qa ($meta.Contains($ChangeId.Substring(0, 8)) -and !$meta.Contains($ChangeId)) 'The workbench header should show a short request reference.'
    $toggle = Open-AuditDisclosure 'visible audit references disclosure'
    Wait-Qa 'audit references match the stored run' {
        $evidence = Read-Ui 'ProofAuditContent'
        $evidence -and $evidence.Contains($caseResult.input_sha256) -and $evidence.Contains($caseResult.output_sha256)
    } | Out-Null
    Capture-Desktop '07-native-audit-disclosure.png'
    Close-AuditDisclosure $toggle
    Assert-Qa ((Read-Ui 'ChangeTitle') -eq $approvedTitle) 'The audit disclosure lost the selected request.'
    Mark-Qa 'The case proof shows basis and outcome first. The collapsed audit disclosure retains the exact input and output SHA-256 references.'
}

function Test-RecordedApprovalAudit($Evidence) {
    $summary = Wait-Qa 'recovered approval summary' {
        $proof = Read-Ui 'ProofContent'
        if ((Read-Ui 'ProofTitle') -eq '결정 당시 근거' -and $proof -match "승인 당시 개정\s+$($Evidence.approved_revision)") { $proof }
    }
    Assert-Qa (!$summary.Contains($Evidence.envelope_sha256)) 'The approval digest should be inside the audit disclosure.'
    $toggle = Open-AuditDisclosure 'audit references for the recovered approval'
    Wait-Qa 'the exact recovered approval digest' {
        $proof = Read-Ui 'ProofAuditContent'
        $proof -and $proof.Contains($Evidence.envelope_sha256)
    } | Out-Null
    Close-AuditDisclosure $toggle
    Mark-Qa 'The recovered approval provides the retained revision in the default proof and the exact approval digest in the audit disclosure.'
}

function Test-NativeCaption {
    $style = [CaseProofQaWindow]::GetWindowStyle($mainWindow, -16)
    $mask = 0x00CF0000
    Assert-Qa (($style -band $mask) -eq $mask) 'The main window does not retain the Windows caption, system menu, resize frame, and min/max buttons.'
    $image = [Drawing.Bitmap]::new((Join-Path $output '01-native-domain-review.png'))
    try {
        $sampleY = [Math]::Round(11 * [CaseProofQaWindow]::GetDpiForWindow($mainWindow) / 96)
        $pixels = @(foreach ($ratio in @(0.37, 0.50, 0.63)) {
            $pixel = $image.GetPixel([int]($image.Width * $ratio), [int]$sampleY)
            '#{0:X2}{1:X2}{2:X2}' -f $pixel.R, $pixel.G, $pixel.B
        })
    } finally { $image.Dispose() }
    $caption = [CaseProofQaWindow]::GetColor($mainWindow, 35)
    $captionText = [CaseProofQaWindow]::GetColor($mainWindow, 36)
    $border = [CaseProofQaWindow]::GetColor($mainWindow, 34)
    if ([Environment]::OSVersion.Version.Build -ge 22000 -and ![Windows.Forms.SystemInformation]::HighContrast) {
        Assert-Qa (@($pixels | Where-Object { $_ -ne '#080808' }).Count -eq 0) "The rendered native caption did not use the CaseProof color (actual: $($pixels -join ', '))."
    }
    $script:nativeFrame = [ordered]@{ caption_style = ('0x{0:X8}' -f $style); rendered_caption_samples = $pixels;
        caption_color_readback = $caption; caption_text_color_readback = $captionText; border_color_readback = $border }
    Mark-Qa 'The real HWND retains Windows caption controls. Native caption pixels confirm the themed color.'
}

function Test-NarrowDecisionBounds {
    $frame = [CaseProofQaWindow+Rect]::new()
    Assert-Qa ([CaseProofQaWindow]::GetVisibleFrame($mainWindow, [ref]$frame)) 'Could not measure the DWM frame of the narrow window.'
    $action = Find-Ui 'ApproveButton'
    $bounds = $action.Current.BoundingRectangle
    Assert-Qa ($action.Current.IsEnabled -and !$action.Current.IsOffscreen -and $bounds.Width -gt 0 -and $bounds.Height -gt 0 -and
        $bounds.Left -ge $frame.Left -and $bounds.Right -le $frame.Right -and $bounds.Top -ge $frame.Top -and $bounds.Bottom -le $frame.Bottom) 'The active decision control is clipped in the narrow review window.'
    $script:narrowActionBounds = [ordered]@{ x = $bounds.Left - $frame.Left; y = $bounds.Top - $frame.Top; width = $bounds.Width;
        height = $bounds.Height; frame_width = $frame.Right - $frame.Left; frame_height = $frame.Bottom - $frame.Top }
    Mark-Qa 'The whole enabled decision button fits inside the narrow visible window frame.'
}

function Test-TouchTargets([string[]]$Ids, [IntPtr]$WindowHandle = $mainWindow) {
    $frame = [CaseProofQaWindow+Rect]::new()
    Assert-Qa ([CaseProofQaWindow]::GetVisibleFrame($WindowHandle, [ref]$frame)) 'Could not measure the touch target window.'
    $dpi = [CaseProofQaWindow]::GetDpiForWindow($WindowHandle)
    $minimum = 44 * 96 / 72
    foreach ($id in $Ids) {
        $element = Find-Ui $id
        Assert-Qa ($element -and !$element.Current.IsOffscreen) "No visible touch target $id."
        $bounds = $element.Current.BoundingRectangle
        $width = [Math]::Round($bounds.Width * 96 / $dpi, 2)
        $height = [Math]::Round($bounds.Height * 96 / $dpi, 2)
        $touchBounds.Add([ordered]@{ id = $id; dpi = $dpi; width_dip = $width; height_dip = $height; window_width = $frame.Right - $frame.Left })
        Assert-Qa ($width -ge $minimum -and $height -ge $minimum -and $bounds.Left -ge $frame.Left -and
            $bounds.Right -le $frame.Right -and $bounds.Top -ge $frame.Top -and $bounds.Bottom -le $frame.Bottom) "Touch target $id was clipped or smaller than 44 pt ($width by $height DIP)."
    }
}

function Test-WideWorkflowBounds {
    $frame = [CaseProofQaWindow+Rect]::new()
    Assert-Qa ([CaseProofQaWindow]::GetVisibleFrame($mainWindow, [ref]$frame)) 'Could not measure the wide DWM frame.'
    $rows = @(Get-DataGridRows 'EvaluationGrid')
    $case = $rows[0].Current.BoundingRectangle
    $queue = (Find-Ui 'QueueList').Current.BoundingRectangle
    $proof = (Find-Ui 'ProofContent').Current.BoundingRectangle
    $decision = (Find-Ui 'DecisionStatus').Current.BoundingRectangle
    $dpi = [CaseProofQaWindow]::GetDpiForWindow($mainWindow)
    $rowHeight = $case.Height * 96 / $dpi
    $firstY = ($case.Top - $frame.Top) * 96 / $dpi
    $script:wideWorkflowBounds = [ordered]@{
        dpi = $dpi
        frame_width = $frame.Right - $frame.Left
        frame_height = $frame.Bottom - $frame.Top
        first_case_y_dip = [Math]::Round($firstY, 1)
        first_case_height_dip = [Math]::Round($rowHeight, 1)
        decision_y = [Math]::Round($decision.Top - $frame.Top)
    }
    Assert-Qa ($queue.Width -gt 0 -and $proof.Width -gt 0 -and $case.Width -gt 0 -and
        $queue.Right -le $case.Left -and $case.Right -le $proof.Left) "The wide queue, evaluation rows, and evidence inspector bounds are not disjoint (queue $queue, case $case, proof $proof)."
    # The former 30-41 DIP rows and 210 DIP first-row offset cannot fit 44 pt
    # controls (58.67 DIP) in the toolbar, tabs, filters, headers and rows.
    $lastCase = $rows[-1].Current.BoundingRectangle
    Assert-Qa ($firstY -le 345 -and $rowHeight -ge (44 * 96 / 72) -and $rowHeight -le 62 -and
        $decision.Top -gt $lastCase.Bottom -and $case.Bottom -le $rows[1].Current.BoundingRectangle.Top -and
        $decision.Bottom -le $frame.Bottom) "The first case or fixed rail falls outside its review region (first case Y $([Math]::Round($firstY, 1)) DIP, height $([Math]::Round($rowHeight, 1)) DIP, decision $decision)."
    if (![Windows.Forms.SystemInformation]::HighContrast) {
        $image = [Drawing.Bitmap]::new((Join-Path $output '08-native-mixed-outcomes-wide.png'))
        try {
            $plainRow = $rows[1].Current.BoundingRectangle
            $pixel = $image.GetPixel([int]($plainRow.Right - $frame.Left - 8), [int]($plainRow.Top - $frame.Top + 5))
        } finally { $image.Dispose() }
        $rowColor = '#{0:X2}{1:X2}{2:X2}' -f $pixel.R, $pixel.G, $pixel.B
        $script:wideWorkflowBounds.unselected_case_color = $rowColor
        Assert-Qa ($pixel.R -lt 64 -and $pixel.G -lt 64 -and $pixel.B -lt 64) "An unselected evaluation row lost its black theme (actual $rowColor)."
    }
    Mark-Qa 'The wide native view separates the queue, case grid, evidence panel, and fixed decision rail.'
}

function Test-StaleDraft {
    $body = $preset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $body.title = '합성 평가 · 다른 창의 새 평가'
    $created = Api-Qa Post '/changes' analyst $body
    $path = "/changes/$($created.change_id)"
    $null = Api-Qa Post "$path/evaluation-runs" analyst @{ suite_version_id = $created.suite_version_id; case_inputs = @($preset.case_inputs) } 1
    Refresh-Workbench
    Activate-Case $body.title
    Wait-Qa 'original passing evaluation is ready to submit' { (Find-Ui 'SubmitButton').Current.IsEnabled } | Out-Null
    $firstApp = $app
    $firstWindow = $mainWindow
    try {
        Start-Desktop
        Login-Role 'analyst'
        Activate-Case $body.title
        Invoke-Ui 'EvaluateButton'
        Set-Ui 'EvaluationInput0' '0'
        Invoke-Ui 'EvaluationConfirmButton'
        Wait-Qa 'second window saved a blocking evaluation' {
            (Read-Ui 'ChangeMeta') -match '개정 3' -and (Read-Ui 'ReviewSignal') -match '실패 1'
        } | Out-Null
    } finally {
        if ($app -and $app.Id -ne $firstApp.Id) { Stop-Desktop }
        $script:app = $firstApp
        $script:mainWindow = $firstWindow
    }
    Select-Ui (Find-Ui 'ComparisonTab')
    Invoke-Ui 'OpenRunComparisonButton'
    Wait-Qa 'history lookup completed' {
        (Test-VisibleUi 'CompareRunsConfirmButton') -or (Read-Ui 'DecisionStatus') -match '새로고침'
    } | Out-Null
    if (Test-VisibleUi 'CompareRunsConfirmButton') { Invoke-Ui 'CancelDialogButton' }
    Wait-Qa 'returned to the first app' { (Find-Ui 'RefreshButton').Current.IsEnabled } | Out-Null
    Assert-Qa (!(Find-Ui 'SubmitButton').Current.IsEnabled -and (Read-Ui 'DecisionStatus') -match '새로고침') 'An earlier PASS remained submittable after this window read the newer stored assessment.'
    Capture-Desktop '17-native-newer-assessment.png'
    Refresh-Workbench
    Assert-Qa ((Read-Ui 'ChangeMeta') -match '개정 3' -and !(Find-Ui 'SubmitButton').Current.IsEnabled -and
        (Read-Ui 'ReviewSignal') -match '실패 1') 'The reviewer could not re-open the newer, blocking assessment.'
    $log = Get-Content -LiteralPath (Join-Path $practice 'http-events.jsonl') | ConvertFrom-Json
    Assert-Qa (@($log | Where-Object path -eq "/api/v1$path/submit").Count -eq 0) 'A stale assessment was submitted.'
    Mark-Qa 'After a second window recorded a failure, the first window blocked the stale PASS on reading the history and showed the new result after refresh.'
}

function Test-DraftConflicts {
    $file = Join-Path $practice 'probe.csv'
    'case_id,claim_days,case_context' | Set-Content -LiteralPath $file -Encoding utf8
    $events = Join-Path $practice 'http-events.jsonl'
    $replacement = Join-Path $practice 'next-read.json'
    $closed = @{}
    foreach ($kind in @('submit','preview','history','context')) {
        $body = $preset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
        $body.title = "합성 충돌 점검 · $kind"
        $created = Api-Qa Post '/changes' analyst $body
        $path = "/changes/$($created.change_id)"
        $null = Api-Qa Post "$path/evaluation-runs" analyst @{ suite_version_id = $created.suite_version_id; case_inputs = @($preset.case_inputs) } 1
        Refresh-Workbench
        Activate-Case $body.title
        Wait-Qa 'saved passing draft' { (Find-Ui 'SubmitButton').Current.IsEnabled } | Out-Null
        if ($kind -in @('submit','preview')) {
            $null = Api-Qa Post "$path/submit" analyst @{} 2
            if ($kind -eq 'submit') { Invoke-Ui 'SubmitButton' }
            else { Select-CsvFile $file }
        } elseif ($kind -eq 'history') {
            $history = "/api/v1$path/evaluation-runs"
            @{ path = $history; status = 409; error = 'AUDIT_INTEGRITY_FAILURE' } | ConvertTo-Json |
                Set-Content -LiteralPath $replacement -Encoding utf8
            Set-Content -LiteralPath (Join-Path $practice 'hold-history-read') -Value $history -Encoding utf8
            Select-Ui (Find-Ui 'ComparisonTab')
            Invoke-Ui 'OpenRunComparisonButton'
            Wait-Qa 'history read held' { Test-Path -LiteralPath (Join-Path $practice 'history-read-waiting') } | Out-Null
            Select-Ui (Find-Ui 'EvaluationTab')
            New-Item -ItemType File -Path (Join-Path $practice 'release-history-read') | Out-Null
        } else {
            @{ path = "/api/v1$path/evaluation-runs/preview-csv"; status = 409; error = 'REQUEST_CONTEXT_CHANGED' } |
                ConvertTo-Json | Set-Content -LiteralPath $replacement -Encoding utf8
            Select-CsvFile $file
        }
        Wait-Qa "409 handled for $kind" {
            $log = Get-Content -LiteralPath $events | ConvertFrom-Json
            if (!($log | Where-Object { $_.status -eq 409 -and $_.path.StartsWith("/api/v1$path/") })) { return }
            if (!(Test-VisibleUi 'SubmitButton')) { return $true }
            (Find-Ui 'SubmitButton').Current.IsEnabled -or (Read-Ui 'DecisionStatus') -match '새로고침'
        } | Out-Null
        $closed[$kind] = !(Test-VisibleUi 'SubmitButton') -or !(Find-Ui 'SubmitButton').Current.IsEnabled
    }
    Assert-Qa (!$closed.ContainsValue($false)) "Old PASS remained actionable after conflict (withdrawn on submit=$($closed.submit), preview=$($closed.preview), delayed history=$($closed.history), context=$($closed.context))."
    Mark-Qa 'A submitted draft, a late audit refusal after switching tabs and a changed context all withdrew stale submission.'
}

function Select-CsvFile([string]$Path, [string]$Launcher = 'PreviewCsvButton') {
    Assert-Qa ((Split-Path -Path ([IO.Path]::GetFullPath($Path)) -Parent) -eq $practice -and
        [IO.Path]::GetExtension($Path) -eq '.csv') 'Refusing a file outside the isolated CSV fixture.'
    Invoke-Ui $Launcher
    $chooser = Wait-Qa 'owned Windows file chooser' {
        foreach ($handle in [CaseProofQaWindow]::VisibleWindows($app.Id)) {
            if ($handle -eq $mainWindow) { continue }
            $window = [Windows.Automation.AutomationElement]::FromHandle($handle)
            if ($window.Current.ClassName -eq '#32770') { return $window }
        }
    }
    Wait-Qa 'owned CSV input and confirmation controls' {
        [CaseProofQaWindow]::SelectCsv([IntPtr]$chooser.Current.NativeWindowHandle, $app.Id, $Path, $Launcher -eq 'ExportCsvButton')
    } | Out-Null
}

function Test-CsvReview {
    $sample = $catalog.presets | Where-Object id -eq 'qa-review-cases'
    $body = $sample.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $body.title = '합성 파일 점검 · 계약 조건과 답변 일수'
    $created = Api-Qa Post '/changes' analyst $body
    $path = "/changes/$($created.change_id)"
    $null = Api-Qa Post "$path/evaluation-runs" analyst @{ suite_version_id = $created.suite_version_id; case_inputs = @($sample.case_inputs) } 1
    Refresh-Workbench
    Activate-Case $body.title
    Wait-Qa 'original PASS before CSV review' { (Find-Ui 'SubmitButton').Current.IsEnabled } | Out-Null
    $file = Join-Path $practice 'caseproof-selected.csv'
    $cases = @(ConvertTo-Json -InputObject $sample.case_inputs -Depth 18 | ConvertFrom-Json -AsHashtable)
    $cases[0].claim_days = 0
    $cases[1].case_context.incident_date = $null
    $cases[1].case_context.rider_context_status = 'UNKNOWN'
    $cases[2].case_context.riders = @(@{ code = 'QA-RIDER'; enrolled_from = '2024-05-06'; enrolled_to = $null; confirmation_evidence_id = $null })
    $cases[3].claim_days = 9999
    $csv = @('case_id,claim_days,case_context') + @(foreach ($item in $cases) {
        $context = (ConvertTo-Json -InputObject $item.case_context -Depth 8 -Compress).Replace('"','""')
        '{0},{1},"{2}"' -f $item.case_id, $item.claim_days, $context
    })
    $csv | Set-Content -LiteralPath $file -Encoding utf8BOM
    Select-CsvFile $file
    Wait-Qa 'CSV confirmation' { Test-VisibleUi 'EvaluationConfirmButton' } | Out-Null
    $rows = @(Get-DataGridRows 'CsvCasesGrid')
    Assert-Qa ($rows.Count -eq 4) 'The CSV confirmation did not display the four real case inputs before evaluation.'
    $text = ($rows | ForEach-Object { Get-DataRowText $_ }) -join ' '
    Assert-Qa ($text -match '0일' -and $text -match '9999일' -and $text -match '2025-02-02' -and $text -match '미확인' -and
        $text -match 'QA-RIDER' -and $text -match '2024-05-06') 'The CSV preview lost dates, rider state or day boundaries.'
    $target = Read-Ui 'CsvTarget'
    Assert-Qa ($target.Contains($created.change_id.Substring(0,8)) -and $target.Contains($created.suite_version_id.Substring(0,8)) -and
        $target.Contains($body.pack_version_id) -and $target.Contains('개정 2')) 'The CSV target did not identify its request, revision, pack and suite.'
    $dialog = [CaseProofQaWindow]::VisibleWindows($app.Id) | Where-Object { $_ -ne $mainWindow } | Select-Object -First 1
    Capture-Desktop '18-native-csv-preview.png' $dialog
    Test-TouchTargets @('EvaluationConfirmButton','CancelDialogButton') $dialog
    $dpi = [CaseProofQaWindow]::GetDpiForWindow($dialog)
    $frame = [CaseProofQaWindow+Rect]::new()
    Assert-Qa ([CaseProofQaWindow]::GetWindowRect($dialog, [ref]$frame)) 'Cannot read CSV dialog bounds.'
    Assert-Qa ([CaseProofQaWindow]::SetWindowPos($dialog, [IntPtr]::Zero, $frame.Left, $frame.Top,
        [int](720 * $dpi / 96), $frame.Bottom - $frame.Top, 0x14)) 'Could not narrow the CSV preview.'
    Wait-Qa 'CSV preview reflow' { (Find-Ui 'CsvCasesGrid').Current.BoundingRectangle.Width * 96 / $dpi -lt 700 } | Out-Null
    Test-TouchTargets @('EvaluationConfirmButton','CancelDialogButton') $dialog
    Capture-Desktop '20-native-csv-narrow.png' $dialog
    Invoke-Ui 'CancelDialogButton'
    Wait-Qa 'CSV cancellation' { (Find-Ui 'RefreshButton').Current.IsEnabled } | Out-Null
    Assert-Qa (!(Find-Ui 'SubmitButton').Current.IsEnabled -and (Read-Ui 'DecisionStatus') -match 'CSV') 'Cancelled CSV left the previous PASS submittable.'
    Refresh-Workbench
    Assert-Qa ((Find-Ui 'SubmitButton').Current.IsEnabled -and (Read-Ui 'ChangeMeta') -match '개정 2') 'Explicit refresh did not restore the saved original.'
    $template = Join-Path $practice 'synthetic-template.csv'
    Select-CsvFile $template 'ExportCsvButton'
    Wait-Qa 'synthetic template saved' { (Read-Ui 'StatusText') -match '새 CSV 양식' } | Out-Null
    Assert-Qa (Test-Path -LiteralPath $template) 'CSV export did not use the selected location.'
    $contents = Get-Content -LiteralPath $template -Raw
    $templateRows = @(Import-Csv -LiteralPath $template)
    Assert-Qa ($contents.StartsWith("case_id,claim_days,case_context`r`n") -and !$contents.Contains($fixture.tokens.analyst) -and
        !$contents.Contains($practice) -and !$contents.Contains($body.title) -and $templateRows.Count -eq 4 -and
        $templateRows[0].claim_days -eq '24') 'The synthetic template contained extra data or inputs from a cancelled file.'
    $digest = (Get-FileHash -LiteralPath $template).Hash
    Select-CsvFile $template 'ExportCsvButton'
    Wait-Qa 'existing file preserved' { (Read-Ui 'StatusText') -match '다른 이름' } | Out-Null
    Assert-Qa ((Get-FileHash -LiteralPath $template).Hash -eq $digest) 'Export overwrote a pre-existing file.'
    $bad = Join-Path $practice 'invalid.csv'
    @($csv[0], "$($cases[0].case_id),2.5,{}", "$($cases[0].case_id),1,{}", "$($cases[1].case_id),2,broken") |
        Set-Content -LiteralPath $bad -Encoding utf8
    Select-CsvFile $bad
    Wait-Qa 'CSV diagnostics' { Test-VisibleUi 'CsvErrorsGrid' } | Out-Null
    $errors = @(Get-DataGridRows 'CsvErrorsGrid') | ForEach-Object { Get-DataRowText $_ }
    $errorText = $errors -join ' '
    Assert-Qa ($errorText -match '2행' -and $errorText -match 'claim_days' -and $errorText -match 'INVALID_INTEGER' -and
        $errorText -match '정수' -and $errorText -match 'DUPLICATE_CASE_ID' -and $errorText -match 'INVALID_CONTEXT' -and
        $errorText -match 'MISSING_CASE_ID' -and $errorText.Contains($cases[2].case_id) -and !(Test-VisibleUi 'EvaluationConfirmButton')) 'CSV diagnostics lost a row, column, English code, missing case or correction guidance.'
    $dialog = [CaseProofQaWindow]::VisibleWindows($app.Id) | Where-Object { $_ -ne $mainWindow } | Select-Object -First 1
    Capture-Desktop '19-native-csv-diagnostics.png' $dialog
    Invoke-Ui 'CancelDialogButton'
    $mismatch = @{ ready = $true; errors = @(); errors_truncated = $false; revision = 2;
        evaluation = @{ suite_version_id = [guid]::NewGuid().ToString('D'); case_inputs = $cases } }
    $replacement = Join-Path $practice 'next-read.json'
    @{ path = "/api/v1$path/evaluation-runs/preview-csv"; data = $mismatch } | ConvertTo-Json -Depth 14 |
        Set-Content -LiteralPath $replacement -Encoding utf8
    Select-CsvFile $template
    Wait-Qa 'mismatched suite rejected before confirmation' {
        !(Test-Path -LiteralPath $replacement) -and !(Test-VisibleUi 'EvaluationConfirmButton') -and (Read-Ui 'StatusText') -match '일치하지'
    } | Out-Null
    # Match the draft and suite but send an impossible rider interval in a successful read.
    # Keep the timestamp in the server's UTC wire format across PowerShell versions.
    Refresh-Workbench
    $mismatch.evaluation.suite_version_id = $created.suite_version_id
    foreach ($item in $cases) { $item.case_context.recorded_as_of = '2025-03-01T00:00:00.000000Z' }
    $cases[2].case_context.riders[0].enrolled_to = $cases[2].case_context.riders[0].enrolled_from
    @{ path = "/api/v1$path/evaluation-runs/preview-csv"; data = $mismatch } | ConvertTo-Json -Depth 14 |
        Set-Content -LiteralPath $replacement -Encoding utf8
    Select-CsvFile $file
    Wait-Qa 'zero-length rider interval rejected before confirmation' {
        !(Test-Path -LiteralPath $replacement) -and !(Test-VisibleUi 'EvaluationConfirmButton') -and
            (Read-Ui 'StatusText') -match '일치하지' -and !(Find-Ui 'SubmitButton').Current.IsEnabled
    } | Out-Null
    Refresh-Workbench
    Select-CsvFile $file
    Wait-Qa 'new CSV review after correction' { Test-VisibleUi 'CsvCasesGrid' } | Out-Null
    'changed after preview' | Set-Content -LiteralPath $file
    Invoke-Ui 'EvaluationConfirmButton'
    Wait-Qa 'frozen CSV evaluated once' {
        (Read-Ui 'ChangeMeta') -match '개정 3' -and (Read-Ui 'ReviewSignal') -match '검증 4건'
    } | Out-Null
    $log = Get-Content -LiteralPath (Join-Path $practice 'http-events.jsonl') | ConvertFrom-Json
    $previews = @($log | Where-Object path -eq "/api/v1$path/evaluation-runs/preview-csv")
    $writes = @($log | Where-Object { $_.path -eq "/api/v1$path/evaluation-runs" -and $_.method -eq 'POST' })
    Assert-Qa ($previews.Count -eq 5 -and $writes.Count -eq 2 -and $previews[-1].evaluation_sha256 -and
        $writes[-1].evaluation_sha256 -eq $previews[-1].evaluation_sha256 -and
        @($log | Where-Object path -eq "/api/v1$path/submit").Count -eq 0) 'The confirmed evaluation differed from the preview or an unexpected command was recorded.'
    Mark-Qa 'CSV preview, cancellation, protected export, line-level corrections and suite binding worked. An empty rider interval was blocked. Only the confirmed input was evaluated.'
}

function Get-NarrowCaseCells {
    # Wait for the DataGrid to redistribute star widths after a resize.
    # Three 65 DIP cells leave most of the case row blank.
    Wait-Qa 'narrow case columns fill the available row width' {
        $row = @(Get-DataGridRows 'EvaluationGrid')[0]
        $condition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ClassNameProperty, 'DataGridCell')
        $visible = @($row.FindAll([Windows.Automation.TreeScope]::Descendants, $condition) | Where-Object { !$_.Current.IsOffscreen })
        if ($visible.Count -eq 3 -and $visible[-1].Current.BoundingRectangle.Right -ge $row.Current.BoundingRectangle.Right - 2) { $visible }
    } 5
}

function Test-CsvBoundary {
    $body = $preset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $body.title = '합성 파일 점검 · 미평가 입력'
    $created = Api-Qa Post '/changes' analyst $body
    $path = "/changes/$($created.change_id)/evaluation-runs"
    $null = Api-Qa Post $path analyst @{ suite_version_id = $created.suite_version_id; case_inputs = @($preset.case_inputs) } 1
    Refresh-Workbench
    Activate-Case $body.title
    Wait-Qa 'saved PASS to protect' { (Find-Ui 'SubmitButton').Current.IsEnabled } | Out-Null
    $screen = [Windows.Forms.Screen]::FromHandle($mainWindow).WorkingArea
    $dpi = [CaseProofQaWindow]::GetDpiForWindow($mainWindow)
    Assert-Qa ([CaseProofQaWindow]::SetWindowPos($mainWindow, [IntPtr]::Zero, $screen.Left + 8, $screen.Top + 8,
        [int](768 * $dpi / 96), [Math]::Min(820, $screen.Height - 16), 0x14)) 'Could not narrow the CSV workspace.'
    $file = Join-Path $practice 'incomplete.csv'
    'case_id,claim_days,case_context' | Set-Content -LiteralPath $file -Encoding utf8
    Select-CsvFile $file
    Wait-Qa 'incomplete CSV diagnostics' { Test-VisibleUi 'CsvErrorsGrid' } | Out-Null
    Invoke-Ui 'CancelDialogButton'
    Wait-Qa 'earlier PASS blocked' { (Read-Ui 'DecisionStatus') -match 'CSV' } | Out-Null
    Test-TouchTargets @('SearchInput', 'PreviewCsvButton', 'ExportCsvButton', 'NextCaseButton', 'SubmitButton', 'EvaluateButton')
    try { $columns = Get-NarrowCaseCells }
    finally { Capture-Desktop '21-native-csv-compact-workspace.png' }
    $csvToolsAligned = (Find-Ui 'CaseFilterInput').Current.BoundingRectangle.Top -eq (Find-Ui 'ExportCsvButton').Current.BoundingRectangle.Top
    $widths = @($columns | ForEach-Object { $_.Current.BoundingRectangle.Width })
    Assert-Qa $csvToolsAligned 'The 768 DIP CSV toolbar did not fit in one row.'
    Mark-Qa "The compact CSV tools fit in one row. Visible column widths were $($widths -join ', ') px."
    # The compact case tab places the inspector inline. History exposes
    # the existing request-evidence button in its normal side pane.
    Select-Ui (Find-Ui 'HistoryTab')
    if (!(Test-VisibleUi 'EvidenceButton')) { Invoke-Ui 'ToggleProofButton' }
    Invoke-Ui 'EvidenceButton'
    Wait-Qa 'current evidence reopened' { (Read-Ui 'StatusText') -match '현재 개정의 승인 조건' } | Out-Null
    Assert-Qa (!(Find-Ui 'SubmitButton').Current.IsEnabled -and (Read-Ui 'DecisionStatus') -match 'CSV') 'Opening the evidence silently cleared the unrecorded CSV warning and re-enabled the old PASS.'
    Refresh-Workbench
    Select-Ui (Find-Ui 'EvaluationTab')
    Assert-Qa ((Find-Ui 'SubmitButton').Current.IsEnabled) 'Explicit refresh did not restore the previous passing record.'
    $replacement = Join-Path $practice 'next-read.json'
    @{ path = "/api/v1$path/preview-csv"; status = 403; error = 'FORBIDDEN' } | ConvertTo-Json |
        Set-Content -LiteralPath $replacement -Encoding utf8
    Select-CsvFile $file
    Wait-Qa 'access withdrawn during preview' { (Test-VisibleUi 'TokenInput') -and !(Test-VisibleUi 'CsvErrorsGrid') } | Out-Null
    Assert-Qa (!(Test-VisibleUi 'ExportCsvButton') -and !(Test-VisibleUi 'SubmitButton')) 'CSV data or submission remained available after access withdrawal.'
    # A duplicated suite cannot identify a single source for export.
    @{ path = '/api/v1/workspace'; data = @{ actor = $catalog.actor; capabilities = $catalog.capabilities;
        request_context = ('a' * 64); presets = @($preset,$preset) } } | ConvertTo-Json -Depth 14 |
        Set-Content -LiteralPath $replacement -Encoding utf8
    Login-Role 'analyst'
    Activate-Case $body.title
    Assert-Qa (!(Test-VisibleUi 'ExportCsvButton') -and !(Test-Path -LiteralPath $replacement)) 'Ambiguous registered cases must not expose a template.'
    Mark-Qa 'CSV warnings outlive evidence navigation. Access withdrawal and an ambiguous registered suite removed export controls.'
}

function Test-ManualInputs {
    $body = $preset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $body.title = '합성 수동 평가 · 기본값 출처 확인'
    $created = Api-Qa Post '/changes' analyst $body
    $path = "/changes/$($created.change_id)/evaluation-runs"
    $recorded = $preset.case_inputs[0] | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $recorded.claim_days = 0
    $null = Api-Qa Post $path analyst @{ suite_version_id = $created.suite_version_id; case_inputs = @($recorded) } 1
    $replacement = Join-Path $practice 'next-read.json'
    $blocked = @{}
    foreach ($variant in @('duplicate', 'snapshot', 'invalid-default', 'other-pack')) {
        $other = $preset | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
        $other.case_inputs[0].claim_days = 9999
        $items = @($other)
        switch ($variant) {
            'duplicate' { $items += $preset }
            'snapshot' { $other.create_body.candidate_snapshot_id = [guid]::NewGuid().ToString('D') }
            'invalid-default' { $other.case_inputs[0].claim_days = '24' }
            'other-pack' {
                $other.pack_id = $other.create_body.pack_version_id = 'other-registered-pack'
                $items += $preset
            }
        }
        @{ path = '/api/v1/workspace'; data = @{ actor = $catalog.actor; capabilities = $catalog.capabilities;
            request_context = ('a' * 64); presets = $items } } | ConvertTo-Json -Depth 18 |
            Set-Content -LiteralPath $replacement -Encoding utf8
        Login-Role 'analyst'
        Activate-Case $body.title
        Wait-Qa 'stored assessment remains readable' {
            (Read-Ui 'ReviewSignal') -match '실패 1' -and (Find-Ui 'RefreshButton').Current.IsEnabled
        } | Out-Null
        Assert-Qa (!(Test-Path -LiteralPath $replacement)) 'The intended catalog was not loaded.'
        if ($variant -ne 'other-pack') {
            $blocked[$variant] = !(Find-Ui 'EvaluateButton').Current.IsEnabled -and
                !(Find-Ui 'PreviewCsvButton').Current.IsEnabled -and !(Test-VisibleUi 'ExportCsvButton') -and
                (Read-Ui 'DecisionStatus') -match '등록 사례'
            if ($variant -eq 'duplicate') { Capture-Desktop '22-native-input-catalog-hold.png' }
        }
    }
    Invoke-Ui 'EvaluateButton'
    Wait-Qa 'registered day entry' { Test-VisibleUi 'EvaluationInput0' } | Out-Null
    $days = Read-Ui 'EvaluationInput0'
    Invoke-Ui 'CancelDialogButton'
    Wait-Qa 'manual form closed' { !(Test-VisibleUi 'EvaluationInput0') } | Out-Null
    Assert-Qa (!$blocked.ContainsValue($false) -and $days -eq '24' -and (Test-VisibleUi 'ExportCsvButton')) "Catalog mismatch (duplicate blocked=$($blocked.duplicate), snapshot blocked=$($blocked.snapshot), invalid days blocked=$($blocked['invalid-default']), expected 24 days from the matching pack, saw $days)."
    Mark-Qa 'Manual and CSV input require the same exact pack, suite and snapshots. The matching pack can follow an unrelated pack.'

    Login-Role 'analyst'
    Activate-Case $body.title
    Invoke-Ui 'EvaluateButton'
    Wait-Qa 'manual defaults for the matched pack' { (Read-Ui 'EvaluationInput0') -eq '24' } | Out-Null
    $dialog = [CaseProofQaWindow]::VisibleWindows($app.Id) | Where-Object { $_ -ne $mainWindow } | Select-Object -First 1
    $text = Get-DataRowText ([Windows.Automation.AutomationElement]::FromHandle($dialog))
    Assert-Qa ($text.Contains($body.pack_version_id) -and $text.Contains($created.change_id.Substring(0,8)) -and
        $text -match '기본값' -and $text -match 'CSV') 'The manual form did not distinguish defaults from stored and CSV inputs.'
    Capture-Desktop '23-native-manual-defaults.png' $dialog
    Test-TouchTargets @('EvaluationInput0', 'EvaluationConfirmButton', 'CancelDialogButton') $dialog
    Invoke-Ui 'EvaluationConfirmButton'
    Wait-Qa 'manual evaluation saved and ready for separate submission' {
        (Read-Ui 'ChangeMeta') -match '개정 3' -and (Find-Ui 'SubmitButton').Current.IsEnabled
    } | Out-Null
    $events = Get-Content -LiteralPath (Join-Path $practice 'http-events.jsonl') | ConvertFrom-Json
    Assert-Qa (@($events | Where-Object { $_.method -eq 'POST' -and $_.path -eq "/api/v1$path" }).Count -eq 2) 'A cancelled or ambiguous draft created an extra evaluation.'
    Mark-Qa 'The manual form identifies the registered defaults. Confirmation saved one new assessment and kept submission separate.'
}

function Test-RecoverySwap {
    $targets = foreach ($title in @('합성 검토 · 첫 번째 요청', '합성 검토 · 두 번째 요청')) {
        $body = $preset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
        $body.title = $title
        $created = Api-Qa Post '/changes' analyst $body
        $path = "/changes/$($created.change_id)"
        $null = Api-Qa Post "$path/evaluation-runs" analyst @{
            suite_version_id = $created.suite_version_id; case_inputs = @($preset.case_inputs)
        } 1
        $null = Api-Qa Post "$path/submit" analyst @{} 2
        $null = Api-Qa Post "$path/domain-decision" reviewer @{ decision = 'APPROVE'; reason = '합성 사례의 적용 기준일을 검토했습니다.' } 3
        $created
    }
    Login-Role 'approver'
    Activate-Case $targets[0].title
    New-Item -ItemType File -Path (Join-Path $practice 'drop-next-release') | Out-Null
    Confirm-NativeDecision '첫 번째 승인 사유는 복구 요약에서 제외합니다.'
    Wait-Qa 'first window pending result' { (Find-Ui 'RecoveryButton').Current.IsEnabled } | Out-Null
    $firstSummary = Read-Ui 'DecisionStatus'
    $firstApp = $app
    $firstWindow = $mainWindow
    try {
        Start-Desktop
        Login-Role 'approver'
        Invoke-Ui 'RecoveryButton'
        Wait-Qa 'second window recovered the first result' {
            !(Test-VisibleUi 'RecoveryButton') -and (Read-Ui 'ChangeTitle') -eq $targets[0].title
        } | Out-Null
        Activate-Case $targets[1].title
        New-Item -ItemType File -Path (Join-Path $practice 'reject-next-release-before-forward') | Out-Null
        Confirm-NativeDecision '두 번째 승인 사유도 복구 요약에 노출되지 않아야 합니다.'
        Wait-Qa 'different uncommitted approval pending in the other process' {
            (Find-Ui 'RecoveryButton').Current.IsEnabled
        } | Out-Null
    } finally {
        if ($app -and $app.Id -ne $firstApp.Id) { Stop-Desktop }
        $script:app = $firstApp
        $script:mainWindow = $firstWindow
    }
    Assert-Qa ((Read-Ui 'DecisionStatus') -eq $firstSummary) 'Window A no longer had its original rendered intent.'
    $intent = Get-ChildItem -LiteralPath $env:CASEPROOF_DESKTOP_STATE_DIR -Filter '*.bin' -File
    $digest = (Get-FileHash -LiteralPath $intent.FullName).Hash
    $events = Join-Path $practice 'http-events.jsonl'
    $offset = (Get-Item -LiteralPath $events).Length
    Invoke-Ui 'RecoveryButton'
    Wait-Qa 'stale recovery click handled' {
        (Find-Ui 'RefreshButton').Current.IsEnabled -and (Read-Ui 'StatusText') -match '다른 창|원래 요청의 저장 결과를 확인했습니다'
    } | Out-Null
    Assert-Qa ((Get-Item -LiteralPath $events).Length -eq $offset) 'A stale recovery click looked up or submitted a different approval.'
    Assert-Qa ((Get-FileHash -LiteralPath $intent.FullName).Hash -eq $digest) 'The replacement approval was deleted or rewritten.'
    $secondSummary = Read-Ui 'DecisionStatus'
    Assert-Qa ($firstSummary.Contains($targets[0].change_id.Substring(0, 8)) -and
        $secondSummary.Contains($targets[1].change_id.Substring(0, 8)) -and $secondSummary -match '승인' -and
        $secondSummary -match '개정 4' -and "$firstSummary $secondSummary" -notmatch '승인 사유|[0-9a-f]{8}-[0-9a-f]{4}') 'The changed-intent summary must identify the target and action without sharing a body or full key.'
    Capture-Desktop '15-native-recovery-target-changed.png'
    Invoke-Ui 'RecoveryButton'
    Wait-Qa 'explicit recovery of the newly displayed second approval' {
        !(Test-VisibleUi 'RecoveryButton') -and (Read-Ui 'ChangeTitle') -eq $targets[1].title
    } | Out-Null
    $writes = @(Get-Content -LiteralPath $events | ConvertFrom-Json | Where-Object { $_.path -eq "/api/v1/changes/$($targets[1].change_id)/release-decision" })
    Assert-Qa ($writes.Count -eq 1 -and $writes[0].status -eq 200 -and !(Test-Path -LiteralPath $intent.FullName)) 'Explicit retry did not save exactly once and clear its own intent.'
    Mark-Qa 'Two app processes exchanged pending approvals. A stale click made no request and left the replacement untouched. A new explicit click committed it once.'
}

function Test-CorrectionFlow {
    $body = $preset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $body.title = '합성 제출 기준 · 반려 원본'
    $created = Api-Qa Post '/changes' analyst $body
    $path = "/changes/$($created.change_id)"
    $null = Api-Qa Post "$path/evaluation-runs" analyst @{ suite_version_id = $created.suite_version_id; case_inputs = @($preset.case_inputs) } 1
    $null = Api-Qa Post "$path/submit" analyst @{} 2
    $reason = '제출 기한의 적용 기준일과 조항 버전을 확인해 주세요.'
    $null = Api-Qa Post "$path/domain-decision" reviewer @{ decision = 'REJECT'; reason = $reason } 3
    Refresh-Workbench
    Invoke-Ui 'ShowRejections'
    Activate-Case $body.title
    Assert-Qa ((Read-Ui 'ProofContent') -match [regex]::Escape($reason)) 'The rejected original did not explain its recorded reason.'
    Invoke-Ui 'CorrectButton'
    Wait-Qa 'rejection reason in the native correction prompt' {
        (Read-Ui 'DecisionContext') -match [regex]::Escape($reason)
    } | Out-Null
    $childTitle = '합성 제출 기준 · 기한 적용일 보완'
    Set-Ui 'NewChangeTitleInput' $childTitle
    Invoke-Ui 'NewChangeConfirmButton'
    Wait-Qa 'linked corrective draft' {
        (Read-Ui 'ChangeTitle') -eq $childTitle -and (Test-VisibleUi 'OpenOriginalButton')
    } | Out-Null
    Assert-Qa ((Read-Ui 'QueueSummary') -match '검색 결과 1건' -and (Test-VisibleUi 'RevealQueueSelectionButton')) 'A hidden draft lost its queue context.'
    Capture-Desktop '11-native-correction-outside-filter.png'
    Invoke-Ui 'OpenOriginalButton'
    Wait-Qa 'rejected original restored without changing the active queue filter' {
        (Read-Ui 'ChangeTitle') -eq $body.title -and (Read-Ui 'ProofContent') -match [regex]::Escape($reason) -and
            !(Test-VisibleUi 'RevealQueueSelectionButton') -and (Test-VisibleUi 'OpenCorrectionButton')
    } | Out-Null
    Capture-Desktop '12-native-rejection-reason.png'
    Invoke-Ui 'OpenCorrectionButton'
    Wait-Qa 'return to the same corrective draft' { (Read-Ui 'ChangeTitle') -eq $childTitle } | Out-Null
    Invoke-Ui 'RevealQueueSelectionButton'
    Wait-Qa 'all requests including the active correction are visible' {
        (Read-Ui 'QueueSummary') -match '전체 4건' -and !(Test-VisibleUi 'RevealQueueSelectionButton')
    } | Out-Null
    $draft = @(Api-Qa Get '/changes' analyst) | Where-Object title -eq $childTitle
    $corrected = (Api-Qa Get "/changes/$($draft.change_id)" analyst).snapshot
    $original = (Api-Qa Get $path analyst).snapshot
    Assert-Qa ($corrected.parent_relation -eq 'CORRECTS_REJECTED' -and $corrected.parent_change_id -eq $created.change_id -and
        $corrected.revision -eq 1 -and $original.revision -eq 4 -and $original.status -eq 'REJECTED') 'Correction navigation changed the saved parent or child.'
    Mark-Qa 'Reviewers see the recorded rejection; analysts can return between linked requests and reveal a filtered-out draft without changing either record.'
}

function Test-DayComparison {
    $body = $preset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $body.title = '합성 평가 · 0일 경계 확인'
    $created = Api-Qa Post '/changes' analyst $body
    $inputs = @(ConvertTo-Json -InputObject $preset.case_inputs -Depth 18 | ConvertFrom-Json -AsHashtable)
    $inputs[0].claim_days = 0
    $run = (Api-Qa Post "/changes/$($created.change_id)/evaluation-runs" analyst @{
        suite_version_id = $created.suite_version_id
        case_inputs = $inputs
    } 1).run
    Assert-Qa ($run.case_results[0].verdict -eq 'FAIL') 'Expected the zero-day synthetic result to fail.'
    Refresh-Workbench
    Activate-Case $body.title
    Wait-Qa 'selected result' { (Read-Ui 'SelectedOutcome') -eq '실패' } | Out-Null
    Assert-Qa ((Read-Ui 'CaseActualDays') -eq '0일') 'A stored zero-day result was missing from the inspector.'
    $path = "/changes/$($created.change_id)/evaluation-runs/$($run.id)/day-comparison"
    $report = Api-Qa Get $path analyst
    $days = $report.cases[0]
    Assert-Qa ($days.status -eq 'AVAILABLE' -and (Read-Ui 'CaseExpectedDays') -eq "$($days.expected_days)일" -and
        (Read-Ui 'CaseFindingText') -match "$(-$days.delta_days)일 (적|짧)") 'The saved magnitude or direction was incorrect.'
    $actualBar = Find-Ui 'CaseActualBar'
    $expectedBar = Find-Ui 'CaseExpectedBar'
    Assert-Qa ($actualBar -and $expectedBar -and !$actualBar.Current.IsOffscreen -and !$expectedBar.Current.IsOffscreen) 'Missing the selected case day comparison on a wide screen.'
    $actualRange = $actualBar.GetCurrentPattern([Windows.Automation.RangeValuePattern]::Pattern).Current
    $expectedRange = $expectedBar.GetCurrentPattern([Windows.Automation.RangeValuePattern]::Pattern).Current
    Assert-Qa ($actualRange.Value -eq 0 -and $expectedRange.Value -eq $days.expected_days -and
        $actualRange.Maximum -eq $expectedRange.Maximum) 'A zero-day answer or its shared axis is incorrect.'
    $grid = (Find-Ui 'EvaluationGrid').Current.BoundingRectangle
    foreach ($name in @('CaseActualDays', 'CaseExpectedDays')) {
        $value = (Find-Ui $name).Current
        Assert-Qa (!$value.IsOffscreen -and $value.BoundingRectangle.Width -gt 0 -and $value.BoundingRectangle.Right -le $grid.Right) "The visible $name value extends beyond its case grid."
    }
    Capture-Desktop '10-native-zero-day-result.png'
    $invalid = $report | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $invalid.cases[0].delta_days++
    $replacement = Join-Path $practice 'next-read.json'
    foreach ($variant in @(
        @{ data = $invalid; expected = '일치하지' },
        @{ status = 404; error = 'NOT_FOUND'; expected = '일수' },
        @{ status = 409; error = 'EVIDENCE_RECORD_TAMPERED'; expected = '무결성' }
    )) {
        $variant.path = "/api/v1$path"
        $variant | ConvertTo-Json -Depth 18 | Set-Content -LiteralPath $replacement -Encoding utf8
        Invoke-Ui 'RefreshButton'
        Wait-Qa "day response $($variant.status)" {
            !(Test-Path -LiteralPath $replacement) -and (Find-Ui 'RefreshButton').Current.IsEnabled
        } | Out-Null
        Assert-Qa (!(Test-VisibleUi 'CaseActualDays')) 'An unverified number remained on screen.'
        if ($variant.status -eq 409) {
            Assert-Qa ((Read-Ui 'StatusText') -match $variant.expected -and !(Test-VisibleUi 'SubmitButton') -and
                (Read-Ui 'ChangeTitle') -ne $body.title) 'The integrity error left the affected request active.'
        } else {
            Assert-Qa ((Read-Ui 'ProofContent') -match $variant.expected -and (Read-Ui 'SelectedOutcome') -eq '실패') 'Missing numbers hid a saved verdict or had no explanation.'
        }
    }
    Mark-Qa 'Zero days, signed difference, inconsistent arithmetic, missing endpoint and integrity failures are distinguished.'
}

function Test-EvidenceBinding {
    $body = $preset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $body.title = '합성 조항 근거 연결 확인'
    $created = Api-Qa Post '/changes' analyst $body
    $inputs = @(ConvertTo-Json -InputObject $preset.case_inputs -Depth 18 | ConvertFrom-Json -AsHashtable)
    $inputs[0].claim_days++
    $run = (Api-Qa Post "/changes/$($created.change_id)/evaluation-runs" analyst @{
        suite_version_id = $created.suite_version_id
        case_inputs = $inputs
    } 1).run
    $path = "/changes/$($created.change_id)/evaluation-runs/$($run.id)/coverage"
    $report = Api-Qa Get $path analyst
    Assert-Qa ($report.cases.Count -eq 1 -and $report.cases[0].verdict -eq 'FAIL') 'Expected a real single failed case.'
    Refresh-Workbench
    Activate-Case $body.title
    Wait-Qa 'verified clause before swapping the next response' { (Read-Ui 'ProofContent') -match 'L-1.+v1' } | Out-Null
    $variants = [ordered]@{
        'wrong revision' = { $bad.recorded_revision++ }
        'different run input' = { $bad.run_input_sha256 = 'e' * 64 }
        'different version' = { $bad.suite_version_id = [guid]::NewGuid().ToString() }
        'duplicate case' = { $bad.cases += @($bad.cases[0]) }
        'different verdict' = { $bad.cases[0].verdict = 'PASS' }
        'inconsistent completion' = { $bad.cases[0].complete = $false }
        'different error' = { $bad.cases[0].error_code = 'ADAPTER_ERROR' }
        'ambiguous rule' = { $bad.cases[0].candidates += @($bad.cases[0].candidates[0]) }
    }
    foreach ($variant in $variants.GetEnumerator()) {
        $bad = $report | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
        & $variant.Value
        $replacement = Join-Path $practice 'next-read.json'
        @{ path = "/api/v1$path"; data = $bad } | ConvertTo-Json -Depth 18 | Set-Content -LiteralPath $replacement -Encoding utf8
        Invoke-Ui 'RefreshButton'
        Wait-Qa "loaded response for $($variant.Key)" {
            !(Test-Path -LiteralPath $replacement) -and (Find-Ui 'RefreshButton').Current.IsEnabled -and (Read-Ui 'ChangeTitle') -eq $body.title
        } | Out-Null
        $proof = Read-Ui 'ProofContent'
        Assert-Qa ($proof -match '일치하지' -and $proof -notmatch 'L-1|적격한 조항' -and (Read-Ui 'SelectedOutcome') -eq '실패') "Unrelated clause evidence displayed for $($variant.Key)."
    }
    Refresh-Workbench
    Wait-Qa 'fresh clause evidence after a mismatched response' { (Read-Ui 'ProofContent') -match 'L-1.+v1' } | Out-Null
    Mark-Qa 'A mismatched coverage reply never replaces the real verdict or contributes a clause. A fresh read restores the verified clause.'
}

function Test-MixedCaseNavigation($MixedPreset, [switch]$LayoutOnly) {
    $title = '합성 제출 기한 검토 · 실패 1건과 미확정 1건'
    $request = $MixedPreset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $request.title = $title
    $created = Api-Qa Post '/changes' analyst $request
    $edited = @(ConvertTo-Json -InputObject $MixedPreset.case_inputs -Depth 18 | ConvertFrom-Json -AsHashtable)
    $edited[0].claim_days++
    $edited[1].case_context.incident_date = $null
    $run = (Api-Qa Post "/changes/$($created.change_id)/evaluation-runs" analyst @{
        suite_version_id = $created.suite_version_id
        case_inputs = $edited
    } 1).run
    Assert-Qa (@($run.case_results | Where-Object verdict -eq 'FAIL').Count -eq 1 -and
        @($run.case_results | Where-Object verdict -eq 'INCONCLUSIVE').Count -eq 1 -and
        @($run.case_results | Where-Object verdict -eq 'PASS').Count -eq 2) 'The mixed fixture does not contain its real stored outcomes.'
    Refresh-Workbench
    Activate-Case $title
    Select-Ui (Wait-Qa 'mixed evaluation tab' { Find-Ui 'EvaluationTab' })
    Wait-Qa 'all four stored cases rendered in the native grid' {
        @(Get-DataGridRows 'EvaluationGrid').Count -eq 4 -and [bool](Read-Ui 'CaseFilterSummary')
    } | Out-Null
    Select-EvaluationCase 'qa-1-window-failed'
    Wait-Qa 'failed case and actual L-1 coverage' {
        (Read-Ui 'ProofStatus') -match 'qa-1-window-failed' -and (Read-Ui 'ProofContent') -match 'L-1.+v1'
    } | Out-Null
    Capture-Desktop '08-native-mixed-outcomes-wide.png'
    Assert-Qa ((Read-Ui 'AttentionTotal') -eq '확인 필요 2건') 'The attention summary must combine the failed and inconclusive cases.'
    Assert-Qa ((Read-Ui 'SelectedOutcome') -eq '실패') 'The evidence verdict must match the selected case.'
    Assert-Qa (!(Test-VisibleUi 'CaseActualDays') -and (Read-Ui 'ProofContent') -match '일수가 기록되지' -and
        (Read-Ui 'CaseFindingText') -match '기준과 다릅니다') 'An unrecorded measurement should explain the outcome without manufacturing a number.'
    Test-WideWorkflowBounds
    if ($LayoutOnly) { return }
    Select-CaseFilter 'CaseFilterAttention'
    Wait-Qa 'only two cases remain in attention filter' { @(Get-DataGridRows 'EvaluationGrid').Count -eq 2 } | Out-Null
    Assert-Qa ((Read-Ui 'AttentionTotal') -eq '확인 필요 2건' -and (Read-Ui 'ReviewSignal') -match '검증 4건') 'A filter must not shrink the saved run summary.'
    Select-EvaluationCase 'qa-1-window-failed'
    Invoke-Ui 'NextCaseButton'
    try {
        Wait-Qa 'native next-case navigation selected the inconclusive case' {
            (Read-Ui 'ProofStatus') -match 'qa-2-context-uncertain' -and (Read-Ui 'ProofContent') -match '조항\s*·\s*버전\s+미확정'
        } | Out-Null
    } catch {
        Capture-Desktop 'mixed-next-case-failure.png'
        Write-Host "Next-case proof status: $(Read-Ui 'ProofStatus')"
        Write-Host "Next-case proof: $(Read-Ui 'ProofContent')"
        foreach ($candidate in @(Get-DataGridRows 'EvaluationGrid')) {
            $selection = [Windows.Automation.SelectionItemPattern]$candidate.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern)
            Write-Host "Selected $($selection.Current.IsSelected): $(Get-DataRowText $candidate)"
        }
        throw
    }
    Wait-Qa 'next-case navigation ends at the last attention case' {
        $control = Find-Ui 'NextCaseButton'
        $control -and !$control.Current.IsEnabled
    } | Out-Null
    Assert-Qa (!(Test-VisibleUi 'CaseActualDays') -and (Read-Ui 'CaseFindingText') -match '필수 기준일') 'The inconclusive case needs its actual missing-date reason without a measurement.'
    Select-CaseFilter 'CaseFilterPass'
    Wait-Qa 'passing case filter cleared the excluded case proof' {
        $rows = @(Get-DataGridRows 'EvaluationGrid')
        $status = Read-Ui 'ProofStatus'
        $proof = Read-Ui 'ProofContent'
        $rows.Count -eq 2 -and $status -notmatch 'qa-[12]-' -and $proof -notmatch 'qa-[12]-'
    } | Out-Null
    $draft = Api-Qa Get "/changes/$($created.change_id)" analyst
    Assert-Qa ($draft.snapshot.revision -eq 2 -and $draft.snapshot.status -eq 'DRAFT' -and
        $draft.latest_run.id -eq $run.id) 'Moving between evidence cases changed the stored request.'
    Select-CaseFilter 'CaseFilterAll'
    Mark-Qa 'A real mixed evaluation can filter cases and advance to the next inconclusive result without retaining stale proof or writing a decision.'
}

function Test-NarrowInlineEvidence {
    $screen = [Windows.Forms.Screen]::FromHandle($mainWindow).WorkingArea
    $dpi = [CaseProofQaWindow]::GetDpiForWindow($mainWindow)
    $width = [Math]::Min(1040, [int][Math]::Floor(768 * $dpi / 96))
    Assert-Qa ([CaseProofQaWindow]::SetWindowPos($mainWindow, [IntPtr]::Zero, $screen.Left + 8, $screen.Top + 8, $width, [Math]::Min(820, $screen.Height - 16), 0x14)) 'Could not exercise the inline-proof width.'
    Select-Ui (Wait-Qa 'evaluation tab while narrow' { Find-Ui 'EvaluationTab' })
    Select-EvaluationCase 'harbor-base'
    $inline = Wait-Qa 'visible inline evidence below the selected case' {
        $element = Find-Ui 'InlineEvidenceText'
        $proof = Read-Ui 'InlineEvidenceText'
        if ($element -and !$element.Current.IsOffscreen -and $proof -match 'H-1.+v1') { $element }
    }
    try {
        $cells = Get-NarrowCaseCells
    } catch {
        Capture-Desktop 'narrow-geometry-failure.png'
        $row = @(Get-DataGridRows 'EvaluationGrid')[0]
        foreach ($child in $row.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)) {
            Write-Host "$($child.Current.ClassName) $($child.Current.BoundingRectangle)"
        }
        throw
    }
    $frame = [CaseProofQaWindow+Rect]::new()
    Assert-Qa ([CaseProofQaWindow]::GetVisibleFrame($mainWindow, [ref]$frame)) 'Could not measure the inline-proof frame.'
    $bounds = $inline.Current.BoundingRectangle
    $action = (Find-Ui 'ApproveButton').Current.BoundingRectangle
    foreach ($label in @('CaseActualDays', 'CaseExpectedDays')) {
        $value = (Find-Ui $label).Current
        Assert-Qa (!$value.IsOffscreen -and $value.BoundingRectangle.Width -gt 0 -and $value.BoundingRectangle.Right -le $frame.Right -and
            $value.BoundingRectangle.Bottom -lt $action.Top) "The narrow inspector clipped $label."
    }
    Assert-Qa (!(Test-VisibleUi 'ProofContent') -and $bounds.Top -lt $action.Top -and $bounds.Left -ge $frame.Left -and
        $bounds.Right -le $frame.Right) 'Narrow evidence overlays the case grid, decision rail, or native frame.'
    $script:inlineEvidenceBounds = [ordered]@{
        window_width_dip = [Math]::Round(($frame.Right - $frame.Left) * 96 / $dpi, 1)
        width = $bounds.Width
        height = $bounds.Height
        y = $bounds.Top - $frame.Top
        action_y = $action.Top - $frame.Top
        cell_widths = @($cells | ForEach-Object { $_.Current.BoundingRectangle.Width })
    }
    Capture-Desktop '09-native-inline-case-evidence.png'
    Mark-Qa 'At the native narrow breakpoint, the stored clause appears inside the selected case row and the decision remains visible.'
}

function Test-TouchLayout {
    Wait-Qa 'workbench summary' { (Read-Ui 'QueueTotal') -eq '2' } | Out-Null
    Capture-Desktop '00-native-workspace.png'
    Test-TouchTargets @('ShowAllRequests', 'ShowDrafts')
    Test-MixedCaseNavigation ($catalog.presets | Where-Object id -eq 'qa-review-cases') -LayoutOnly
    Test-TouchTargets @('ToggleQueueButton', 'ToggleProofButton', 'RefreshButton', 'SearchInput', 'NewChangeButton',
        'SwitchRoleButton', 'FilterInput', 'OverviewTab', 'EvaluationTab', 'ComparisonTab', 'HistoryTab',
        'CaseFilterInput', 'NextCaseButton', 'PreviewCsvButton', 'EvaluateButton', 'SubmitButton',
        'EvidenceButton', 'CopyReferenceButton')
    $sample = $catalog.presets | Where-Object id -eq 'harbor'
    $body = $sample.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $body.title = $approvedTitle
    $created = Api-Qa Post '/changes' analyst $body
    $path = "/changes/$($created.change_id)"
    $changed = @(ConvertTo-Json -InputObject $sample.case_inputs -Depth 18 | ConvertFrom-Json -AsHashtable)
    $changed[0].claim_days++
    $null = Api-Qa Post "$path/evaluation-runs" analyst @{ suite_version_id = $created.suite_version_id; case_inputs = $changed } 1
    $null = Api-Qa Post "$path/evaluation-runs" analyst @{ suite_version_id = $created.suite_version_id; case_inputs = @($sample.case_inputs) } 2
    $null = Api-Qa Post "$path/submit" analyst @{} 3
    $null = Api-Qa Post "$path/domain-decision" reviewer @{
        decision = 'APPROVE'; reason = '합성 모음의 두 저장 평가를 비교하고, 마지막 평가의 답변 일수와 조항 기준이 일치하는지 확인했습니다.'
    } 4
    Login-Role 'approver'
    Activate-Case $approvedTitle
    Select-Ui (Find-Ui 'ComparisonTab')
    Wait-Qa 'visible revision references' { @(Get-DataGridRows 'ComparisonGrid').Count -gt 0 } | Out-Null
    Capture-Desktop '14-native-current-references.png'
    Invoke-Ui 'OpenRunComparisonButton'
    Invoke-Ui 'CompareRunsConfirmButton'
    Wait-Qa 'saved day comparison labels' {
        (Test-VisibleUi 'CaseActualDays') -and (Test-VisibleUi 'CaseExpectedDays') -and (Test-VisibleUi 'ComparisonDayStatus')
    } | Out-Null
    Capture-Desktop '06-native-stored-run-comparison.png'
    Test-TouchTargets @('OpenRunComparisonButton', 'RunDiffVerdict', 'RunDiffChanged', 'RunDiffAttention', 'RunDiffAll')
    Select-Ui (Find-Ui 'HistoryTab')
    Wait-Qa 'recorded decisions' { @(Get-DataGridRows 'HistoryGrid').Count -gt 0 } | Out-Null
    Capture-Desktop '16-native-review-history.png'
    Test-NarrowInlineEvidence
    Test-NarrowDecisionBounds
    Test-TouchTargets @('ToggleQueueButton', 'ToggleProofButton', 'RefreshButton', 'SearchInput', 'SwitchRoleButton',
        'CaseFilterInput', 'NextCaseButton', 'ApproveButton', 'RejectButton')
    Invoke-Ui 'ApproveButton'
    Wait-Qa 'open review prompt' { Test-VisibleUi 'DecisionReasonInput' } | Out-Null
    $dialog = [CaseProofQaWindow]::VisibleWindows($app.Id) | Where-Object { $_ -ne $mainWindow } | Select-Object -First 1
    Capture-Desktop '10-native-decision-evidence.png' $dialog
    Test-TouchTargets @('DecisionReasonInput', 'CancelDialogButton', 'DecisionConfirmButton') $dialog
    Invoke-Ui 'CancelDialogButton'
    Mark-Qa 'UI Automation measured the login, wide case, narrow reviewer and dialog controls at 44 pt or larger.'
}

function Test-StoredComparison {
    $title = '합성 보관 평가 비교 · 기준 불일치와 개정 통과'
    $request = $preset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
    $request.title = $title
    $created = Api-Qa Post '/changes' analyst $request
    $edited = @(ConvertTo-Json -InputObject $preset.case_inputs -Depth 18 | ConvertFrom-Json -AsHashtable)
    $edited[0].claim_days++
    $path = "/changes/$($created.change_id)/evaluation-runs"
    $blocked = Api-Qa Post $path analyst @{ suite_version_id = $created.suite_version_id; case_inputs = $edited } 1
    $passed = Api-Qa Post $path analyst @{ suite_version_id = $created.suite_version_id; case_inputs = @($preset.case_inputs) } 2
    Assert-Qa ($blocked.run.gate_summary -eq 'BLOCK' -and $passed.run.gate_summary -eq 'PASS') 'Expected two real stored runs with different outcomes.'
    Refresh-Workbench
    Activate-Case $title
    if ($Scenario -contains 'Comparison') {
        Select-Ui (Wait-Qa 'comparison tab before choosing a pair' { Find-Ui 'ComparisonTab' })
        Assert-Qa ((Test-VisibleUi 'ComparisonGrid') -and @(Get-DataGridRows 'ComparisonGrid').Count -gt 0) 'The comparison tab opens on a blank work area.'
        Capture-Desktop '14-native-current-references.png'
    }
    Select-Ui (Wait-Qa 'saved evaluation history tab' { Find-Ui 'HistoryTab' })
    Invoke-Ui 'CompareRunsButton'
    if ($Scenario -contains 'Comparison') {
        $dayPath = "/api/v1$path/$($blocked.run.id)/day-comparison"
        Set-Content -LiteralPath (Join-Path $practice 'hold-day-read') -Value $dayPath -Encoding utf8
    }
    Invoke-Ui 'CompareRunsConfirmButton'
    if ($VerifyRedesign -or $Scenario -contains 'Comparison') {
        $shortLeft = $blocked.run.id.Substring(0, 8)
        $shortRight = $passed.run.id.Substring(0, 8)
        Wait-Qa 'comparison results in the main workbench rather than only the evidence inspector' {
            $summary = Read-Ui 'RunDiffSummary'
            $items = @(Get-DataGridRows 'RunDiffGrid')
            $summary -and $summary.Contains($shortLeft) -and $summary.Contains($shortRight) -and
                $items.Count -eq 1 -and (Get-DataRowText $items[0]) -match '실패.*통과'
        } | Out-Null
        $summary = Read-Ui 'RunDiffSummary'
        Assert-Qa (!$summary.Contains($blocked.run.id) -and !$summary.Contains($passed.run.id)) 'The default comparison contains full run IDs.'
        if ($Scenario -contains 'Comparison') {
            Assert-Qa (!(Test-VisibleUi 'ComparisonGrid')) 'Current references block the selected saved comparison.'
            $pendingDay = Join-Path $practice 'day-read-waiting'
            Wait-Qa 'held baseline day response' { Test-Path -LiteralPath $pendingDay } | Out-Null
            Assert-Qa ((Read-Ui 'RunDiffApplied') -match '판정 변경.*1건') 'Only changed verdicts should be shown initially.'
            Select-Ui (Find-Ui 'RunDiffAttention')
            Wait-Qa 'a passing target is absent from the attention filter' { Test-VisibleUi 'RunDiffEmpty' } | Out-Null
            New-Item -ItemType File -Path (Join-Path $practice 'release-day-read') | Out-Null
            Wait-Qa 'released delayed comparison read' { !(Test-Path -LiteralPath $pendingDay) } | Out-Null
            Assert-Qa (!(Test-VisibleUi 'ComparisonDayStatus') -and !(Test-VisibleUi 'CaseActualDays')) 'A filtered-out comparison displayed delayed day readings.'
            Select-Ui (Find-Ui 'RunDiffChanged')
            Wait-Qa 'two saved public day readings under the compared row' {
                (Read-Ui 'CaseActualDays') -eq "$($edited[0].claim_days)일" -and
                (Read-Ui 'CaseExpectedDays') -eq "$($preset.case_inputs[0].claim_days)일" -and (Read-Ui 'ComparisonDayStatus') -match '조항 기준'
            } 5 | Out-Null
        }
        Wait-Qa 'compared case clauses and the verified audit references' {
            $notes = Read-Ui 'RunDiffProof'
            $notes -match '근거 조항' -and $notes -match '감사 로그' -and $notes -match '개정 2' -and $notes -match '개정 3'
        } | Out-Null
        $toggle = Open-AuditDisclosure 'audit references for the stored comparison'
        Wait-Qa 'both exact retained comparison run IDs' {
            $evidence = Read-Ui 'ProofAuditContent'
            $evidence -and $evidence.Contains($blocked.run.id) -and $evidence.Contains($passed.run.id)
        } | Out-Null
        Close-AuditDisclosure $toggle
        Capture-Desktop '06-native-stored-run-comparison.png'
        Mark-Qa 'The main native comparison grid displays the real FAIL-to-PASS transition and audit retains both exact run IDs.'
        Select-Ui (Wait-Qa 'evaluation tab while comparing saved runs' { Find-Ui 'EvaluationTab' })
        Select-Ui (Wait-Qa 'return to the retained comparison grid' { Find-Ui 'ComparisonTab' })
        $toggle = Open-AuditDisclosure 'audit references after returning to the comparison tab'
        Wait-Qa 'both exact retained comparison run IDs after a tab roundtrip' {
            $evidence = Read-Ui 'ProofAuditContent'
            $evidence -and $evidence.Contains($blocked.run.id) -and $evidence.Contains($passed.run.id)
        } 4 | Out-Null
        $comparisonAudit = Read-Ui 'ProofAuditContent'
        Close-AuditDisclosure $toggle
        Mark-Qa 'Returning to a displayed comparison restores the exact two captured run IDs in its audit inspector.'
        Assert-Qa ((Read-Ui 'RunDiffSummary') -match '입력' -and (Read-Ui 'ProofContent') -match '실패\s*→\s*통과' -and
            $comparisonAudit.Contains($blocked.run.case_results[0].output_sha256) -and
            $comparisonAudit.Contains($passed.run.case_results[0].output_sha256)) 'The selected comparison case lacks its context reason, verdicts or saved output references.'
        if ($Scenario -contains 'Comparison') {
            $events = Get-Content -LiteralPath (Join-Path $practice 'http-events.jsonl') | ConvertFrom-Json
            foreach ($requested in @($dayPath, "/api/v1$path/$($passed.run.id)/day-comparison")) {
                Assert-Qa (@($events | Where-Object path -eq $requested).Count -eq 1) 'Moving through comparison views repeated a saved day lookup.'
            }
            $same = Api-Qa Post $path analyst @{ suite_version_id = $created.suite_version_id; case_inputs = @($preset.case_inputs) } 3
            Refresh-Workbench
            Invoke-Ui 'OpenRunComparisonButton'
            Invoke-Ui 'CompareRunsConfirmButton'
            Wait-Qa 'matching results explain an empty verdict filter' {
                (Test-VisibleUi 'RunDiffEmpty') -and (Read-Ui 'RunDiffApplied') -match '판정 변경.*0건'
            } | Out-Null
            Assert-Qa (!(Test-VisibleUi 'RunDiffProof')) 'Matching verdicts must not show a previous case inspector.'
            Select-Ui (Find-Ui 'RunDiffAll')
            Wait-Qa 'matching results remain inspectable in all cases' {
                $items = @(Get-DataGridRows 'RunDiffGrid')
                (Read-Ui 'RunDiffSummary') -match '달라진 사례\s+0건' -and $items.Count -eq 1 -and (Get-DataRowText $items[0]) -match '변경 없음'
            } | Out-Null
            Capture-Desktop '13-native-matching-runs.png'
            $reversed = Api-Qa Get "$path/compare?baseline_run_id=$($same.run.id)&candidate_run_id=$($passed.run.id)" analyst
            @{ path = "/api/v1$path/compare"; data = $reversed } | ConvertTo-Json -Depth 18 |
                Set-Content -LiteralPath (Join-Path $practice 'next-read.json') -Encoding utf8
            Invoke-Ui 'OpenRunComparisonButton'
            Invoke-Ui 'CompareRunsConfirmButton'
            Wait-Qa 'wrong baseline/candidate order rejected' { (Read-Ui 'StatusText') -match '일치하지' } | Out-Null
            $latest = Api-Qa Get "/changes/$($created.change_id)" analyst
            Assert-Qa ($latest.latest_run.id -eq $same.run.id -and $latest.snapshot.revision -eq 4) 'Comparing saved runs changed the active execution.'
            @{ path = "/api/v1$path/$($passed.run.id)/day-comparison"; status = 409; error = 'EVIDENCE_RECORD_TAMPERED' } |
                ConvertTo-Json | Set-Content -LiteralPath (Join-Path $practice 'next-read.json') -Encoding utf8
            Invoke-Ui 'OpenRunComparisonButton'
            Invoke-Ui 'CompareRunsConfirmButton'
            Wait-Qa 'unchanged evaluation opens with verdict filter' { Test-VisibleUi 'RunDiffEmpty' } | Out-Null
            Select-Ui (Find-Ui 'RunDiffAll')
            Wait-Qa 'integrity error withdrew the entire comparison' {
                (Read-Ui 'StatusText') -match '무결성' -and !(Test-VisibleUi 'RunDiffGrid') -and (Read-Ui 'ChangeTitle') -ne $title
            } | Out-Null
            Mark-Qa 'Unchanged cases remain inspectable, reversed references are rejected, and the latest stored run is unchanged.'
        }
        return
    }
    Wait-Qa 'stored evaluation comparison with verdict transition' {
        $proof = Read-Ui 'ProofContent'
        (Read-Ui 'ProofTitle') -eq '저장 평가 비교' -and $proof -match '실패\s*→\s*통과' -and
            $proof.Contains($blocked.run.id) -and $proof.Contains($passed.run.id)
    } | Out-Null
    Capture-Desktop '06-native-stored-run-comparison.png'
    Mark-Qa 'Native stored-run comparison displays both retained run IDs and the real FAIL to PASS transition.'
}

try {
    $backendLog = Join-Path $practice 'backend.log'
    $backendErrors = Join-Path $practice 'backend-errors.log'
    $service = Start-Process -FilePath $python -WorkingDirectory $root `
        -ArgumentList @('-u', '-m', 'scripts.windows_checks', 'desktop.qa.fixture', ('"' + $practice + '"')) `
        -WindowStyle Hidden -RedirectStandardOutput $backendLog -RedirectStandardError $backendErrors -PassThru
    $fixture = Wait-Qa 'disposable loopback API' {
        if ($service.HasExited) { throw "The synthetic API process exited. See $backendErrors" }
        $profile = Join-Path $practice 'fixture.json'
        if (!(Test-Path -LiteralPath $profile)) { return }
        $config = Get-Content -LiteralPath $profile -Raw | ConvertFrom-Json
        try { if ((Invoke-WebRequest -Uri ($config.url + '/v1') -TimeoutSec 2).StatusCode -eq 200) { $config } }
        catch [System.Net.Http.HttpRequestException] {}
        catch [System.Threading.Tasks.TaskCanceledException] {} # Retry inside the same startup deadline.
    } $StartupTimeoutSeconds
    $catalog = Api-Qa Get '/workspace' analyst
    $preset = $catalog.presets | Where-Object id -eq 'lantern'
    foreach ($label in @('합성 참고 요청 · 시행일 확인', '합성 참고 요청 · 출처 점검')) {
        $body = $preset.create_body | ConvertTo-Json -Depth 18 | ConvertFrom-Json -AsHashtable
        $body.title = $label
        $null = Api-Qa Post '/changes' analyst $body
    }

    Start-Desktop
    if ($VerifyRedesign -or $Scenario -contains 'TouchLayout') {
        Wait-Qa 'visible sign-in view' { Test-VisibleUi 'TokenInput' } | Out-Null
        Capture-Desktop '00-native-login.png'
        if ($Scenario -contains 'TouchLayout') { Test-TouchTargets @('EndpointInput', 'TokenInput', 'LoginButton') }
    }
    Login-Role 'analyst'
    if ($Scenario -notcontains 'All') {
        if ($Scenario -contains 'StaleDraft') { Test-StaleDraft }
        if ($Scenario -contains 'DraftConflicts') { Test-DraftConflicts }
        if ($Scenario -contains 'CsvReview') { Test-CsvReview }
        if ($Scenario -contains 'CsvBoundary') { Test-CsvBoundary }
        if ($Scenario -contains 'ManualInputs') { Test-ManualInputs }
        if ($Scenario -contains 'TouchLayout') { Test-TouchLayout }
        if ($Scenario -contains 'RecoverySwap') { Test-RecoverySwap }
        if ($Scenario -contains 'Corrections') { Test-CorrectionFlow }
        if ($Scenario -contains 'Evidence') { Test-EvidenceBinding }
        if ($Scenario -contains 'Comparison') { Test-StoredComparison }
        if ($Scenario -contains 'Days') { Test-DayComparison }
        return
    }
    if ($VerifyRedesign) {
        Wait-Qa 'the authorized queue and overview are ready' {
            (Read-Ui 'QueueSummary') -eq '전체 2건' -and (Read-Ui 'QueueTotal') -eq '2'
        } | Out-Null
        Capture-Desktop '00-native-workspace.png'
        Assert-Qa ((Read-Ui 'DraftCount') -eq '2') 'The starting workspace should show its two actual draft requests.'
        Invoke-Ui 'ShowDrafts'
        Wait-Qa 'draft filter applied' { (Read-Ui 'QueueSummary') -match '검색 결과 2건 / 전체 2건' } | Out-Null
        Invoke-Ui 'ShowAllRequests'
        Wait-Qa 'stage filter reset' { (Read-Ui 'QueueSummary') -eq '전체 2건' } | Out-Null
    }
    if ($AssertCaseControlsOnly) {
        Select-Ui (Wait-Qa 'evaluation tab' { Find-Ui 'EvaluationTab' })
        Assert-Qa ([bool](Find-Ui 'CaseFilterInput')) 'The native evaluation view does not expose its case filter.'
        Assert-Qa ([bool](Find-Ui 'NextCaseButton')) 'The native evaluation view does not expose next-case navigation.'
        Mark-Qa 'The evaluation view exposes case filtering and next-case navigation through UI Automation.'
        return
    }
    if ($VerifyRedesign) {
        Test-MixedCaseNavigation ($catalog.presets | Where-Object id -eq 'qa-review-cases')
    }
    Invoke-Ui 'NewChangeButton'
    Set-Ui 'NewChangeTitleInput' $approvedTitle
    Invoke-Ui 'NewChangeConfirmButton'
    Wait-Qa 'native-created request' { (Read-Ui 'ChangeTitle') -eq $approvedTitle } | Out-Null
    $changeId = (Api-Qa Get '/changes' analyst | Where-Object title -eq $approvedTitle).change_id
    Assert-Qa ([bool]$changeId) 'The new Windows request did not reach the real API.'
    Invoke-Ui 'EvaluateButton'
    $evaluation = Wait-Qa 'evaluation UI or committed evaluation' {
        $evaluationDialog = Find-Ui 'EvaluationConfirmButton'
        if ($evaluationDialog -and !$evaluationDialog.Current.IsOffscreen) { 'dialog' }
        elseif ((Api-Qa Get "/changes/$changeId" analyst).snapshot.revision -eq 2) { 'recorded' }
    }
    if ($evaluation -eq 'dialog') { Invoke-Ui 'EvaluationConfirmButton' }
    Wait-Qa 'persisted PASS evaluation' { (Api-Qa Get "/changes/$changeId" analyst).latest_run.gate_summary -eq 'PASS' } | Out-Null
    Invoke-Ui 'SubmitButton'
    Wait-Qa 'persisted independent review queue' { (Api-Qa Get "/changes/$changeId" analyst).snapshot.status -eq 'PENDING_DOMAIN_REVIEW' } | Out-Null
    Mark-Qa 'Native analyst created, evaluated, and submitted a synthetic change to SQLite through the API.'

    Login-Role 'reviewer'
    Activate-Case $approvedTitle
    Select-Ui (Wait-Qa 'execution comparison tab for the request overview' { Find-Ui 'ComparisonTab' })
    $proofButton = Find-Ui 'EvidenceButton'
    if (!$proofButton -or $proofButton.Current.IsOffscreen) { Invoke-Ui 'ToggleProofButton' }
    Invoke-Ui 'EvidenceButton'
    Wait-Qa 'rendered evidence inspector' {
        $element = Find-Ui 'ProofContent'
        $element -and !$element.Current.IsOffscreen -and (Read-Ui 'ProofContent') -match '현재 평가 실행' -and
            (Read-Ui 'ProofStatus') -match '기록.+현재 출처'
    } | Out-Null
    Capture-Desktop '01-native-domain-review.png'
    Select-Ui (Wait-Qa 'evaluation tab' { Find-Ui 'EvaluationTab' })
    $case = Wait-Qa 'actual case row for the selected evaluation' {
        $grid = Find-Ui 'EvaluationGrid'
        if (!$grid -or $grid.Current.IsOffscreen) { return }
        $kind = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::DataItem)
        $grid.FindFirst([Windows.Automation.TreeScope]::Descendants, $kind)
    }
    Select-Ui $case
    Wait-Qa 'actual case provenance' {
        (Read-Ui 'ProofTitle') -eq '평가 사례 근거' -and (Read-Ui 'ProofContent') -match '관측 기준.+|적용 규칙'
    } | Out-Null
    if ($VerifyRedesign) {
        Test-RedesignedInspector $changeId
        Test-NativeCaption
    }
    Capture-Desktop '05-native-case-evidence.png'
    Mark-Qa 'Native evaluation row opened the retained case, observation date, and rule provenance.'
    Select-Ui (Wait-Qa 'comparison tab' { Find-Ui 'ComparisonTab' })
    Invoke-Ui 'ToggleQueueButton'
    Wait-Qa 'queue collapsed without clearing the selected request' {
        $list = Find-Ui 'QueueList'; (!$list -or $list.Current.IsOffscreen) -and (Read-Ui 'ChangeTitle') -eq $approvedTitle
    } | Out-Null
    Invoke-Ui 'ToggleQueueButton'
    Wait-Qa 'queue reopened without clearing the selected request' {
        $list = Find-Ui 'QueueList'; $list -and !$list.Current.IsOffscreen -and (Read-Ui 'ChangeTitle') -eq $approvedTitle
    } | Out-Null
    Mark-Qa 'Native queue collapsed and reopened with selected change retained.'
    $screen = [Windows.Forms.Screen]::FromHandle($mainWindow).WorkingArea
    Assert-Qa ([CaseProofQaWindow]::SetWindowPos($mainWindow, [IntPtr]::Zero, $screen.Left + 8, $screen.Top + 8, 1040, [Math]::Min(820, $screen.Height - 16), 0x14)) 'Could not exercise the narrow window.'
    Wait-Qa 'visible action in the narrow review window' { $control = Find-Ui 'ApproveButton'; $control -and !$control.Current.IsOffscreen } | Out-Null
    if ($VerifyRedesign) { Test-NarrowDecisionBounds }
    Capture-Desktop '02-native-narrow-review.png'
    if ($VerifyRedesign) {
        Test-NarrowInlineEvidence
        Confirm-NativeDecision '합성 현업 검토에서 평가 사례와 출처를 확인했습니다.' 'H-1'
    } else {
        Confirm-NativeDecision '합성 현업 검토에서 평가 사례와 출처를 확인했습니다.'
    }
    Wait-Qa 'persisted independent final approval queue' { (Api-Qa Get "/changes/$changeId" reviewer).snapshot.status -eq 'PENDING_RELEASE' } | Out-Null
    Mark-Qa 'A separate native domain reviewer approved the same change.'

    Login-Role 'approver'
    Activate-Case $approvedTitle
    New-Item -ItemType File -Path (Join-Path $practice 'drop-next-release') | Out-Null
    Confirm-NativeDecision '합성 최종 승인에서 고정된 근거와 현업 검토를 확인했습니다.'
    Wait-Qa 'native final decision pending recovery' {
        $button = Find-Ui 'RecoveryButton'; $button -and $button.Current.IsEnabled -and !$button.Current.IsOffscreen
    } | Out-Null
    $committed = Api-Qa Get "/changes/$changeId" approver
    Assert-Qa ($committed.snapshot.status -eq 'APPROVED_FOR_DEMO') 'The server did not commit the decision before response loss.'
    $pendingFiles = @(Get-ChildItem -LiteralPath $env:CASEPROOF_DESKTOP_STATE_DIR -Filter '*.bin' -File)
    Assert-Qa ($pendingFiles.Count -eq 1) 'Expected exactly one protected pending decision on disk.'
    $storedText = [Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes($pendingFiles[0].FullName))
    foreach ($syntheticToken in $fixture.tokens.PSObject.Properties.Value) {
        Assert-Qa (!$storedText.Contains($syntheticToken)) 'Synthetic bearer token was written to pending storage.'
    }
    Capture-Desktop '03-native-reply-lost.png'
    Stop-Desktop
    Start-Desktop
    Login-Role 'reviewer'
    $otherRoleRecovery = Find-Ui 'RecoveryButton'
    Assert-Qa (!$otherRoleRecovery -or $otherRoleRecovery.Current.IsOffscreen) 'Another role can see the pending request.'
    Mark-Qa 'Pending native recovery persists without a bearer token and is hidden from a different role after restart.'
    Login-Role 'approver'
    Invoke-Ui 'RecoveryButton'
    Wait-Qa 'same authorized decision resolved after Windows restart' {
        $control = Find-Ui 'RecoveryButton'
        (!$control -or !$control.Current.IsEnabled -or $control.Current.IsOffscreen) -and (Read-Ui 'StatusText') -match '원래 요청'
    } | Out-Null
    $requests = Get-Content -LiteralPath (Join-Path $practice 'http-events.jsonl') | ForEach-Object { $_ | ConvertFrom-Json }
    $writes = @($requests | Where-Object { $_.method -eq 'POST' -and $_.path -eq "/api/v1/changes/$changeId/release-decision" })
    Assert-Qa ($writes.Count -eq 1 -and $writes[0].dropped -and $writes[0].status -eq 200) 'Expected exactly one committed final-decision POST.'
    $replay = @($requests | Where-Object { $_.method -eq 'GET' -and $_.path -eq '/api/v1/mutations/{key}' -and $_.key_sha256 -eq $writes[0].key_sha256 })
    Assert-Qa ($replay.Count -eq 1 -and $replay[0].status -eq 200) 'Native recovery did not use the same accepted idempotency key and one authorized GET.'
    $evidence = Api-Qa Get "/changes/$changeId/evidence" approver
    Assert-Qa ($evidence.approved_revision -eq 5 -and $evidence.historical_integrity -eq 'VALID' -and [bool]$evidence.envelope_sha256) 'The original approval evidence or revision is missing.'
    if ($VerifyRedesign) { Test-RecordedApprovalAudit $evidence }
    Capture-Desktop '04-native-recovered-approval.png'
    Mark-Qa 'Native final approval committed before controlled reply loss and recovered after app restart by one GET with the original key, without reposting.'
    if ($CompareStoredRuns) {
        try { Test-StoredComparison } catch {
            $comparisonError = $_.Exception.Message
            Write-Host "FAIL (separate saved evaluation comparison): $comparisonError"
            if ($VerifyRedesign) { throw }
        }
    }
} catch {
    Write-Host "FAIL: $($_.Exception.Message)"
    Write-Host "Private throwaway logs: $practice"
    throw
} finally {
    try {
        [ordered]@{ checks = $notes; captures = $captures; touch_bounds = $touchBounds; native_frame = $nativeFrame; wide_workflow_bounds = $wideWorkflowBounds;
            narrow_action_bounds = $narrowActionBounds; inline_evidence_bounds = $inlineEvidenceBounds; comparison_error = $comparisonError } |
            ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $output 'native-qa.json') -Encoding utf8
        Stop-Desktop
    } finally {
        if ($service -and !$service.HasExited) {
            New-Item -ItemType File -Path (Join-Path $practice 'stop-fixture') -Force | Out-Null
            if (!$service.WaitForExit(8000)) { $service.Kill($true); $service.WaitForExit() }
        }
        $env:CASEPROOF_DESKTOP_STATE_DIR = $priorAppState
        if ($priorDpi -ne [IntPtr]::Zero) { $null = [CaseProofQaWindow]::SetThreadDpiAwarenessContext($priorDpi) }
    }
}
