// Presses the mouse: click x y [left|right] [count]
using System;
using System.Runtime.InteropServices;
using System.Threading;

static class Click
{
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);

    static void Main(string[] a)
    {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        bool right = a.Length > 2 && a[2] == "right";
        int count = a.Length > 3 ? int.Parse(a[3]) : 1;
        SetCursorPos(int.Parse(a[0]), int.Parse(a[1]));
        Thread.Sleep(200);
        for (int i = 0; i < count; i++)
        {
            mouse_event(right ? 0x8u : 0x2u, 0, 0, 0, UIntPtr.Zero);
            Thread.Sleep(40);
            mouse_event(right ? 0x10u : 0x4u, 0, 0, 0, UIntPtr.Zero);
            Thread.Sleep(40);
        }
    }
}
