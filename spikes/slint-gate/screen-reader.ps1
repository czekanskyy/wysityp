# What a screen reader gets from the source editor, read over UI Automation as
# Narrator does. It sends no keys.
#
#   powershell -File screen-reader.ps1 -ProcessId <id>
#   powershell -File screen-reader.ps1 -ProcessId <id> -Watch 8
#
# Without -Watch it reads the line and the letter at the caret, and moves the
# caret three times. With it, it only prints each move of the caret that comes
# in that many seconds, the one of `--source --keys` for example.
param([Parameter(Mandatory)][int]$ProcessId, [int]$Watch = 0)

$ErrorActionPreference = 'Stop'
# The app names its editor alike, and this moves the caret.
if ((Get-Process -Id $ProcessId).ProcessName -ne 'slint-gate') { throw "process $ProcessId is not the prototype" }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$element = [System.Windows.Automation.AutomationElement]
$condition = [System.Windows.Automation.PropertyCondition]
$unit = [System.Windows.Automation.Text.TextUnit]
$end = [System.Windows.Automation.Text.TextPatternRangeEndpoint]

# The window may still be opening.
$editor = $null
$until = (Get-Date).AddSeconds(5)
while (-not $editor) {
    if ((Get-Date) -gt $until) { throw "process $ProcessId shows no element named 'Typst source'" }
    $window = $element::RootElement.FindFirst('Children', $condition::new($element::ProcessIdProperty, $ProcessId))
    if ($window) {
        $editor = $window.FindFirst('Descendants', $condition::new($element::NameProperty, 'Typst source'))
    }
}
$pattern = $editor.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern)

function Read-Caret {
    $caret = $pattern.GetSelection()[0]
    $line = $caret.Clone()
    $line.ExpandToEnclosingUnit($unit::Line)
    $letter = $caret.Clone()
    $letter.ExpandToEnclosingUnit($unit::Character)
    $before = $pattern.DocumentRange.Clone()
    $before.MoveEndpointByRange($end::End, $caret, $end::Start)
    "caret at $($before.GetText(-1).Length), letter '$($letter.GetText(-1))', line: $($line.GetText(-1))"
}

if ($Watch) {
    $last = ''
    $until = (Get-Date).AddSeconds($Watch)
    while ((Get-Date) -lt $until) {
        try { $now = Read-Caret } catch { break }
        if ($now -ne $last) { $now }
        $last = $now
    }
    return
}

$info = $editor.Current
"$($info.ControlType.ProgrammaticName) '$($info.Name)', focused: $($info.HasKeyboardFocus), at $($info.BoundingRectangle)"
Read-Caret
foreach ($to in 3, 4, 5) {
    $range = $pattern.DocumentRange.Clone()
    $range.MoveEndpointByRange($end::End, $pattern.DocumentRange, $end::Start)
    [void]$range.Move($unit::Character, $to)
    $range.Select()
    Start-Sleep -Milliseconds 300
    "moved to ${to}: $(Read-Caret)"
}
