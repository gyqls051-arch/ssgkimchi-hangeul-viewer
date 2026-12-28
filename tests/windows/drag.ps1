# Drags real files (UTF-8 list, one path per line) from a window of this process to a point on the screen.
param([string]$List, [int]$X, [int]$Y)
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing @'
using System; using System.Drawing; using System.Threading; using System.Windows.Forms; using System.Runtime.InteropServices;
public static class Dragger {
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, int d, IntPtr e);
  public static string Run(string[] files, int tx, int ty) {
    string result = "no drag";
    var thread = new Thread(() => {
      var form = new Form { FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.Manual,
        Bounds = new Rectangle(0, 300, 120, 120), TopMost = true, BackColor = Color.Orange, ShowInTaskbar = false };
      form.MouseDown += (s, e) => {
        result = form.DoDragDrop(new DataObject(DataFormats.FileDrop, files), DragDropEffects.Copy | DragDropEffects.Link | DragDropEffects.Move).ToString();
      };
      form.Shown += (s, e) => {
        var mover = new Thread(() => {
          Thread.Sleep(700); SetCursorPos(60, 360); Thread.Sleep(200); mouse_event(2, 0, 0, 0, IntPtr.Zero); Thread.Sleep(300);
          for (int i = 1; i <= 30; i++) { SetCursorPos(60 + (tx - 60) * i / 30, 360 + (ty - 360) * i / 30); mouse_event(1, 1, 0, 0, IntPtr.Zero); Thread.Sleep(25); }
          for (int i = 0; i < 12; i++) { SetCursorPos(tx + i % 3, ty); Thread.Sleep(50); }
          mouse_event(4, 0, 0, 0, IntPtr.Zero); Thread.Sleep(1000);
          form.Invoke(new Action(form.Close));
        });
        mover.IsBackground = true; mover.Start();
      };
      Application.Run(form);
    });
    thread.SetApartmentState(ApartmentState.STA); thread.Start();
    if (!thread.Join(20000)) return "stuck";
    return result;
  }
}
'@
[Dragger]::Run([IO.File]::ReadAllLines($List, [Text.Encoding]::UTF8), $X, $Y)
