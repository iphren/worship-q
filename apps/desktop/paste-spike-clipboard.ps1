# THROWAWAY: the last Windows checks by hand of the M0 paste spike. Never merged.
#
# This uses the REAL clipboard, so only the tester starts it. It always ends by itself.
#   -Mode hold   keeps the clipboard open, so nothing else can read it
#   -Mode stuck  promises copied files, then handles no messages, like a program that is stuck
#   -Mode check  only compiles, and does not touch the clipboard
param(
  [Parameter(Mandatory)][ValidateSet('hold', 'stuck', 'check')][string]$Mode,
  [ValidateRange(1, 25)][int]$Seconds = 10
)

Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class PasteSpikeClipboard {
  [DllImport("user32.dll", SetLastError=true)] public static extern bool OpenClipboard(IntPtr owner);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool CloseClipboard();
  [DllImport("user32.dll", SetLastError=true)] public static extern bool EmptyClipboard();
  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr SetClipboardData(uint format, IntPtr data);
  [DllImport("user32.dll")] public static extern bool IsClipboardFormatAvailable(uint format);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern IntPtr CreateWindowExW(int ex, string type, string name, int style, int x, int y,
    int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);

  static bool Open(IntPtr owner) {
    for (int i = 0; i < 50; i++) {
      if (OpenClipboard(owner)) return true;
      System.Threading.Thread.Sleep(20);
    }
    return false;
  }

  // One call, so the thread that owns the window also does the waiting.
  public static string Run(string mode, int seconds) {
    if (mode == "check") return "compiled; the clipboard was not touched";
    if (mode == "hold") {
      // With a window: a clipboard held with no window does not stop a reader with none.
      IntPtr holder = CreateWindowExW(0, "STATIC", "paste spike", 0, 0, 0, 0, 0,
        IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
      if (holder == IntPtr.Zero) return "no window; nothing changed";
      if (!Open(holder)) return "could not open the clipboard; nothing changed";
      Console.WriteLine("HOLDING the clipboard open for " + seconds + " s. Press Ctrl+V in the probe now.");
      System.Threading.Thread.Sleep(seconds * 1000);
      CloseClipboard();
      return "released";
    }
    IntPtr window = CreateWindowExW(0, "STATIC", "paste spike", 0, 0, 0, 0, 0,
      IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
    if (window == IntPtr.Zero) return "no window; nothing changed";
    if (!Open(window)) return "could not open the clipboard; nothing changed";
    EmptyClipboard();
    SetClipboardData(15, IntPtr.Zero); // CF_HDROP, promised but never rendered.
    bool listed = IsClipboardFormatAvailable(15);
    CloseClipboard();
    if (!listed) return "the copied files were not listed; stopping";
    Console.WriteLine("STUCK for " + seconds + " s. Press Ctrl+V in the probe now.");
    System.Threading.Thread.Sleep(seconds * 1000);
    return "ending, which frees anything waiting";
  }
}
'@

Write-Host "$(Get-Date -Format 'HH:mm:ss.fff') start: $Mode"
$result = [PasteSpikeClipboard]::Run($Mode, $Seconds)
Write-Host "$(Get-Date -Format 'HH:mm:ss.fff') $result"
# Ends at once, with no message handling, so nothing is rendered on the way out.
if ($Mode -eq 'stuck') { [Diagnostics.Process]::GetCurrentProcess().Kill() }
