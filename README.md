# bgame

A direct-to-driver native game engine/framework in [Blood](https://blood-lang.org) — no Dawn,
no wgpu-native, no SDL, no GLFW. Windows executables talk straight to `opengl32`/`vulkan-1`/
`d3d11`/`d3d12` via Blood's own `extern service` + `@indirect` FFI; macOS will use `pkg/objc`
Metal.

## Status

- **M0** toolchain: Blood 0.0.25 pinned; native `.exe` builds (Clang 16+/lld-link/MSVC/SDK).
- **M1** FFI core: pure-Blood Win32 window (`extern service`, `@repr(C)`, `GetProcAddress`),
  and `@indirect` raw function-pointer calls verified.
- **M2** OpenGL (WGL) backend: colored triangle through `opengl32`/`gdi32`.

## Build

Requirements: Blood 0.0.25, LLVM (Clang 16+ and `lld-link.exe`) on `PATH`, VS C++ Build Tools
and the Windows 10/11 SDK.

```powershell
$env:Path = 'C:\Program Files\LLVM\bin;' + $env:Path
$env:BLOOD_CC = 'C:\Program Files\LLVM\bin\clang.exe'
blood build bgame.main -o bgame.exe --target x86_64-pc-windows-msvc
.\bgame.exe
```
