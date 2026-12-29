# prove-windows.ps1 [-Mesa FOLDER]
# Proves which graphics APIs work in software here: D3D12 and D3D11 on WARP, which is part of Windows, and with Mesa's
# files in FOLDER also OpenGL 4.6 and Vulkan. Fails if one of them doesn't. Whether a window can be drawn to is only
# reported, since a runner's jobs run in session 0, which has no screen.
param([string] $Mesa)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class Prove {
    [DllImport("d3d11")] static extern int D3D11CreateDevice(IntPtr adapter, int driver, IntPtr software, uint flags, int[] levels, uint count, uint sdk, out IntPtr device, out int level, out IntPtr context);
    [DllImport("d3d11")] static extern int D3D11CreateDeviceAndSwapChain(IntPtr adapter, int driver, IntPtr software, uint flags, int[] levels, uint count, uint sdk, ref SwapChain desc, out IntPtr chain, out IntPtr device, out int level, out IntPtr context);
    [DllImport("d3d12")] static extern int D3D12CreateDevice(IntPtr adapter, int level, ref Guid iid, out IntPtr device);
    [DllImport("dxgi")] static extern int CreateDXGIFactory2(uint flags, ref Guid iid, out IntPtr factory);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowExW(uint ex, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("user32")] static extern bool DestroyWindow(IntPtr w);
    [DllImport("user32")] static extern IntPtr GetDC(IntPtr w);
    [DllImport("user32")] static extern int ReleaseDC(IntPtr w, IntPtr dc);
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryExW(string path, IntPtr file, uint flags);
    [DllImport("kernel32", CharSet = CharSet.Ansi)] static extern IntPtr GetProcAddress(IntPtr dll, string name);

    [StructLayout(LayoutKind.Sequential)] struct SwapChain { public int Width, Height, RefreshNum, RefreshDen, Format, Scanline, Scaling, Samples, Quality; public uint Usage; public int Buffers; public IntPtr Window; public int Windowed; public int Effect; public uint Flags; }
    [StructLayout(LayoutKind.Sequential)] struct PixelFormat { public short Size, Version; public uint Flags; public byte Type, Color, R, RS, G, GS, B, BS, A, AS, Accum, AR, AG, AB, AA, Depth, Stencil, Aux, Layer, Reserved; public uint LayerMask, VisibleMask, DamageMask; }

    delegate int EnumWarp(IntPtr self, ref Guid iid, out IntPtr adapter);
    delegate int CheckFeature(IntPtr self, int feature, ref int data, int size);
    delegate int ChooseFormat(IntPtr dc, ref PixelFormat f);
    delegate bool SetFormat(IntPtr dc, int index, ref PixelFormat f);
    delegate IntPtr NewContext(IntPtr dc);
    delegate bool MakeCurrent(IntPtr dc, IntPtr context);
    delegate bool DeleteContext(IntPtr context);
    delegate IntPtr GetProc([MarshalAs(UnmanagedType.LPStr)] string name);
    delegate IntPtr NewContextAttribs(IntPtr dc, IntPtr share, int[] attribs);
    delegate IntPtr GetString(uint name);
    delegate IntPtr IcdGetProc(IntPtr instance, [MarshalAs(UnmanagedType.LPStr)] string name);
    delegate int CreateInstance(ref InstanceInfo info, IntPtr allocator, out IntPtr instance);
    delegate void DestroyInstance(IntPtr instance, IntPtr allocator);
    delegate int EnumDevices(IntPtr instance, ref uint count, IntPtr[] devices);
    delegate void DeviceProperties(IntPtr device, byte[] properties);
    [StructLayout(LayoutKind.Sequential)] struct InstanceInfo { public int Type; public IntPtr Next; public uint Flags; public IntPtr App; public uint Layers; public IntPtr LayerNames; public uint Extensions; public IntPtr ExtensionNames; }

    static T Slot<T>(IntPtr o, int i) { return Marshal.GetDelegateForFunctionPointer<T>(Marshal.ReadIntPtr(Marshal.ReadIntPtr(o), i * IntPtr.Size)); }
    static T Named<T>(IntPtr p, string name) { if (p == IntPtr.Zero) throw new Exception(name + " is missing"); return Marshal.GetDelegateForFunctionPointer<T>(p); }
    static void Must(int hr, string what) { if (hr < 0) throw new Exception(string.Format("{0} failed with 0x{1:X8}", what, hr)); }
    static IntPtr Load(string path) { IntPtr dll = LoadLibraryExW(path, IntPtr.Zero, 8); if (dll == IntPtr.Zero) throw new Exception(path + " doesn't load, error " + Marshal.GetLastWin32Error()); return dll; }
    static string Level(int l) { return (l >> 12) + "_" + (l >> 8 & 15); }

    const int WARP = 5;
    static readonly int[] Levels = { 0xb100, 0xb000 };

    public static string D3D11() {
        IntPtr device, context; int level;
        Must(D3D11CreateDevice(IntPtr.Zero, WARP, IntPtr.Zero, 0, Levels, 2, 7, out device, out level, out context), "D3D11CreateDevice");
        Marshal.Release(context); Marshal.Release(device);
        return "feature level " + Level(level);
    }

    public static string D3D12() {
        Guid factory4 = new Guid("1bc6ea02-ef36-464f-bf0c-21ca39e5168a"), adapter1 = new Guid("29038f61-3839-4626-91fd-086879011a05"), device0 = new Guid("189819f1-1db6-4b57-be54-1821339b85f7");
        IntPtr factory, adapter, device = IntPtr.Zero;
        Must(CreateDXGIFactory2(0, ref factory4, out factory), "CreateDXGIFactory2");
        Must(Slot<EnumWarp>(factory, 27)(factory, ref adapter1, out adapter), "EnumWarpAdapter");
        int level = 0;
        foreach (int l in new[] { 0xc200, 0xc100, 0xc000 }) if (D3D12CreateDevice(adapter, l, ref device0, out device) >= 0) { level = l; break; }
        if (level == 0) throw new Exception("D3D12CreateDevice refuses feature level 12_0");
        int model = 0;
        for (int m = 0x69; m >= 0x60 && model == 0; m--) { int data = m; if (Slot<CheckFeature>(device, 13)(device, 7, ref data, 4) >= 0) model = data; }
        Marshal.Release(device); Marshal.Release(adapter); Marshal.Release(factory);
        return "feature level " + Level(level) + ", shader model " + (model >> 4) + "." + (model & 15);
    }

    static IntPtr Window() {
        IntPtr w = CreateWindowExW(0, "STATIC", "prove", 0x00CF0000, 0, 0, 640, 480, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        if (w == IntPtr.Zero) throw new Exception("CreateWindowExW failed");
        return w;
    }

    public static string SwapChainOnWindow() {
        IntPtr w = Window();
        try {
            var desc = new SwapChain { Width = 640, Height = 480, RefreshDen = 1, Format = 28, Samples = 1, Usage = 0x20, Buffers = 2, Window = w, Windowed = 1, Effect = 4 };
            IntPtr chain, device, context; int level;
            Must(D3D11CreateDeviceAndSwapChain(IntPtr.Zero, WARP, IntPtr.Zero, 0, Levels, 2, 7, ref desc, out chain, out device, out level, out context), "D3D11CreateDeviceAndSwapChain");
            Marshal.Release(chain); Marshal.Release(context); Marshal.Release(device);
            return "works";
        } finally { DestroyWindow(w); }
    }

    public static string OpenGL(string path) {
        IntPtr dll = Load(path), w = Window(), dc = GetDC(w);
        try {
            var f = new PixelFormat { Size = 40, Version = 1, Flags = 0x25, Color = 32, Depth = 24, Stencil = 8 };
            int index = Named<ChooseFormat>(GetProcAddress(dll, "wglChoosePixelFormat"), "wglChoosePixelFormat")(dc, ref f);
            if (index == 0 || !Named<SetFormat>(GetProcAddress(dll, "wglSetPixelFormat"), "wglSetPixelFormat")(dc, index, ref f)) throw new Exception("no pixel format");
            var current = Named<MakeCurrent>(GetProcAddress(dll, "wglMakeCurrent"), "wglMakeCurrent");
            var delete = Named<DeleteContext>(GetProcAddress(dll, "wglDeleteContext"), "wglDeleteContext");
            IntPtr old = Named<NewContext>(GetProcAddress(dll, "wglCreateContext"), "wglCreateContext")(dc);
            if (old == IntPtr.Zero || !current(dc, old)) throw new Exception("no first context");
            var make = Named<NewContextAttribs>(Named<GetProc>(GetProcAddress(dll, "wglGetProcAddress"), "wglGetProcAddress")("wglCreateContextAttribsARB"), "wglCreateContextAttribsARB");
            // Version 4.6, core profile.
            IntPtr core = make(dc, IntPtr.Zero, new[] { 0x2091, 4, 0x2092, 6, 0x9126, 1, 0 });
            if (core == IntPtr.Zero || !current(dc, core)) throw new Exception("no 4.6 core context");
            var text = Named<GetString>(GetProcAddress(dll, "glGetString"), "glGetString");
            string says = Marshal.PtrToStringAnsi(text(0x1F01)) + ", " + Marshal.PtrToStringAnsi(text(0x1F02));
            current(IntPtr.Zero, IntPtr.Zero); delete(core); delete(old);
            return says;
        } finally { ReleaseDC(w, dc); DestroyWindow(w); }
    }

    /// Asks the driver itself, without the loader (vulkan-1.dll), which comes with a graphics driver or Vulkan's runtime.
    public static string Vulkan(string path) {
        var get = Named<IcdGetProc>(GetProcAddress(Load(path), "vk_icdGetInstanceProcAddr"), "vk_icdGetInstanceProcAddr");
        var info = new InstanceInfo { Type = 1 };
        IntPtr instance;
        int made = Named<CreateInstance>(get(IntPtr.Zero, "vkCreateInstance"), "vkCreateInstance")(ref info, IntPtr.Zero, out instance);
        if (made != 0) throw new Exception("vkCreateInstance failed with " + made);
        uint count = 1; var devices = new IntPtr[1];
        int listed = Named<EnumDevices>(get(instance, "vkEnumeratePhysicalDevices"), "vkEnumeratePhysicalDevices")(instance, ref count, devices);
        if (listed < 0 || count == 0) throw new Exception("no Vulkan device, " + listed);
        var p = new byte[4096]; // VkPhysicalDeviceProperties is 824 bytes: apiVersion first, the name from byte 20.
        Named<DeviceProperties>(get(instance, "vkGetPhysicalDeviceProperties"), "vkGetPhysicalDeviceProperties")(devices[0], p);
        uint v = BitConverter.ToUInt32(p, 0);
        Named<DestroyInstance>(get(instance, "vkDestroyInstance"), "vkDestroyInstance")(instance, IntPtr.Zero);
        return string.Format("{0}, Vulkan {1}.{2}.{3}", Encoding.ASCII.GetString(p, 20, 256).Split('\0')[0], v >> 22 & 127, v >> 12 & 1023, v & 4095);
    }
}
'@

$failed = 0
function Show-Proof([string] $Name, [scriptblock] $Proof, [switch] $Optional) {
    try { Write-Host ('{0,-22} {1}' -f $Name, (& $Proof)) }
    catch {
        $why = $_.Exception.GetBaseException().Message
        if ($Optional) { Write-Host ('{0,-22} no: {1}' -f $Name, $why) }
        else { Write-Host "::error::${Name}: $why"; $script:failed++ }
    }
}
Write-Host ('{0,-22} {1}, session {2}' -f 'Windows', [Environment]::OSVersion.Version, (Get-Process -Id $PID).SessionId)
Show-Proof 'D3D12, WARP' { [Prove]::D3D12() }
Show-Proof 'D3D11, WARP' { [Prove]::D3D11() }
Show-Proof 'Swapchain on a window' { [Prove]::SwapChainOnWindow() } -Optional
Show-Proof 'Vulkan loader' { if (Test-Path "$env:SystemRoot\System32\vulkan-1.dll") { 'installed' } else { throw 'vulkan-1.dll is not installed' } } -Optional
if ($Mesa) {
    $env:GALLIUM_DRIVER = 'llvmpipe'
    Show-Proof 'OpenGL 4.6, Mesa' { [Prove]::OpenGL((Join-Path $Mesa 'opengl32.dll')) }
    Show-Proof 'Vulkan, Mesa' { [Prove]::Vulkan((Join-Path $Mesa 'vulkan_lvp.dll')) }
}
exit $failed
