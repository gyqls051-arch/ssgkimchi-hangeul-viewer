# Waits for a window of the process and presses one of its buttons by name. Prints the window's text first.
param([int]$ProcessId, [string]$Title, [string]$Button, [int]$Seconds = 60)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [Windows.Automation.AutomationElement]
$scope = [Windows.Automation.TreeScope]
$byProcess = New-Object Windows.Automation.PropertyCondition($A::ProcessIdProperty, $ProcessId)
$byTitle = New-Object Windows.Automation.PropertyCondition($A::NameProperty, $Title)
$byButton = New-Object Windows.Automation.AndCondition((New-Object Windows.Automation.PropertyCondition($A::NameProperty, $Button)), (New-Object Windows.Automation.PropertyCondition($A::IsInvokePatternAvailableProperty, $true)))
$watch = [Diagnostics.Stopwatch]::StartNew()
while ($watch.Elapsed.TotalSeconds -lt $Seconds) {
  foreach ($top in $A::RootElement.FindAll($scope::Children, $byProcess)) {
    $dialog = if ($top.Current.Name -eq $Title) { $top } else { $top.FindFirst($scope::Children, $byTitle) }
    if (-not $dialog) { continue }
    $target = $dialog.FindFirst($scope::Descendants, $byButton)
    if (-not $target) { continue }
    $texts = $dialog.FindAll($scope::Descendants, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name } | Where-Object { $_ }
    $target.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    "pressed after {0:n1} s: {1}" -f $watch.Elapsed.TotalSeconds, ($texts -join ' / ')
    exit 0
  }
  Start-Sleep -Milliseconds 300
}
'dialog not found'
exit 1
