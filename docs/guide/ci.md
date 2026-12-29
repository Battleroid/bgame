# CI

| Workflow | When | What |
|---|---|---|
| `check.yml` | pull requests, `master` | **has to be green before a merge;** the coordinator sees to that, GitHub doesn't enforce it. Linux: check, lint, test, the programs that must not compile, `bank-check`. Windows: check, lint, test, build of `triangle.main` |
| `drawing.yml` | pull requests, `master` | proves that the graphics APIs work without a card, then runs `examples/conformance` on each, Vulkan's validation layers, and `pkg/linux/proof`. What a case drew wrong is an artifact of the run |
| `newest.yml` | daily at 14:23 UTC, or by hand | check, test and `bank-check` with the newest Blood, unless that is the pinned one |

## Rules

- **Only `pull_request`, never `pull_request_target`,** and no secrets, so a fork's code can't reach anything. Every job has `contents: read`; only `newest.yml`'s last job may write, and only issues.
- **Actions are pinned by commit,** with the version behind it. Prefer a few lines of our own to a new action.
- **`.github/actions/blood` brings the compiler:** the release in `tools/blood-version`, compared with its `SHA256SUMS.txt` and with `pinned-sha256.txt` on every run, also when it comes from the cache. Moving the pin needs the new version's two lines in there. It sets `BLOOD` and `BLOOD_PKG_CACHE` and fetches what `package.lock` names.
- **`blood lint` ends with 1 on a warning,** not on advice. So a warning blocks a merge.
- **A test for one system** has `@target(os: "windows")`. A test that needs a graphics card or its driver has `@tag("gpu")`: CI leaves those out of `blood test` with `--skip-tag gpu`, and you run them. On Linux `desktop`, `sound` and `measure` are left out as well; `drawing.yml` runs the first two on a screen and a sound card that exist only in memory.
- What a workflow does beyond one command is a script, so that it can be tried before a push.

## The same here

| Step | Command |
|---|---|
| install | `node .github/actions/blood/install.mjs <version> <downloads> <folder>` |
| newest | in a throwaway clone on Linux: `BLOOD=<path> node .github/scripts/newest.mjs`; any other version will do |
| drawing | `bash .github/scripts/prove-linux.sh`, `powershell -File .github/scripts/prove-windows.ps1` |

## The newest Blood

One issue, "The newest Blood breaks bgame", is opened, kept up to date and closed by `newest-issue.mjs`. What fails is tried again with the pinned Blood, and only counts if it passes there. When the network is in the way or `master` is broken anyway, the run fails and the issue stays as it is. Moving the pin to the newest stops the daily check until the next release, so the commit that does it closes the issue with `Fixes`. GitHub switches off schedules in a public repository after 60 days without activity; its Actions page switches them on again.

## Drawing without a graphics card

GitHub's runners have none. "Seen" is a result of the proof scripts, on Ubuntu 24.04 in a container or on Windows 11; "expected" is what the sources say and nobody here has run yet.

| | How | |
|---|---|---|
| Linux, Vulkan | `mesa-vulkan-drivers`: llvmpipe, Vulkan 1.4. With `xvfb-run` also windows and swapchains (X11) | seen |
| Linux, OpenGL | `libgl1-mesa-dri`: llvmpipe, 4.5. It has all extensions of 4.6, and says 4.6 with `MESA_GL_VERSION_OVERRIDE=4.6` | seen |
| Windows, D3D12 | WARP, part of Windows: `IDXGIFactory4.EnumWarpAdapter`. Feature level 12_1, shader model 6.8 | seen on Windows 11, expected on the runner |
| Windows, D3D11 | WARP: driver type `D3D_DRIVER_TYPE_WARP`. Feature level 11_1 | seen |
| Windows, OpenGL 4.6 | Windows only has 1.1. Mesa's `opengl32.dll` and `libgallium_wgl.dll` beside the program, `GALLIUM_DRIVER=llvmpipe` | expected |
| Windows, Vulkan | Mesa's `vulkan_lvp.dll`, with `VK_DRIVER_FILES` naming its `lvp_icd.x86_64.json`. The loader `vulkan-1.dll` isn't part of Windows; it comes with the Vulkan SDK or runtime of LunarG and has to be installed too | expected |

- `get-mesa.ps1` fetches Mesa for Windows, pinned by hash.
- **Vulkan's loader ignores `VK_DRIVER_FILES` for an administrator,** which the Windows runner is. There the driver is registered under `HKLM\SOFTWARE\Khronos\Vulkan\Drivers`.
- **A runner's jobs on Windows run in session 0,** where DXGI can't make a swapchain (wgpu's CI starts its one window test in session 1 with PsExec for that reason). So conformance tests draw offscreen and read back. The proof reports it as "Swapchain on a window".
- A backend that is to run here needs a way to ask for the software adapter.
