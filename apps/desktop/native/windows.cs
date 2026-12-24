// Mouse presses, names of what was pressed, and windows on Windows. See README.md.
// Built with the C# 5 compiler that is part of Windows, so without newer syntax.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

static class Listener
{
    [StructLayout(LayoutKind.Sequential)]
    struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public POINT pt; }

    delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);
    delegate bool EnumProc(IntPtr window, IntPtr data);

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr module, uint thread);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG message, IntPtr window, uint min, uint max);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int max);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out RECT value, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref uint size);

    sealed class Press { public int N, X, Y; public string Button; public double At; }

    static readonly BlockingCollection<string> output = new BlockingCollection<string>();
    static readonly BlockingCollection<Press> presses = new BlockingCollection<Press>();
    static readonly Dictionary<uint, string> apps = new Dictionary<uint, string>();
    static HookProc hook; // Kept here so it isn't cleaned up while Windows still calls it.
    static int count;

    static double Now()
    {
        return Math.Round((DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds);
    }

    static string Json(string value)
    {
        var s = new StringBuilder("\"");
        foreach (char c in value ?? "")
        {
            if (c == '"' || c == '\\') s.Append('\\').Append(c);
            else if (c < 0x20 || c > 0x7e) s.Append("\\u").Append(((int)c).ToString("x4"));
            else s.Append(c);
        }
        return s.Append('"').ToString();
    }
    static string Num(double value) { return value.ToString("0.##", CultureInfo.InvariantCulture); }

    static IntPtr OnMouse(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code >= 0)
        {
            string button = null;
            switch ((int)wParam)
            {
                case 0x201: button = "left"; break;
                case 0x204: button = "right"; break;
                case 0x207: button = "middle"; break;
            }
            if (button != null)
            {
                // Left-handed people swap the buttons.
                if (button != "middle" && GetSystemMetrics(23) != 0) button = button == "left" ? "right" : "left";
                var point = (POINT)Marshal.PtrToStructure(lParam, typeof(POINT));
                // Windows drops listeners that take long, so everything else happens elsewhere.
                presses.Add(new Press { N = ++count, X = point.X, Y = point.Y, Button = button, At = Now() });
            }
        }
        return CallNextHookEx(IntPtr.Zero, code, wParam, lParam);
    }

    static string Role(ControlType type)
    {
        if (type == ControlType.Button || type == ControlType.SplitButton) return "button";
        if (type == ControlType.MenuItem) return "menuitem";
        if (type == ControlType.Hyperlink) return "link";
        if (type == ControlType.CheckBox) return "checkbox";
        if (type == ControlType.RadioButton) return "radio";
        if (type == ControlType.ComboBox) return "combobox";
        if (type == ControlType.Edit || type == ControlType.Document) return "textbox";
        if (type == ControlType.Slider) return "slider";
        if (type == ControlType.Spinner) return "spinbutton";
        if (type == ControlType.TabItem) return "tab";
        if (type == ControlType.ListItem || type == ControlType.TreeItem || type == ControlType.DataItem) return "option";
        if (type == ControlType.Image) return "img";
        return "";
    }

    static void Describe(Press press)
    {
        try
        {
            var first = AutomationElement.FromPoint(new System.Windows.Point(press.X, press.Y));
            var element = first;
            // The text or picture inside a button is found first; the button is what counts.
            for (int i = 0; i < 4 && element != null; i++)
            {
                string found = Role(element.Current.ControlType);
                if (found != "" && found != "img") break;
                element = TreeWalker.ControlViewWalker.GetParent(element);
            }
            if (element == null || Role(element.Current.ControlType) == "") element = first;
            var info = element.Current;
            string role = Role(info.ControlType);
            string name = info.Name ?? "";
            if (role == "" && info.ControlType != ControlType.Text) name = "";
            if (name == "" && role != "textbox" && role != "combobox" && first.Current.ControlType == ControlType.Text) name = first.Current.Name ?? "";
            if (name.Length > 300) name = name.Substring(0, 300);
            var box = info.BoundingRectangle;
            if (box.IsEmpty) box = new System.Windows.Rect(press.X, press.Y, 0, 0);
            output.Add("{\"t\":\"element\",\"n\":" + press.N + ",\"name\":" + Json(name) + ",\"role\":" + Json(role) +
                ",\"secret\":" + (info.IsPassword ? "true" : "false") +
                ",\"x\":" + Num(box.X) + ",\"y\":" + Num(box.Y) + ",\"w\":" + Num(box.Width) + ",\"h\":" + Num(box.Height) + "}");
        }
        catch (Exception)
        {
            // It went away, or belongs to a program with more rights. The step works without a name.
        }
    }

    static string AppName(uint pid)
    {
        string name;
        if (apps.TryGetValue(pid, out name)) return name;
        name = "";
        IntPtr process = OpenProcess(0x1000, false, pid);
        if (process != IntPtr.Zero)
        {
            var path = new StringBuilder(1024);
            uint size = 1024;
            if (QueryFullProcessImageName(process, 0, path, ref size))
            {
                try { name = (FileVersionInfo.GetVersionInfo(path.ToString()).FileDescription ?? "").Trim(); }
                catch (Exception) { }
                if (name == "") name = Path.GetFileNameWithoutExtension(path.ToString());
            }
            CloseHandle(process);
        }
        apps[pid] = name;
        return name;
    }

    static string Windows()
    {
        var list = new StringBuilder("[");
        EnumWindows(delegate(IntPtr window, IntPtr data)
        {
            int cloaked;
            RECT r;
            if (!IsWindowVisible(window) || IsIconic(window)) return true;
            if (DwmGetWindowAttribute(window, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
            // Without the invisible border that Windows puts around windows.
            if (DwmGetWindowAttribute(window, 9, out r, 16) != 0 && !GetWindowRect(window, out r)) return true;
            if (r.Right - r.Left < 5 || r.Bottom - r.Top < 5) return true;
            var text = new StringBuilder(256);
            GetClassName(window, text, 256);
            string kind = text.ToString();
            if (kind == "Progman" || kind == "WorkerW") return true;
            int style = GetWindowLong(window, -20);
            // Clicks go through it, and it is often as big as the screen.
            if ((style & 0x20) != 0) return true;
            text = new StringBuilder(512);
            GetWindowText(window, text, 512);
            uint pid;
            GetWindowThreadProcessId(window, out pid);
            if (list.Length > 1) list.Append(',');
            list.Append("{\"id\":").Append(window.ToInt64()).Append(",\"pid\":").Append(pid)
                .Append(",\"app\":").Append(Json(AppName(pid))).Append(",\"title\":").Append(Json(text.ToString()))
                .Append(",\"x\":").Append(r.Left).Append(",\"y\":").Append(r.Top)
                .Append(",\"w\":").Append(r.Right - r.Left).Append(",\"h\":").Append(r.Bottom - r.Top)
                .Append(",\"solid\":").Append((style & 0x80000) == 0 ? "true" : "false").Append('}');
            return true;
        }, IntPtr.Zero);
        return list.Append(']').ToString();
    }

    static void Background(ThreadStart work)
    {
        var thread = new Thread(work);
        thread.IsBackground = true;
        thread.SetApartmentState(ApartmentState.MTA);
        thread.Start();
    }

    static int Main()
    {
        // Real pixels on every monitor, whatever its scaling.
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
        catch (EntryPointNotFoundException) { }

        Background(delegate
        {
            var writer = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
            writer.AutoFlush = true;
            try { foreach (string line in output.GetConsumingEnumerable()) writer.Write(line + "\n"); }
            catch (IOException) { Environment.Exit(0); }
        });
        hook = OnMouse;
        if (SetWindowsHookEx(14, hook, GetModuleHandle(null), 0) == IntPtr.Zero)
        {
            output.Add("{\"t\":\"failed\"}");
            Thread.Sleep(200);
            return 1;
        }
        output.Add("{\"t\":\"ready\",\"names\":true}");
        Background(delegate
        {
            foreach (Press press in presses.GetConsumingEnumerable())
            {
                output.Add("{\"t\":\"press\",\"n\":" + press.N + ",\"x\":" + press.X + ",\"y\":" + press.Y +
                    ",\"button\":\"" + press.Button + "\",\"at\":" + Num(press.At) + "}");
                Press current = press;
                ThreadPool.QueueUserWorkItem(delegate { Describe(current); });
            }
        });
        Background(delegate
        {
            string last = "";
            while (true)
            {
                string list = Windows();
                if (list != last) output.Add("{\"t\":\"windows\",\"at\":" + Num(Now()) + ",\"list\":" + list + "}");
                last = list;
                Thread.Sleep(100);
            }
        });
        // The recorder closes this when it ends.
        Background(delegate
        {
            var input = Console.OpenStandardInput();
            var ignored = new byte[64];
            while (input.Read(ignored, 0, 64) > 0) { }
            Environment.Exit(0);
        });
        MSG message;
        while (GetMessage(out message, IntPtr.Zero, 0, 0) > 0) { }
        return 0;
    }
}
