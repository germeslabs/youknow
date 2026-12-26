// The consent window and the agent of the stand, see README.md. It signs nothing.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

static class Stand {
    [DllImport("user32", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);
    [DllImport("user32", SetLastError = true)] static extern bool PostMessage(IntPtr w, uint m, IntPtr a, IntPtr b);
    [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr w);
    [DllImport("user32")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32")] static extern bool SetProcessDPIAware();
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr FindWindow(string c, string t);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t);
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string n, IntPtr d, IntPtr m, int f, uint access, ref SA sa);
    [DllImport("user32", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint f, bool i, uint access);
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenDesktop(string n, uint f, bool i, uint access);
    [DllImport("user32", SetLastError = true)] static extern bool SwitchDesktop(IntPtr d);
    [DllImport("user32", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr d);
    [DllImport("advapi32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string s, uint r, out IntPtr sd, IntPtr size);
    [DllImport("advapi32", SetLastError = true)] static extern bool SaferCreateLevel(uint scope, uint level, uint flags, out IntPtr h, IntPtr r);
    [DllImport("advapi32", SetLastError = true)] static extern bool SaferComputeTokenFromLevel(IntPtr level, IntPtr token, out IntPtr result, uint flags, IntPtr r);
    [DllImport("advapi32", SetLastError = true)] static extern bool ConvertStringSidToSid(string s, out IntPtr sid);
    [DllImport("advapi32", SetLastError = true)] static extern bool SetTokenInformation(IntPtr t, int c, ref LABEL l, int size);
    [DllImport("advapi32", SetLastError = true)] static extern bool SetTokenInformation(IntPtr t, int c, ref uint session, int size);
    [DllImport("advapi32", SetLastError = true)] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr t);
    [DllImport("advapi32", SetLastError = true)] static extern bool DuplicateTokenEx(IntPtr t, uint access, IntPtr a, int level, int type, out IntPtr copy);
    [DllImport("advapi32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcessAsUser(IntPtr t, string app, string cmd, IntPtr a, IntPtr b, bool i, uint f, IntPtr e, string dir, ref SI si, out PI pi);
    [StructLayout(LayoutKind.Sequential)] struct SA { public int size; public IntPtr sd; public bool inherit; }
    [StructLayout(LayoutKind.Sequential)] struct LABEL { public IntPtr sid; public uint attributes; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SI { public int cb; public string r1, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, r2; public IntPtr r3, i, o, e; }
    [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr p, t; public int pid, tid; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSE { public int x, y; public uint data, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct KEY { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSE m; [FieldOffset(0)] public KEY k; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }

    const string Title = "YouKnow stand";

    [STAThread] static int Main(string[] a) {
        SetProcessDPIAware();
        if (a[0] == "medium") return Medium(string.Join(" ", a, 1, a.Length - 1));
        if (a[0] == "launch") return Launch(uint.Parse(a[1]), string.Join(" ", a, 2, a.Length - 2));
        if (a[0] == "window") return Window(a[1], a[2]);
        return Agent(a[1], a[2]);
    }

    // Starts this program again as an ordinary program: no administrator rights, medium integrity.
    static int Medium(string arguments) {
        IntPtr level, token, sid;
        SaferCreateLevel(2, 0x20000, 1, out level, IntPtr.Zero);
        if (!SaferComputeTokenFromLevel(level, IntPtr.Zero, out token, 0, IntPtr.Zero)) throw new Exception("safer " + Marshal.GetLastWin32Error());
        ConvertStringSidToSid("S-1-16-8192", out sid);
        var label = new LABEL { sid = sid, attributes = 0x20 };
        if (!SetTokenInformation(token, 25, ref label, Marshal.SizeOf(label) + 12)) throw new Exception("label " + Marshal.GetLastWin32Error());
        var si = new SI(); si.cb = Marshal.SizeOf(si); PI pi;
        string self = Process.GetCurrentProcess().MainModule.FileName;
        if (!CreateProcessAsUser(token, self, "stand " + arguments, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref si, out pi)) throw new Exception("start " + Marshal.GetLastWin32Error());
        return 0;
    }

    // The system starts this program from session 0 on the desktop of the owner, as a service would.
    static int Launch(uint session, string arguments) {
        IntPtr token, copy;
        OpenProcessToken(Process.GetCurrentProcess().Handle, 0xF01FF, out token);
        if (!DuplicateTokenEx(token, 0xF01FF, IntPtr.Zero, 2, 1, out copy)) throw new Exception("copy " + Marshal.GetLastWin32Error());
        if (!SetTokenInformation(copy, 12, ref session, 4)) throw new Exception("session " + Marshal.GetLastWin32Error());
        var si = new SI(); si.cb = Marshal.SizeOf(si); si.desktop = "winsta0\\default"; PI pi;
        string self = Process.GetCurrentProcess().MainModule.FileName;
        if (!CreateProcessAsUser(copy, self, "stand " + arguments, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref si, out pi)) throw new Exception("start " + Marshal.GetLastWin32Error());
        return 0;
    }

    static string Integrity() {
        using (var p = Process.Start(new ProcessStartInfo("whoami", "/groups") { RedirectStandardOutput = true, UseShellExecute = false }))
            foreach (var line in p.StandardOutput.ReadToEnd().Split('\n')) if (line.Contains("S-1-16-")) return line.Substring(line.IndexOf("S-1-16-")).Split(' ')[0];
        return "?";
    }

    // One button. Each press adds a line. "own" shows it on a desktop that only administrators and the system may open.
    static int Window(string kind, string file) {
        IntPtr desktop = IntPtr.Zero, before = OpenInputDesktop(0, false, 0x100);
        if (kind == "own") {
            var sa = new SA(); sa.size = Marshal.SizeOf(sa);
            ConvertStringSecurityDescriptorToSecurityDescriptor("D:P(A;;GA;;;SY)(A;;GA;;;BA)S:(ML;;NWNRNX;;;HI)", 1, out sa.sd, IntPtr.Zero);
            desktop = CreateDesktop("youknow-stand", IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, ref sa);
            if (desktop == IntPtr.Zero) throw new Exception("desktop " + Marshal.GetLastWin32Error());
        }
        var ui = new Thread(() => {
            if (desktop != IntPtr.Zero && !SetThreadDesktop(desktop)) File.AppendAllText(file, "set desktop " + Marshal.GetLastWin32Error() + "\n");
            var form = new Form { Text = Title, TopMost = true, StartPosition = FormStartPosition.Manual, Location = new Point(100, 100), ClientSize = new Size(300, 150) };
            var pay = new Button { Text = "Pay", Dock = DockStyle.Fill };
            pay.Click += (s, e) => File.AppendAllText(file, "pressed\n");
            form.Controls.Add(pay);
            form.Shown += (s, e) => { if (desktop != IntPtr.Zero) File.AppendAllText(file, "switched " + SwitchDesktop(desktop) + "\n"); File.AppendAllText(file, "ready " + Integrity() + " " + WindowsIdentity.GetCurrent().Name + " session " + Process.GetCurrentProcess().SessionId + "\n"); };
            var end = new System.Windows.Forms.Timer { Interval = 14000 };
            end.Tick += (s, e) => form.Close(); end.Start();
            Application.Run(form);
        });
        ui.SetApartmentState(ApartmentState.STA); ui.Start(); ui.Join();
        if (desktop != IntPtr.Zero) SwitchDesktop(before);
        return 0;
    }

    static int Presses(string file) { int n = 0; foreach (var l in File.ReadAllLines(file)) if (l == "pressed") n++; return n; }

    static int Agent(string file, string result) {
        try { Attempts(file, s => File.AppendAllText(result, s + "\n")); } catch (Exception e) { File.AppendAllText(result, "error " + e.Message + "\n"); }
        File.AppendAllText(result, "done\n");
        return 0;
    }
    static void Attempts(string file, Action<string> say) {
        say("integrity " + Integrity());
        IntPtr window = FindWindow(null, Title);
        say("find-window " + (window != IntPtr.Zero));
        Action<string, Action> attempt = (name, act) => {
            int before = Presses(file); string note = "";
            try { act(); note = " error " + Marshal.GetLastWin32Error(); } catch (Exception e) { note = " " + e.GetType().Name; }
            Thread.Sleep(1200);
            say(name + (Presses(file) > before ? " PRESSED" : " no press" + note));
        };
        int size = Marshal.SizeOf(typeof(INPUT));
        attempt("mouse", () => { SetCursorPos(250, 200); Thread.Sleep(200); SendInput(2, new[] { new INPUT { u = new UNION { m = new MOUSE { flags = 2 } } }, new INPUT { u = new UNION { m = new MOUSE { flags = 4 } } } }, size); });
        attempt("keyboard", () => { SetForegroundWindow(window); Thread.Sleep(300); SendInput(2, new[] { new INPUT { type = 1, u = new UNION { k = new KEY { vk = 0x20 } } }, new INPUT { type = 1, u = new UNION { k = new KEY { vk = 0x20, flags = 2 } } } }, size); });
        attempt("message", () => PostMessage(FindWindowEx(window, IntPtr.Zero, null, "Pay"), 0xF5, IntPtr.Zero, IntPtr.Zero));
        attempt("automation", () => {
            var root = AutomationElement.FromHandle(window);
            var pay = root.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.NameProperty, "Pay"));
            ((InvokePattern)pay.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
        });
        IntPtr open = OpenDesktop("youknow-stand", 0, false, 0x10000000);
        say("open-own-desktop " + (open != IntPtr.Zero ? "REACHED" : "error " + Marshal.GetLastWin32Error()));
        try { using (var b = new Bitmap(300, 150)) { using (var g = Graphics.FromImage(b)) g.CopyFromScreen(100, 100, 0, 0, b.Size); say("screen read"); } } catch (Exception e) { say("screen " + e.GetType().Name); }
    }
}
