# Packages

| Package | Folder | What |
|---|---|---|
| `bgame` | `pkg/bgame/` | the core: contracts, math, chance, netcode, entities. Pure |
| `bgame_tasks` | `pkg/tasks/` | what needs threads, for the core may not even mention `std.tasks.Tasks`: many pipelines at once |
| `bgame_vulkan` | `pkg/vulkan/` | Vulkan, for Windows and Linux |
| `bgame_windows` | `pkg/windows/` | window, input, clock, sound, D3D12, D3D11, OpenGL: each a folder in `src/` and a namespace of its own |
| `bgame_linux` | `pkg/linux/` | X11, ALSA, and the surface for Vulkan |
| `triangle` | `examples/triangle/` | a program: the first four backends, Windows only |
| `bgame_macos` | `pkg/macos/` | a skeleton: `open()` fails with `Unsupported`, on every machine. Nobody has a Mac to build it on |

`workspace.blood` ties them together, so `blood check` and `blood test` cover all of them.

## What a downloaded package may not do

Blood is stricter with a package that somebody downloads than with the same code in its own workspace, and Blood Bank tests the downloaded one. `blood check` here doesn't show it; `node tools/bank-check.mjs` does.

- **It never holds `std.Unsafe`.** No reading or writing through `Ptr` and `MutPtr`, no `@indirect` call, not even with `--allow-ffi`. Only the program itself may.
- **It may not even mention a capability it wasn't given,** such as `std.sys.Fs` in a `needs`.
- **Its test dependencies aren't fetched,** so `verify` is only used in files named `*_tests.blood`, which are skipped then. In a `test` inside another file it fails the check.
- **Its `main` counts as a program's.** Programs live in `examples/`, each a package with an `entry`.
- **No package of ours at the root of the repository:** the ones beside it couldn't depend on it once downloaded (`must resolve to a subdirectory`). So the core is in `pkg/bgame/`.

## Calling a driver without `std.Unsafe`

`extern service` is allowed with `--allow-ffi`. So the package brings a small C file that holds the function pointers and calls them, and all the rest is Blood:

```c
void bgame_vk_cmd_draw(const Table* t, VkCommandBuffer cmd, uint32_t n, uint32_t instances) { t->cmd_draw(cmd, n, instances, 0, 0); }
```

```blood
@repr(transparent) pub struct Table { priv raw: u64 }     // a C pointer nobody can forge; Option<Table> is NULL
extern service Vk { fn cmd_draw(t: Table, cmd: Commands, n: u32, instances: u32) = "bgame_vk_cmd_draw" }
pub linear struct Device { priv t: Table }                // has to be closed, or it doesn't compile
```

`@repr(C)` structs go over as pointers and `[T]` as pointer and length. A struct that points to others is put together in C, on the stack.

A game's `main` gives access and picks the layer: `provide { bgame_vulkan.Vk } { … provide { bgame_vulkan.Compiler, bgame_vulkan.Driver(.Some(w), bgame_vulkan.Options {}), Gpu.Hosted } { game() } }`.

**A function that the system calls** (`@c_fn`) has `@target(os: …)` above it. Without that Blood puts it, and all that it calls, into every program that knows the package, on every system, and leaves it to the linker to throw it out. The linker can't always: some versions of Clang keep the jump tables of all functions in an object together, so one that is used, of any `match`, keeps the others, and the C they call isn't there on another system.

A program without a console on Windows: `windows.md`, "Without a console".

## A new package

- A `///` description above `Package`: Blood Bank leaves a library without one out as soon as a program lives outside `examples/`, and then takes at most 12 packages.
- `caps` always written, as few as it needs. FFI symbols one on a line, grouped by folder, so that branches merge: several tracks write in `pkg/windows/package.blood` at once, each under its own comment.
