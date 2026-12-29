# The conformance program

`examples/conformance/` draws and computes the same small offscreen cases through `bgame.Gpu` on any backend, reads them back and compares them with what arithmetic says. It is how a backend proves itself.

```powershell
node tools/shaders/build.mjs --out build/shaders/conformance examples/conformance/shaders/shaders.json
```

```powershell
blood build conformance.main -o build/conformance.exe
```

```powershell
build/conformance.exe sim
```

- `conformance <backend> [software] [case or group ...] [--shaders FOLDER] [--save FOLDER]`. `software` asks for WARP or Mesa. `draw` runs all of `draw.*`, `draw.up` only that one. `conformance list` names them all.
- It ends with 0 when all is well, 1 when a case failed or the backend didn't open, 64 when it didn't understand.
- A failure says the case, the comparison, the first wrong pixel with what came and what was wanted, how much it may be off and why, and how many pixels are wrong. `--save` writes both pictures as PNG, enlarged so that one pixel is easy to see, always opaque, gray where nothing is expected.
- **`sim`** draws nothing. There a case has to keep every rule, and what copies, uploads and clears leave is compared.

## Add a backend

A name in `BACKENDS` and a line in the `match` of `main`, both in `main.blood`, and its package in `package.blood` with `allow_ffi: true`. The line stands in `main` itself, since Blood lets nobody else provide what calls C.

A backend of one system stands behind `if std.os.target() is .Windows { .. } else { fail bgame.GpuError.NoDevice }`. Without that the program doesn't link on the others, whose build has none of its C.

## Add a case

One function in the file of its group, and one line in that file's `*_cases`. It asks for `bgame.Gpu` alone.

- `picture`, `words` and `expect` compare. **What is wanted is worked out from the rule, in Blood, and never copied from what a backend gave.** Where cards may differ, give `.None`: that pixel isn't looked at.
- `EXACT` is the default. Anything wider needs its reason in the `Tolerance`, and the failure prints it. When a backend misses it, the backend is wrong until somebody shows otherwise.
- Choose numbers that floats hold exactly, and places where no edge runs through a pixel's middle, unless that is what is tested.
- `.MemoryOnly` holds `Gpu.Sim` to it, too: only for what needs no shader and no triangle.
- Then change something on purpose and see that it fails: a line in `prove.mjs`, or something in a backend.

## Show that the cases can fail

```powershell
node examples/conformance/prove.mjs build/conformance.exe d3d11 software
```

It spoils one shader at a time in a copy, runs all cases, and ends with 1 unless exactly the cases fail that should. With `--formats dxbc` it builds only what the backend takes. Half a minute on WARP.

## What it doesn't look at

- A window: `surface.frame` runs on `Gpu.Sim`, and offscreen it only sees that `NoSurface` comes. A runner has no screen.
- Validation messages: a backend makes those failures itself.
- Behind the end of a buffer only that nothing of another buffer is read or written, since Vulkan promises no more.
- `arrayLength` of a buffer that the shader never reads. NVIDIA's OpenGL driver drops such a buffer and says 0, though the GLSL is right.
- Which pixel a line begins and ends on.
