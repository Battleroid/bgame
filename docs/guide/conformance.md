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

- `conformance <backend> [software] [debug] [case or group ...] [--shaders FOLDER] [--save FOLDER] [--need-rays]`. `software` asks for WARP or Mesa. `debug` turns on the API's own checks, D3D's debug layer ("Graphics Tools", an optional part of Windows), Khronos' validation (the Vulkan SDK) or OpenGL's debug context, and what they find is a failure. `draw` runs all of `draw.*`, `draw.up` only that one. `conformance list` names them all.
- It ends with 0 when all is well, 1 when a case failed or the backend didn't open, 64 when it didn't understand.
- A failure says the case, the comparison, the first wrong pixel with what came and what was wanted, how much it may be off and why, and how many pixels are wrong. `--save` writes both pictures as PNG, enlarged so that one pixel is easy to see, always opaque, gray where nothing is expected.
- **`rays.*`** needs a card with units for rays, and says `skipped` on another, which has `rays.without` instead. With `--need-rays` that is a failure: say it wherever the card is known to have them, WARP and Mesa's Vulkan included, so that nothing is skipped by accident.
- **On WARP a case for rays gets three rounds,** and says `again` for each further one. WARP builds a mesh wrong now and then, a C program without bgame shows the same, and rays then miss what is there. Every case can meet it, `rays.against_walk` in 3 to 5 of 100 runs. A mistake of the backend's that comes and goes can hide in this, so run the cases on a card as well, where one round has to do.
- **`sim`** draws nothing and looks at no `software`. There a case has to keep every rule, and what copies, uploads and clears leave is compared.

## Add a backend

A name in `Backend` and `BACKENDS`, which then has one more, and a line in the `match` of `main`, all in `main.blood`, and its package in `package.blood` with `allow_ffi: true`. The line stands in `main` itself, since Blood lets nobody else provide what calls C.

A backend of one system stands behind `if std.os.target() is .Windows { .. } else { fail bgame.GpuError.NoDevice }`. Without that the program doesn't link on the others, whose build has none of its C.

## Add a case

One function in the file of its group, and one line in that file's `*_cases`. It asks for `bgame.Gpu` alone.

- `picture`, `words` and `expect` compare. **What is wanted is worked out from the rule, in Blood, and never copied from what a backend gave.** Where cards may differ, give `.None`: that pixel isn't looked at.
- `EXACT` is the default. Anything wider needs its reason in the `Tolerance`, and the failure prints it. When a backend misses it, the backend is wrong until somebody shows otherwise.
- Choose numbers that floats hold exactly, and places where no edge runs through a pixel's middle, unless that is what is tested.
- `.MemoryOnly` holds `Gpu.Sim` to it, too: only for what needs no shader and no triangle.
- Then change something on purpose and see that it fails: a line in `prove.mjs`, or something in a backend.

## Show that the cases can fail

With any backend that draws:

```powershell
node examples/conformance/prove.mjs build/conformance.exe d3d11 software
```

It spoils one shader at a time in a copy, or leaves out an option of `shaders.json`, runs all cases, and ends with 1 unless exactly the cases fail that should. With `--formats dxbc` it builds only what the backend takes. Shaders that have no code for the backend, such as `rays` on D3D11 and OpenGL, are left out, and it says how many mistakes that were. Half a minute on WARP; without `software` one run comes after the other, since the card is shared.

A shader doesn't reach uploads, copies, clears, masks, viewports or time. For those a backend was spoiled: D3D11 in 74 places, such as an offset left out or a state left as it was. A case noticed 71 of them, and the other three change nothing that can be seen on WARP. Do the same for a new backend.

## What is known to miss a case

SwiftShader, the Vulkan driver in Chrome and Edge, misses two, and no other driver tried does:

- `depth.bias`: it takes the size of a step from each pixel's depth, where Vulkan says the largest of the triangle.
- `load.views`: `textureLoad` at level 0 of a view that begins at mip 1 gives mip 2. A sampler finds the right one.

## What it doesn't look at

- `robustImageAccess` on Vulkan: no driver tried shows anything else without it, so no spoiled shader can prove it. `examples/vulkan` looks at whether the device was asked for it.
- A window: `surface.frame` runs on `Gpu.Sim`, and offscreen it only sees that `NoSurface` comes. A runner has no screen.
- `Busy`, `ShaderRefused` and `PipelineRefused`, and the limits: as many attributes or bytes of a uniform as the contract allows.
- Layers in every combination: storage lists only as `Rgba8Unorm`, no whole numbers in a list, depth with mips only through `textureLoad`.
- What the contract doesn't say, but the cases ask: that comparing samplers mix with linear filters (`depth.smooth`), that anisotropy picks the mip of the shorter way (`sampler.slanted`), and that a line stays on its pixels (`draw.lines`). Vulkan and OpenGL leave all three to the card.
- Without `debug`: what the API itself would have said.
- Behind the end of a buffer only that nothing of another buffer is read or written, since Vulkan promises no more.
- `arrayLength` of a buffer that the shader never reads. NVIDIA's OpenGL driver drops such a buffer and says 0, though the GLSL is right.
- Which pixel a line begins and ends on.
