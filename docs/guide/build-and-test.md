# Build, run, test

Needs Blood in the version of `tools/blood-version`, Node 20 or newer, and LLVM. On Windows also the Visual C++ Build Tools and the Windows SDK.

| | Windows | Linux, and WSL |
|---|---|---|
| Blood | `~/.local/blood-<version>/bin/blood.exe` | `~/.local/blood-<version>/blood` |
| Clang | `C:\Program Files\LLVM\bin`, also on `PATH` for `lld-link`; `BLOOD_CC` names `clang.exe` | 16 or newer |

Unpack a release of `github.com/anomalyco/blood` there and compare it with its `SHA256SUMS.txt`. The `blood` on `PATH` may be another version: never call it bare. Set `BLOOD_TOOLCHAIN_AUTO=0`, so that it never fetches a compiler by itself.

| Command | What it does |
|---|---|
| `blood check`, `blood lint`, `blood test` | all packages of the workspace, a few seconds |
| `node tools/bank-check.mjs` | what Blood Bank does, at the last commit. On Windows it runs in WSL |
| `blood build triangle.main -o build/triangle.exe` | the triangle; run it with `vulkan`, `d3d12`, `d3d11` or `opengl`. It draws 120 pictures and ends with 0 |
| `pwsh tools/build-shaders.ps1 -Dxc <dxc.exe>` | the triangle's shaders, after a change to its `.hlsl` |

`build/` and `captures/` are never committed.
