# Waits for a window of the process and presses one of its buttons by name. Prints the window's text first.
param([int]$ProcessId, [string]$Title, [string]$Button, [int]$Seconds = 60)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [Windows.Automation.AutomationElement]
$scope = [Windows.Automation.TreeScope]
$byProcess = New-Object Windows.Automation.PropertyCondition($A::ProcessIdProperty, $ProcessId)
$byTitle = New-Object Windows.Automation.PropertyCondition($A::NameProperty, $Title)
$byButton = New-Object Windows.Automation.PropertyCondition($A::NameProperty, $Button)
Add-Type -Namespace Native -Name User -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
$watch = [Diagnostics.Stopwatch]::StartNew()
while ($watch.Elapsed.TotalSeconds -lt $Seconds) {
  foreach ($top in $A::RootElement.FindAll($scope::Children, $byProcess)) {
    $dialog = if ($top.Current.Name -eq $Title) { $top } else { $top.FindFirst($scope::Children, $byTitle) }
    if (-not $dialog) { continue }
    # Web buttons can be invoked; native dialog buttons are windows and take a click message.
    $found = @($dialog.FindAll($scope::Descendants, $byButton))
    $pattern = $null
    $web = $found | Where-Object { $_.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$pattern) } | Select-Object -First 1
    $native = $found | Where-Object { $_.Current.NativeWindowHandle -ne 0 } | Select-Object -First 1
    if (-not $web -and -not $native) { continue }
    $texts = $dialog.FindAll($scope::Descendants, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name } | Where-Object { $_ }
    if ($web) { $web.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() }
    else { [void][Native.User]::PostMessage([IntPtr]$native.Current.NativeWindowHandle, 0xF5, [IntPtr]::Zero, [IntPtr]::Zero) }
    "pressed after {0:n1} s: {1}" -f $watch.Elapsed.TotalSeconds, ($texts -join ' / ')
    exit 0
  }
  Start-Sleep -Milliseconds 300
}
'dialog not found; windows of the process:'
foreach ($top in $A::RootElement.FindAll($scope::Children, $byProcess)) {
  $top.Current.Name
  $top.FindAll($scope::Descendants, [Windows.Automation.Condition]::TrueCondition) | Select-Object -First 40 | ForEach-Object { "  $($_.Current.ClassName) | $($_.Current.Name) | $($_.Current.NativeWindowHandle)" }
}
exit 1
