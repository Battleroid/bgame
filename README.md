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
- **M3** Vulkan backend: full triangle, pure Blood `@indirect` dispatch, HLSL→SPIR-V.
- **M4** D3D12 backend: full triangle, pure Blood COM-vtable dispatch, HLSL→DXIL.
- **M5** D3D11 backend: full triangle, pure Blood COM-vtable dispatch, HLSL→DXBC (`fxc`).
- **M6** unified engine entry (`engine.blood`): one `bgame.main` selects Vulkan / D3D12 / D3D11 /
  OpenGL via a `Backend` enum.
- **M7 (engine depth)** backend-agnostic `Gpu` service: a game writes `needs { Gpu }` and calls
  `Gpu.clear` / `Gpu.present`; `main` builds one stateful layer (`Gpu.Vulkan`, `Gpu.D3d12`,
  `Gpu.D3d11`, or `Gpu.OpenGl`) over a `std.hot`-boxed per-backend state. All four backends render
  the same `game_loop()` — no game code names a driver. A separate `Targets` service adds offscreen
  render targets (`create`/`bind`/`unbind`/`destroy`) on all four backends — render-to-texture.
  `camera.blood` supplies the view/projection matrices for it.

The foundation sits beside it: deterministic `math.blood` (Vec3/Quat/Mat4 + perspective/look-at),
`rng.blood` (SplitMix64 + `fork`), `app.blood` (fixed-timestep `Tick`/`Stepper`), and
`input.blood` (16-word `Input` record, ABI-compatible with roundup2/abyssal for lockstep netcode).

- **M8 (engine depth, core)** — the reusable engine framework:
  - `ecs.blood` — generational entity arena (`World`) + sparse-set component columns (`Column<T>`),
    O(1) spawn/despawn/insert/remove with swap-remove and sparse patching.
  - `assets.blood` — `Sound` (16-bit PCM WAV parser) + `Mesh` (Wavefront OBJ parser with fan
    triangulation) + `std.sys.Fs` loaders; defensive `.None` on malformed input.
  - `frame.blood` — declarative frame graph: passes name their read/write render targets, `compile`
    topologically orders them (refusing cycles), and `lifetimes` computes each target's
    write→read span for transient-target allocation/aliasing.
- **M9 (game-facing)** — deterministic primitives the games need:
  - `input.blood` — `Input` record + `Keyboard.poll` (VK → button/axis mapping with held/pressed
    edge detection) + `win32_key_down` (GetAsyncKeyState), ABI-compatible with roundup2/abyssal.
  - `noise.blood` — value noise (`Noise.at`/`fbm`/`ridge`/`solid`/`smooth`) ported from
    roundup2/abyssal's `core/noise`, so one seed gives one world.
  - `sdf.blood` — signed-distance functions (`sd_sphere`/`box`/`capsule`/`plane`) + sphere-tracing
    ray march + closest-point, the geometry core abyssal's `World.distance`/`ray` use.
  - `math.blood` — `Place` (hierarchical transform: `within`/`place_point`/`place_dir`) for model
    placement, alongside `Vec3`/`Quat`/`Mat4`.
  - `bits.blood` — bit-packed wire I/O (`Pen`/`Reader`: exponential-Golomb `uint`/`int`, `exact`
    floats, defensive reads that never trap on malformed bytes).
  - `page.blood` — deterministic lockstep `Page`: delta-compressed state sync (`tell`/`hear` + the
    `num`/`vec`/`moved`/`timer`/`clock`/`chance` carries), ported from roundup2's `net.Page`.
  - `audio.blood` — audio mixer core (`distance_gain` roll-off + equal-power `pan_gains` +
    mono→stereo `mix`); the games layer `pkg/audio` DSP and synth voices on top.
  - `ui.blood` — 2D layout (`UiRect` `inset`/`column`/`row`/`place`), the strip/grid/anchor math
    behind menus and HUDs.
  - `path.blood` — A* over a nav grid (`NavGrid` + `astar`, Manhattan heuristic, unreachable →
    `.None`).
  - `particles.blood` — fixed particle pool (`Pool.spawn`/`step`/`alive`, ring recycles the oldest
    slot, no allocation in a step).
  - `scheduler.blood` — deterministic tick-based `Scheduler` (`schedule`/`due`, insertion-order
    firing), for "do X in N steps" / "expire at tick T" logic.
  - `config.blood` — `key = value` config parser with typed getters (`str`/`f32`/`u32`/`bool`).
  - `profile.blood` — `FrameTimer` (exponential moving average, worst frame, FPS).
  - `replay.blood` — `Replay` (seed + per-tick `Input`, saved/loaded through `Pen`/`Reader`) for
    deterministic replays.
  - `hotreload.blood` — asset hot-reload `Watcher` (mtime tracking + `mtime_of` via `std.sys.Fs`).
  - `camera.blood` — `Camera` (view/projection/view-proj matrices from yaw/pitch/fov/aspect).
  - `session.blood` — lockstep `Session` (`Role` host/guest + seed/tick/rng) + `Page.predict`
    (ahead-of-host prediction).

All four Windows backends drive the GPU directly — no Dawn, wgpu-native, SDL or GLFW. macOS
Metal is deferred (requires a Mac host).

Shaders are authored once in HLSL (`shaders/*.hlsl`) and compiled offline to SPIR-V (`dxc -spirv`),
DXIL (`dxc`) and DXBC (`fxc`); `tools/build-shaders.ps1` regenerates `vk_shim.c`, which embeds the
bytecode and exposes a scratch `malloc` so Blood can build the structs that hold nested pointers —
no runtime shader compilation, no translation layer.

## Build

Requirements: Blood 0.0.25, LLVM (Clang 16+ and `lld-link.exe`) on `PATH`, VS C++ Build Tools
and the Windows 10/11 SDK.

```powershell
$env:Path = 'C:\Program Files\LLVM\bin;' + $env:Path
$env:BLOOD_CC = 'C:\Program Files\LLVM\bin\clang.exe'
blood build bgame.main -o bgame.exe --target x86_64-pc-windows-msvc   # Vulkan triangle
.\bgame.exe
```

Regenerate shaders (only when `shaders/*.hlsl` changes; needs the DirectXShaderCompiler `dxc`):

```powershell
pwsh tools\build-shaders.ps1 -Dxc A:\tmp\dxc\bin\x64\dxc.exe
```
