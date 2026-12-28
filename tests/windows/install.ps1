<#
설치 파일을 조용히 설치하고 앱을 켜고 끄고, 덮어 설치하고, 지우고, 다시 설치한다. 마지막에는 설치된 상태로 둔다.
#>
param([Parameter(Mandatory)][string]$Installer, [string]$Previous)
$ErrorActionPreference = 'Stop'
$setup = (Resolve-Path -LiteralPath $Installer).Path
$uninstallRoot = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Win {
  delegate bool Cb(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Cb c, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static string[] Visible() {
    var list = new List<string>();
    EnumWindows((h, p) => { if (IsWindowVisible(h)) { uint pid; GetWindowThreadProcessId(h, out pid);
      var t = new StringBuilder(300); var c = new StringBuilder(300); GetWindowText(h, t, 300); GetClassName(h, c, 300);
      if (t.Length > 0) list.Add(h.ToInt64() + "|" + pid + "|" + c + "|" + t); } return true; }, IntPtr.Zero);
    return list.ToArray();
  }
}
'@

function Fail([string]$message) {
  Write-Host "FAIL $message"
  [Win]::Visible() | ForEach-Object { Write-Host "  window: $_" }
  exit 1
}

function Entry {
  Get-ChildItem $uninstallRoot -ErrorAction SilentlyContinue |
    ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.DisplayName -like '싹싹뷰어*' } | Select-Object -First 1
}

function Run-Silent([string]$file, [string[]]$arguments, [string]$what) {
  $process = Start-Process -FilePath $file -ArgumentList $arguments -PassThru
  if (-not $process.WaitForExit(240000)) { Fail "$what did not finish in 240 s" }
  if ($process.ExitCode -ne 0) { Fail "$what exit code $($process.ExitCode)" }
  Write-Host "OK   $what exit code 0"
}

function Installed-Exe {
  $entry = Entry
  if (-not $entry) { Fail 'no uninstall entry' }
  if ($entry.UninstallString -notmatch '^"([^"]+)"') { Fail "uninstall command: $($entry.UninstallString)" }
  $program = Join-Path (Split-Path $Matches[1]) '싹싹뷰어.exe'
  if (-not (Test-Path -LiteralPath $program)) { Fail "installed program missing: $program" }
  Write-Host "OK   $($entry.DisplayName) $($entry.DisplayVersion)"
  return $program
}

# 뒤의 확인 단계가 쓸 실행 파일. 이 단계가 중간에 실패해도 남도록 먼저 적는다.
"CHECK_EXE=$env:LOCALAPPDATA\Programs\ssgkimchi-hangeul-viewer\싹싹뷰어.exe" | Out-File -FilePath $env:GITHUB_ENV -Encoding utf8 -Append

function App-Processes([string]$exe) { Get-Process | Where-Object { $_.Path -eq $exe } }

function Start-And-Close([string]$exe, [string]$what) {
  $watch = [Diagnostics.Stopwatch]::StartNew()
  Start-Process -FilePath $exe
  $main = $null
  while (-not $main -and $watch.Elapsed.TotalSeconds -lt 40) {
    Start-Sleep -Milliseconds 250
    $main = App-Processes $exe | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  }
  if (-not $main) { Fail "$what no window after 40 s" }
  Write-Host ("OK   $what window '{0}' after {1:n1} s" -f $main.MainWindowTitle, $watch.Elapsed.TotalSeconds)
  $count = @(App-Processes $exe).Count
  for ($second = 0; $second -lt 20; $second += 1) {
    Start-Sleep -Seconds 1
    $main.Refresh()
    if ($main.HasExited) { Fail "$what exited after $second s" }
    if (-not $main.Responding) { Fail "$what not responding after $second s" }
    $ours = @(App-Processes $exe).Id
    $dialog = [Win]::Visible() | Where-Object { $_ -match '^\d+\|(\d+)\|#32770\|' -and $ours -contains [int]$Matches[1] }
    if ($dialog) { Fail "$what dialog: $dialog" }
  }
  Write-Host "OK   $what stayed up 20 s ($count processes)"
  if (-not $main.CloseMainWindow()) { Fail "$what close was refused" }
  $button = $null
  $root = [Windows.Automation.AutomationElement]::FromHandle($main.MainWindowHandle)
  $condition = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty, '종료하기')
  for ($try = 0; $try -lt 40 -and -not $button; $try += 1) {
    Start-Sleep -Milliseconds 250
    $button = $root.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
  }
  if ($button) {
    Write-Host "OK   $what exit question shown"
    $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
  } else {
    Write-Host "NOTE $what exit button not reachable by accessibility; using the keyboard"
    [void][Win]::SetForegroundWindow($main.MainWindowHandle)
    [Windows.Forms.SendKeys]::SendWait('{TAB}{ENTER}')
  }
  if (-not $main.WaitForExit(15000)) { Fail "$what still running 15 s after the exit answer" }
  Start-Sleep -Seconds 1
  $left = @(App-Processes $exe).Count
  if ($left -ne 0) { Fail "$what left $left processes" }
  Write-Host "OK   $what closed, no process left"
}

function Uninstall([string]$exe) {
  $uninstaller = (Get-ChildItem (Split-Path $exe) -Filter 'Uninstall*.exe' | Select-Object -First 1).FullName
  Run-Silent $uninstaller @('/S') 'uninstall'
  for ($try = 0; $try -lt 120 -and ((Entry) -or (Test-Path -LiteralPath $exe)); $try += 1) { Start-Sleep -Milliseconds 500 }
  if (Entry) { Fail 'uninstall entry left' }
  if (Test-Path -LiteralPath $exe) { Fail 'program file left' }
}

if ($Previous) {
  # 배포된 판에서 올라오는 두 길: 그대로 덮어 설치, 지운 뒤 새로 설치
  $old = (Resolve-Path -LiteralPath $Previous).Path
  $new = (Get-FileHash (Join-Path (Split-Path $setup) 'win-unpacked/resources/app.asar')).Hash
  foreach ($way in 'over the published version', 'after uninstalling the published version') {
    Run-Silent $old @('/S') 'published install'
    $exe = Installed-Exe
    $asar = Join-Path (Split-Path $exe) 'resources/app.asar'
    if ((Get-FileHash $asar).Hash -eq $new) { Fail 'published and fixed app are the same' }
    if ($way -like 'after*') { Uninstall $exe }
    Run-Silent $setup @('/S') "install $way"
    $exe = Installed-Exe
    if ((Get-FileHash $asar).Hash -ne $new) { Fail "install $way kept the old app" }
    Start-And-Close $exe "start, installed $way"
    Uninstall $exe
    # 배포된 설치 파일은 옛 도우미(resources\elevate.exe)가 남은 폴더에 설치하지 못한다.
    $folder = Split-Path $exe
    if (Test-Path -LiteralPath $folder) {
      Get-ChildItem -LiteralPath $folder -Recurse -File | ForEach-Object { Write-Host "NOTE left by uninstall: $($_.FullName.Substring($folder.Length))" }
      Remove-Item -LiteralPath $folder -Recurse -Force
    }
  }
}

Run-Silent $setup @('/S') 'install'
$exe = Installed-Exe
Start-And-Close $exe 'first start'
Start-And-Close $exe 'second start'
$kept = Join-Path (Split-Path $exe) '내 메모.txt'
Set-Content -LiteralPath $kept -Value '그대로' -Encoding utf8
Run-Silent $setup @('/S') 'install over'
$exe = Installed-Exe
Start-And-Close $exe 'start after install over'

foreach ($ext in 'hwp', 'hwpx', 'pdf', 'docx', 'xlsx', 'pptx') {
  $command = (Get-Item "HKCU:\Software\Classes\Ssgkimchi.HangeulViewer.$ext\shell\open\command").GetValue('')
  if ($command -ne "`"$exe`" `"%1`"") { Fail ".$ext open command: $command" }
  if ((Get-Item "HKCU:\Software\Classes\.$ext\OpenWithProgids").GetValueNames() -notcontains "Ssgkimchi.HangeulViewer.$ext") { Fail ".$ext not in OpenWithProgids" }
}
Write-Host 'OK   six formats registered under Open with'
$links = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) | ForEach-Object { Join-Path $_ '싹싹뷰어.lnk' }
$links | ForEach-Object { if (-not (Test-Path -LiteralPath $_)) { Fail "shortcut missing: $_" } }
Write-Host 'OK   desktop and start menu shortcuts'

Uninstall $exe
$links | ForEach-Object { if (Test-Path -LiteralPath $_) { Fail "shortcut left: $_" } }
if (Test-Path 'HKCU:\Software\Classes\Ssgkimchi.HangeulViewer.hwp') { Fail 'registration left' }
if ((Get-Content -LiteralPath $kept -Raw).Trim() -ne '그대로') { Fail 'own file in the install folder was lost' }
Write-Host 'OK   uninstall removed the app and kept the own file'

# 사용자 파일이 남은 폴더에는 설치하지 않고 87 로 멈추는 것이 정해진 동작이다(docs/안전한-업데이트.md).
$process = Start-Process -FilePath $setup -ArgumentList '/S' -PassThru
if (-not $process.WaitForExit(240000)) { Fail 'install beside the own file did not finish' }
if ($process.ExitCode -ne 87) { Fail "install beside the own file: exit code $($process.ExitCode)" }
if ((Get-Content -LiteralPath $kept -Raw).Trim() -ne '그대로') { Fail 'own file was changed' }
Write-Host 'OK   install beside a left own file stops with 87 and changes nothing'
Remove-Item -LiteralPath $kept

$folder = Split-Path $exe
if (Test-Path -LiteralPath $folder) { Get-ChildItem -LiteralPath $folder -Recurse -File | ForEach-Object { Write-Host "NOTE left by uninstall: $($_.FullName.Substring($folder.Length))" } }
$process = Start-Process -FilePath $setup -ArgumentList '/S' -PassThru
if (-not $process.WaitForExit(240000)) { Fail 'install again did not finish' }
$again = $process.ExitCode
if ($again -ne 0) {
  Write-Host "FAIL install again after uninstall: exit code $again"
  Remove-Item -LiteralPath $folder -Recurse -Force
  Run-Silent $setup @('/S') 'install after emptying the folder by hand'
} else { Write-Host 'OK   install again exit code 0' }
$exe = Installed-Exe
Start-And-Close $exe 'start after install again'
if ($again -ne 0) { exit 1 }
Write-Host 'INSTALL CHECK: ALL OK'
