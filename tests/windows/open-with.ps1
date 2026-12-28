# Opens a file (UTF-8 list file, one path) the way Explorer does after "Open with": by the registered ProgID.
param([string]$List, [string]$ProgId)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Opener {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Info {
    public int cbSize; public uint fMask; public IntPtr hwnd; public string lpVerb, lpFile, lpParameters, lpDirectory;
    public int nShow; public IntPtr hInstApp, lpIDList; public string lpClass; public IntPtr hkeyClass; public uint dwHotKey; public IntPtr hIcon, hProcess; }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool ShellExecuteEx(ref Info i);
  public static string Open(string file, string progId) {
    var i = new Info { fMask = 0x501, lpFile = file, lpClass = progId, nShow = 1 };
    i.cbSize = Marshal.SizeOf(i);
    return ShellExecuteEx(ref i) ? "opened" : "error " + Marshal.GetLastWin32Error();
  }
}
'@
[Opener]::Open([IO.File]::ReadAllLines($List, [Text.Encoding]::UTF8)[0], $ProgId)
