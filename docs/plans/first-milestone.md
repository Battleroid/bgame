# First milestone: three systems, a full GPU layer, and a game that runs on it

bgame gets packages for Windows, Linux and macOS, each labeled "Works" on Blood Bank, and a GPU layer that a real renderer can be built on. A game that exists for the browser is then moved onto it.

**Decided**
- **Blood 0.0.26** everywhere. A newer one is its own task.
- All four Windows backends (Vulkan, D3D12, D3D11, OpenGL) get the full GPU layer.
- macOS is a skeleton for now.

## What the review found

**Why Blood Bank says "Fails check"** (Blood 0.0.26, Linux x86-64; it runs `blood pkg add`, then `blood check`, and never runs the code)
- Reported: `std.bytes.Writer` was removed in 0.0.26. Only a test uses it (`assets.blood:161-179`).
- Behind it: every backend function needs `std.Unsafe`, which a downloaded package may never hold, and the loaders need file access. 64 errors in all.
- Blood has released about daily (0.0.21 to 0.0.26 in five days) and the site always uses the newest, so the label can break again without any change here.

**Gaps, most serious first**

| Area | Gap |
|---|---|
| GPU | `Gpu` has only `clear` and `present`, and `clear` also draws a hard-coded triangle. No buffers, textures, samplers, depth, compute, pipelines, readback or timing |
| Vulkan correctness | No fences: the command buffer is reset while it may still be in use. An offscreen pass signals `render_finished` with nothing waiting on it. Memory type 0 is assumed. `heap()` leaks several allocations every frame |
| D3D12 | The debug layer is always on, and startup always writes `bgame_trace.txt` |
| OpenGL | 1.x immediate mode; needs a 4.6 core context |
| Window | Fixed 640 x 480. No resize, close, fullscreen, focus or DPI handling. Every loop ends after 120 frames |
| Input | `Keyboard.poll` never fills mouse look, wheel or pointer. No raw mouse, no gamepad |
| Audio | A mixer, but no output device |
| Assets | WAV and OBJ only. No GLB, PNG, skinning or animation |
| Frame graph | Orders passes, but nothing executes them |
| Structure | One flat package. Win32 types sit in `main.blood`, and every backend needs them |
| Project | No CI, license, `AGENTS.md`, contracts or guides. No tests of what is drawn |
| Blood itself | The code reads like C in Blood syntax. GPU objects are bare `u64`s, failures are `err: u8` codes, startup failures leave earlier objects open, and nothing uses `linear`, `defer` or `@budget`. See the next section |

The behavior of math, RNG, ECS, noise and netcode is worth keeping; how they are written gets a pass too. Everything not fixed below goes into `TODO.md`.

## Blood, used fully

You: "i want this to make use of blood's advantages full send, no slop work, no laziness". This is what that means here, and each line is checked before a merge.

| Blood gives us | bgame today | bgame after |
|---|---|---|
| `linear` types | `u64` handles; leaks and double frees are possible | Buffers, textures, pipelines, passes, windows and audio streams are `linear`. Forgetting to free one or end a pass **doesn't compile** |
| States as types | Nothing stops a draw outside a pass | An encoder becomes a pass and turns back into an encoder, so commands in the wrong order don't compile |
| `fails`, `errdefer` | `return State { err: 7 }` | Typed errors that say what failed. A half-finished startup cleans up after itself |
| Services and layers | One `Gpu` with two calls | Window, Input, Audio, Clock and Gpu are services. Each has a real layer and a simulated one, so game code tests without a window or a card |
| `caps: []` | On the one package | Core provably touches no file, clock or network. Only platform packages use FFI |
| `@budget(max_heap_allocs: 0)` | Several allocations every frame | A drawn frame, a simulation step and an audio block allocate nothing, held by tests |
| `requires`, checked number types | Nearly unused | Sizes, offsets and alignments are checked at the edge, before the driver sees them |
| `@derive(abi.C, abi.Hlsl, abi.Wgsl)` | Driver structs copied by hand, three sizes tested | Struct layouts checked against the real headers. Shader structs come from the Blood type, so the two can't disagree |
| Scoped tasks, channels | Single thread | Asset loading and command recording in parallel; the audio thread is fed through a queue without locks |
| `SoA`, `simd` | Unused | Used for particles, skinning, culling and mixing where `blood bench` shows a gain, with a plain version beside it as the test |
| `verify`, tape tests, `--fuzz` | A few fixed examples | Every parser, the wire format and the netcode get property tests and fuzzing. Resource lifetimes are checked against a model |
| Hot reload (`--emit dylib`) | Only watches file times | Game code and shaders reload while the game runs, in development builds |

**Blood's own `gpu` package** has this contract already, but its handles can't be made by outside backends yet, and it lacks depth targets, samplers and texture arrays. So bgame's contract follows its shape and names, and uses its ring buffer, lease tracker, cache and layout code directly. Moving onto it later stays easy. Blood's `image` and `audio` packages replace hand-written PNG and signal processing.

**What doesn't get merged**
- C code that does more than call the system. A downloaded package may never hold `std.Unsafe`, so it can't call function pointers itself: each driver call goes through one short C function (`docs/guide/packages.md`). All logic and all lifetimes are Blood. Embedded shader bytes are data, not code.
- Stubs, "for now" paths, ignored errors, or a feature reported as done that nobody ran. The macOS skeleton is the one agreed exception and says so when run.
- A speed claim without `blood bench` or `blood profile` numbers.
- An opaque `u64` in a public signature, or `std.Unsafe` in any library.
- Anything `blood lint` flags, or that a second session, given the diff without the author's conclusions, finds wrong.

## Target layout

```
workspace.blood            members, toolchain 0.0.26
pkg/bgame/                 bgame: core and service contracts, no FFI, caps []
pkg/vulkan/                bgame_vulkan: shared by Windows and Linux
pkg/windows/               bgame_windows: window, input, audio, D3D12, D3D11, OpenGL
pkg/linux/                 bgame_linux: X11 window, input, ALSA audio, Vulkan surface
pkg/macos/                 bgame_macos: skeleton, reports "not supported" when run
examples/                  programs (triangle, conformance); the only place with a main
```

- A game depends on `bgame` plus one platform package, and only its small `main` names the platform.
- `bgame_vulkan` asks a small `VkPlatform` service for the loader, extension name and surface, so it contains no Win32.
- Linux libraries are opened at run time, so checking and linking need no development packages.
- Until their tracks replace them, the first four backends live in `examples/triangle/`, a program, which may use `std.Unsafe`.
- Every manifest gets a `///` description. Blood Bank requires that once a repo also holds programs, and allows at most 12 sibling packages.
- The core is in `pkg/bgame/`, not at the root: a downloaded package can't depend on one at the root of its repository. Its Blood Bank page moves with it.

## Work

Two short stages have to run in order. Everything after them is cut so that sessions share no files and wait only for a contract, never for each other's code.

```
A  ground rules + green label ──┐
A  shader spike, rules spike    ├─► B  split + contracts ─┬─► C  bgame, 13 tracks at once ──┐
A  contracts drafted ───────────┘                         │                                 ├─► play it
                                                          └─► label "Works" ─► D  game, 7 tracks
```

### Stage A: four jobs at once
| Job | Done when |
|---|---|
| **Green label**: Blood 0.0.26 for Windows and WSL, `Vec<u8>` for `std.bytes.Writer`, programs to `examples/`, `tools/bank-check.mjs` repeating the site's steps, `AGENTS.md` and guides | `bank-check` passes and it is pushed. The site checks daily at 20:17 UTC; nothing waits for that but stage D |
| **Shader spike** | A real game's WGSL goes through `naga` to SPIR-V, DXIL, DXBC and GLSL, with a list of what fails |
| **Rules spike** | We know how the game's rules, a package in another repository, are used from here |
| **Contracts** | `Gpu`, `Window`, `Input`, `Audio`, `Clock` and `VkPlatform` are drafted as Blood services, WebGPU-shaped, since the game's renderer is |

### Stage B: the contracts go in
- The core is already in folders by track, so tracks 10 to 13 don't wait for this.
- The agreed contracts with their simulated layers join `src/`, and each system's package starts with its folder.
- `package.blood` lists FFI symbols one per line, grouped by folder, so parallel branches merge cleanly.
- **Gate: all five packages say "Works" on Blood Bank.** It opens stage D. Stage C starts at once.

### Stage C: bgame, all at once
| # | Track | Owns | Waits for |
|---|---|---|---|
| 1 | Vulkan | `pkg/vulkan/` | B |
| 2 | D3D12 | `pkg/windows/d3d12/` | B |
| 3 | D3D11 | `pkg/windows/d3d11/` | B |
| 4 | OpenGL 4.6 | `pkg/windows/gl/` | B |
| 5 | Conformance: the same offscreen cases on every backend, read back and compared | `examples/conformance/` | B, written against the simulated layer |
| 6 | Shader tool: WGSL to all four formats offline, replaces `build-shaders.ps1` | `tools/shaders/`, `shaders/` | shader spike |
| 7 | Windows window and input: resize, close, fullscreen, DPI, raw mouse, wheel, gamepad, frame clock | `pkg/windows/window/` | B |
| 8 | Windows sound: WASAPI | `pkg/windows/audio/` | B |
| 9 | Linux: X11, input, ALSA, Vulkan surface | `pkg/linux/` | B; pictures need 1 |
| 10 | Assets: GLB with skins and clips, PNG, WAV | `pkg/bgame/src/assets/` | nothing |
| 11 | Core, numbers: math, noise, sdf, rng, ecs, particles, path | `pkg/bgame/src/number/`, `pkg/bgame/src/world/` | nothing |
| 12 | Core, network: bits, page, session, replay, input records | `pkg/bgame/src/net/` | nothing |
| 13 | CI: Windows and Linux, `bank-check`, nightly run on the newest Blood, macOS skeleton | `.github/`, `pkg/macos/` | nothing |

- Backends are rewritten to the contract, not wrapped. All four start together. A contract problem that one finds goes to the coordinator, who changes it once for all.
- Tracks 11 and 12 rewrite to the standard above; results for the same seed must not change.

Stage D, the first game on it, is planned in that game's own private repository.

How the work is run is in `AGENTS.md`.

## Verification

| What | How |
|---|---|
| Blood Bank | `node tools/bank-check.mjs` passes for all five packages in WSL, then the site itself shows "Works" |
| Core | `blood check`, `blood lint` and `blood test` on Windows and Linux |
| Split | the triangle runs on all four backends before and after, with matching captures |
| GPU layer | `examples/conformance` passes on all four backends, without Vulkan or D3D12 validation errors |
| Blood standard | tests with `@budget(max_heap_allocs: 0)` for frame, step and audio block; small programs that must fail to compile (leaked buffer, draw outside a pass); `blood test --fuzz` on parsers; `blood bench` saved per release |
| Window, input, sound | run on this PC: resize, close, mouse look, a test tone |
| Linux | CI on a virtual display, plus a window through WSL |
| macOS | passes `blood check` only, and its guide says so |

## Main risks

- **All four backends** is the largest cost. OpenGL and D3D11 may not run every shader well. If one can't, I bring you the specific case.
- **Blood's daily releases** can break the label or the build. The nightly run shows it early.
