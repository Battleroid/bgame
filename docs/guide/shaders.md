# Shaders

WGSL is the only source. `tools/shaders/build.mjs` turns it into what each backend loads, before the program is built. Nothing is translated at run time.

| Backend | Gets | By way of |
|---|---|---|
| Vulkan | `.spv`, SPIR-V 1.3 (Vulkan 1.1) | `naga`, `spirv-opt` |
| D3D12 | `.dxil`, shader model 6.0, or 6.5 with ray queries | `naga` to HLSL, `dxc` |
| D3D11 | `.dxbc`, shader model 5.0 (feature level 11.0) | `naga` to HLSL, `fxc` |
| OpenGL | `.glsl`, 4.60 core, as text | `naga` |

## Use

```powershell
cargo install naga-cli --version 31.0.1 --locked
```

```powershell
node tools/shaders/build.mjs --out build/shaders shaders/shaders.json
```

It takes `.wgsl` files as they are, or a list:

```json
{ "include": ["common"],
  "shaders": [
    { "file": "mesh.wgsl", "entries": ["vertex_main", "fragment_main"] },
    { "file": "mesh.wgsl", "name": "mesh_red", "instead": { "color.wgsl": "red.wgsl" } },
    { "file": "blur.wgsl", "constants": [{ "VERTICAL": 0 }, { "VERTICAL": 1 }] } ] }
```

- A line `// include: name.wgsl` is replaced with that file, looked for beside the file it is in, then in `include`. `instead` takes another file in its place; one that nothing includes is an error.
- `entries`: only these entry points; all without it. `constants`: values of `override`s, each set a file of its own. Numbers, `true` or `false`. `formats`: only these of what is asked for, see "Ray queries". `keepLoopCounters`: see "Loops". `keepLoadChecks`: see "Loads outside a texture". `mergeReturn`: see "Faster SPIR-V". `noContraction`: see "Every step rounded".
- Results are `<name>.<id>.<format>`, where `id` is the entry point and its constants (`main.VERTICAL1`), and one `<name>.json`.
- `--help` has the rest: `--formats`, `--only`, `--jobs`, `--keep` (the HLSL), `--report` (times), `--no-cache`.
- `naga` must be **31.0.1**, exactly: the tool changes naga's code afterwards and knows how this version writes them. For another version, change `NAGA` in `build.mjs` and run every check below.
- `dxc` and `fxc` come from the newest Windows SDK in its usual place, or `--dxc` and `--fxc`. The same tools and the same WGSL give the same bytes.
- `spirv-opt` comes from the [Vulkan SDK](https://vulkan.lunarg.com/sdk/home) (`VULKAN_SDK`, on Windows also `C:/VulkanSDK`), from `PATH`, or `--spirv-opt`. It was tried with 2026.5; a version that lacks one of the passes refuses it. The JSON says which one it was. Without one the tool stops, unless `--no-spirv-opt` asks for naga's SPIR-V as it is.
- What `dxc`, `fxc` and `spirv-opt` gave is kept in the system's temporary folder, by what they got and by the compiler with its libraries, so only what has changed is compiled.
- Errors name the WGSL file and line, through includes. If a compiler refuses naga's HLSL, the message has the entry point's line in WGSL, and the HLSL stays where the message says.

## The binding map

| | Vulkan | D3D12 | D3D11 | OpenGL |
|---|---|---|---|---|
| WGSL `@group(g) @binding(b)` | set `g`, binding `b` | register `b`, space `g` | counted from 0 for each letter | counted from 0 for each kind |
| uniform buffer | uniform buffer | `b` | `b` | `uniform` |
| storage buffer, `read` | storage buffer | `t`, raw | `t`, raw | `storage` |
| storage buffer, `read_write` | storage buffer | `u`, raw | `u`, raw | `storage` |
| texture | sampled image | `t` | `t` | texture units |
| sampler | sampler | `s` | `s` | texture units |
| storage texture | storage image | `u` | `u` | `image` |
| `acceleration_structure` | acceleration structure | `t` | none | none |
| first vertex and instance | - | root constants `b0, space15` | `b13` | - |

- D3D11 and OpenGL have no groups. There the numbers are counted over all entry points of a shader that are built, in order of group and binding. **They change when a shader's bindings change: read them from the JSON, never write them down.** One slot is the same for all entry points of a shader. Two globals at the same group and binding, for different entry points, share one.
- So the vertex and the fragment shader of a pipeline must come from the same shader in the list.
- **OpenGL texture units** stand for a texture with a sampler. `glUnits` lists them: `{ unit, texture: [g, b], sampler: [g, b] or null }`. Put the texture and its sampler object on that unit, or for `null` sampler object 0 and the texture's own compare mode off. One texture can be on two units.
- **First vertex and instance:** D3D's own counts begin at 0 whatever the draw says. Where an entry point has `firstVertex` or `firstInstance`, set `{ u32 first_vertex, u32 first_instance }` before the draw.

The JSON, `version` 1, begins with `name`, `naga` and, if there is SPIR-V, `spirvOpt`: the version of each, `null` with `--no-spirv-opt`. `noContraction` is there if it was asked for, `true` or the formats. Then:

| Field | What |
|---|---|
| `entries[]` | `name`, `id`, `stage`, `constants`, `workgroup`, `files` by format (one that the list leaves out is missing), `bindings` (places in the list below), `glUnits` (units it uses), `capabilities` (what a Vulkan device must be asked for; what all have isn't listed) |
| vertex entries | `inputs[]`: `location`, `name`, `type`; `firstVertex`, `firstInstance` |
| fragment entries | `outputs[]`: `location`, `type`; `blendSource` 0 and 1 where two of them are for one target (`@blend_src`) |
| `bindings[]` | `group`, `binding`, `name`, `kind` (`uniform`, `storage`, `texture`, `sampler`, `storageTexture`, `rayScene`), `stages` |
| buffers | `size`: the least it must be bound with, `@size` and `@align` counted, a list without an end as one; `stride` of that list; `access` |
| textures | `dimension`, `sample` (`float`, `depth`, `sint`, `uint`), `filtered`: used with a sampler; storage: `format`, `access` |
| samplers | `comparison` |
| each binding | `vulkan`, `d3d12`, `d3d11`, `gl`: where it goes. A `rayScene` has only the first two |

## Load them

`ShaderMap` in `pkg/bgame/src/assets/shader.blood` reads the JSON and says which files the backend needs. The game reads those, and gets a `ShaderModule`, which makes the shader:

```blood
let map = ShaderMap.from_json("mesh.json", json, Gpu.limits().api, ShaderLimits {})?
let codes = [std.sys.Fs.read("shaders/$file")? for file in map.files()]
let module = map.with_code(move codes)?
let shader = module.create()?          // again after `DeviceLost`, without reading anything
```

- A pipeline asks for an entry point by its `id`, constants included: `main.VERTICAL1`.
- **A `ShaderFileError` names the file, the entry point and the binding.** What the contract has no place for is `Unsupported` there, on every backend alike: `blendSource`, `sint`, `multisampled`, `1d`, `3d` and `cube` textures, storage textures that are read, buffers and textures written by a shader that draws, `i32` and `f16` inputs and outputs, every capability but `Int8` and `RayQuery`. So `sample_index`, `@interpolate(…, sample)` and `dot4U8Packed` build, but don't load.
- **`Invalid` is a map that contradicts itself,** such as two bindings on one register. The tool never writes one.
- **A new field in the JSON** that a backend has to know about needs a new `version`: the loader skips fields it doesn't know.

## What a backend must do

- **Coordinates stay WebGPU's.** Vulkan: a viewport of negative height. OpenGL: `glClipControl(GL_UPPER_LEFT, GL_ZERO_TO_ONE)`, and turn the picture over in the last blit.
- **Entry points:** `main` in GLSL, the WGSL name in SPIR-V. D3D doesn't ask.
- **D3D vertex inputs** have the semantic `LOC`, with the location as its index.
- **Ends of buffers:** SPIR-V and GLSL don't check them. Turn on `robustBufferAccess`, and make a robust context.
- **Loads outside a texture:** SPIR-V and GLSL leave those to the card, too. Turn on `robustImageAccess`, and make the same robust context.

## Loops

**Every loop must end.** One that doesn't is undefined for the driver: the compiler may drop what comes after it, or the card is lost.

naga ends every loop in SPIR-V and HLSL after 2^64 turns with a counter, and drivers can't unroll such a loop. A browser needs that for strangers' shaders. The tool takes the counters out, before `spirv-opt`, `dxc` and `fxc` (`tools/shaders/loops.mjs`). To keep them: `--keep-loop-counters`, or `"keepLoopCounters": true` for one shader of a list. An entry point with ray queries keeps them by itself. The checks of indices stay in any case.

naga gives GLSL no counters. There it puts what a loop does between two turns at its beginning, behind a flag, and that stops NVIDIA's driver from unrolling, too. The tool puts it at the end. A loop with a `continue` keeps its flag if it also has a `switch` and a `break if`.

`examples/shaders`, us, with naga's loops and with the tool's:

| | Vulkan | D3D12 | D3D11 | OpenGL |
|---|---|---|---|---|
| `paint`, fragment | 303, 278 | 435, 406 | 472, 423 | 546, 522 |
| `fill`, compute | 281, 263 | 408, 375 | 459, 398 | 473, 476 |
| `paint_lamp`, fragment | 735, 670 | 752, 685 | 819, 719 | 960, 949 |
| `fill_lamp`, compute | 716, 653 | 740, 680 | 784, 683 | 840, 838 |
| `paint_sum`, fragment | 340, 99 | 337, 149 | 168, 167 | 301, 110 |
| `fill_sum`, compute | 340, 102 | 350, 143 | 113, 113 | 294, 152 |

The `sum` ones are short loops with a fixed number of turns, which `fxc` unrolls by itself. HLSL has the same flag as GLSL, but without it nothing got faster, and `fxc` took half a minute for `paint_lamp`, so it stays.

All numbers here: RTX 4090, driver 610.88, SPIRV-Tools 2026.5, 1920 by 1080, the middle of 100 rounds in which the two took turns. The same code against itself is within 0.2 %. Compare only the two of a pair, since the card was in other use, too. Other cards weren't measured.

## Faster SPIR-V

`spirv-opt` runs over fragment and compute shaders with the passes in `optimize.mjs`. Another program's passes got up to 2.8 times faster with them. bgame's own shaders gain little. The time, where naga's code without counters takes 100:

| `examples/shaders` | as built | with `combine-access-chains` | `spirv-opt -O` |
|---|---|---|---|
| `paint`, fragment | 98 | 143 | 143 |
| `fill`, compute | 101 | 140 | 143 |
| `paint_lamp`, fragment | 97 | 97 | 71 |
| `fill_lamp`, compute | 97 | 97 | 71 |
| `paint_sum`, `fill_sum` | 100 | 100 | 100 |

- **`combine-access-chains` is left out.** It looks up a buffer's list anew at each use, where naga does it once at the top of the function. That alone made `paint` 1.4 times slower.
- **`inline-entry-points-exhaustive` is left out, and so is plain `-O`.** It helped the `lamp` ones by more than a quarter, and made shaders elsewhere up to 3 times slower.
- **`merge-return` is for fragment shaders alone,** unless `"mergeReturn": true` asks for it for the compute shaders of one shader of a list. Here it changes 3 % at most. Set it only where a measurement says so.
- **Vertex shaders stay as naga writes them, but for the counters and the loads.** No gain was seen, and two that compute the same place, one of them for the depth alone, keep doing it in the same way.

## Loads outside a texture

**What a shader may count on, on every backend:** `textureLoad` from a column, row, layer or mip that the view doesn't have, below 0 or too large, gives 0 in every channel of the format. The alpha of a format without one is 0 or 1 there (1 on all that was tried), so don't use it. `load.outside`, `load.outside_formats` and `load.outside_depth` in `examples/conformance` hold every backend to that.

naga would ask the texture for its size before every load, compare and branch. The card does that by itself where the API is told to, so the tool leaves it out:

| | Promised by | What is left in the shader |
|---|---|---|
| Vulkan | `robustImageAccess`: columns, rows, layers and samples. A mip that doesn't exist is left open; only `robustImageAccess2` covers it, an extension that not every card has | a look at the mip, unless it is the constant 0 (`tools/shaders/loads.mjs`) |
| D3D12, D3D11 | Direct3D itself | nothing, as ever |
| OpenGL | a robust context: "Texel Fetches", 11.1.3.2 in the specification of 4.6, mips and layers included. It says nothing of samples | nothing, or naga's checks in a shader that reads a texture with several samples |

`examples/shaders`, 49 loads for each pixel, us, with naga's checks and without:

| | Vulkan | OpenGL |
|---|---|---|
| `paint_loads`, fragment, mip 0 | 194, 56 | 66, 60 |
| `fill_loads`, compute, mip 0 | 196, 58 | 66, 60 |
| `paint_loads`, a mip that the compiler can't know | 234, 78 | 89, 81 |
| `fill_loads`, the same | 238, 81 | 89, 80 |

- D3D12 takes 59 for `fill_loads`. The other shaders load nothing and take as long as before.
- The rows with an unknown mip are the same filter with `i32(view.blobs) - 24`, which is 0, in place of `0`.
- **Write `0` where it is mip 0.** A variable costs the look, 1.4 times here.
- **`"keepLoadChecks": true`** for one shader of a list, or `--keep-load-checks`, leaves naga's checks in. No shader here is faster with them, so set it only where a measurement says so.
- **Code built like this needs a bgame that turns `robustImageAccess` on.** Without it what lies outside is undefined.

## Ray queries

A compute shader can ask the card's own units what a ray meets. WebGPU has no words for it yet, so these are naga's:

```wgsl
enable wgpu_ray_query;
@group(0) @binding(2) var world: acceleration_structure;
...
var q: ray_query;
rayQueryInitialize(&q, world, RayDesc(RAY_FLAG_NONE, 0xffu, least, most, start, way));
while (rayQueryProceed(&q)) {}
let hit = rayQueryGetCommittedIntersection(&q);     // hit.kind is RAY_QUERY_INTERSECTION_NONE when it met nothing
```

```json
{ "file": "rays.wgsl", "formats": ["spv", "dxil"] }
```

- **Direct3D 11 and OpenGL have nothing like it.** The list has to say so with `formats`, or the tool refuses. A shader that then gets no file at all still gets its JSON.
- **A file that enables them gives no DXBC and no GLSL for any entry point.** Put what every backend needs into a file of its own.
- An entry point with a ray query, or with an `acceleration_structure`, is made for shader model 6.5, by the same `dxc`, and has the capability `RayQuery`. The others in the file stay at 6.0.
- **Loop counters stay** in such an entry point, in all of its loops. Without them a loop of 8 rays took 1650 to 1730 us for a picture of 1920 by 1080 on Vulkan, and 890 to 950 with them (RTX 4090, driver 610.88). `"keepLoopCounters": false` takes them out: only where a measurement says so.
- naga puts checks around each query. The same shader by hand in HLSL took as long, so they stay.
- `hit.front_face`: the corners go around counterclockwise, seen from where the ray starts, in the mesh's own space.
- **WARP isn't exact about the least distance:** of 768 rays that began behind a triangle, 74 met it, up to 0.46 too early. A test should leave a meter between them.

`examples/conformance/shaders/rays.wgsl` met what a walk on the processor says on an RTX 4090 with Vulkan and D3D12, and on Mesa 26.3.3: distance, place, triangle, instance, side, masks, and corners that a shader wrote. WARP did but for the least distance. A loop of 8 queries beside loads without a check, from mips that exist and mips that don't, was right on all four.

## Shadow maps in OpenGL

Core GLSL has no `textureLod` for lists and cubes of depths. For `textureSampleCompareLevel` naga writes `textureGrad` with gradients of 0, which is slow on NVIDIA, or demands `GL_EXT_texture_shadow_lod` if there is a list of cubes. The tool puts these calls behind macros (`tools/shaders/shadow.mjs`): with `#ifdef GL_EXT_texture_shadow_lod` the driver's compiler takes `textureLod` where it can, and naga's call elsewhere. Nothing is chosen at run time.

| 32 looks at a list of 4 maps, us | naga's call | with the extension |
|---|---|---|
| `paint_shadow`, fragment | 207 | 55 |
| `fill_shadow`, compute | 228 | 55 |

- The pictures are the same, and so are 4096 looks at each kind (one map, list, cube, list of cubes, with and without an offset) either way on an RTX 4090 and on Mesa 23.2. Both have the extension. AMD's and Intel's drivers weren't tried.
- **A list of cubes without the extension** is looked at with `texture`, which in a fragment shader chooses the mip itself. That only matters if it has several.
- A driver without the extension warns about it in the shader's log. That is no error.

## Arrays of an invocation's own in OpenGL

NVIDIA's OpenGL driver is slow with a `var<private>` array that is read or written at a changing place, such as the stack of a walk through a tree. In a compute shader `tools/shaders/own.mjs` puts such an array into `shared` memory, with a part for each invocation of the group. WGSL lets it begin with zeros or with what it is told, so the first thing that `main` does is to fill it. SPIR-V, DXIL and DXBC stay as they are.

| RTX 4090, OpenGL, us | as naga writes it | in shared memory |
|---|---|---|
| `fill_stack` in `examples/shaders`: 32 numbers, 300 steps | 4770 | 2570 |
| 4 numbers, 64 steps | 114 | 82 |
| 16 vectors, 64 steps | 9900 | 285 |
| 64 numbers, hardly used | 239 | 38 |

Filling costs nothing one could measure: `fill_stack` takes 2660 us without it. On Mesa 26.3.3's llvmpipe, which works on the processor, `fill_stack` takes 66 % of the time, and the shaders of the next two rows as long as before. The last one goes from 2 to 16 ms: there the filling is most of the work.

An array stays as it is, and the tool says so, if it is used as a whole (handed to a function or copied), if it lies in a struct, if it begins with several values, or if the shader's shared memory would come to more than 32768 bytes, which is what OpenGL promises. Those come first that stand first. `array<u32, 32>` in groups of 8 by 8 takes 8192. A place outside of the array was never right, but it can meet the array of another invocation here.

An array inside of a function, `var stack: array<u32, 32>`, is left alone, and it is as slow. Fragment shaders have no shared memory.

## Every step rounded

A driver may work out `a * b + c` in one step that rounds once, which is called contraction. It is faster and closer to the truth, but the last bit is another. `"noContraction": true` for a shader of a list forbids it, and `["spv", "dxil"]` only in these formats, for where the others cost too much:

| Format | How |
|---|---|
| SPIR-V | `NoContraction` on every step with floats, before `spirv-opt`, which then puts no steps together either, and again behind it |
| DXIL, DXBC | `-Gis`, "IEEE strictness" |
| GLSL | `precise` on every variable that a step ends in. Indices, conditions, results, arguments and what goes into a buffer get a variable of their own for it: Mesa 26 forgets the word at a buffer's member (`tools/shaders/exact.mjs`) |

**A shader needs it** where the last bit decides over what one sees, above all for chance like `fract(sin(x * 12.9898 + 4.1414) * 43758.5453)`, and there if its picture has to be the same as a browser's or another card's. On an RTX 4090 a quarter of 1024 such numbers are more than 0.01 off without it. Chance from whole numbers, `hash * 747796405u`, needs nothing and is the same everywhere: better for anything new.

**What it promises:** `+`, `-`, `*` and steps made of them are rounded one by one, as written. `compute.rounding` in `examples/conformance` holds every backend to that, to the last bit.

**What it doesn't:**

- `sin`, `cos`, `exp`, `pow` and the like aren't the same on every card, whatever is said about them. On one RTX 4090 all four backends give the same 1024 numbers. WARP shares the products and sums with them, but 63 of the sines and 99 of the hashes.
- Division and `sqrt` may be off by a little, and what `mix`, `dot`, `length` and products of matrices are made of is the driver's choice. `fma` may be one step or two.
- Subgroup operations are refused in GLSL with the option, with the line named, as is all else that `exact.mjs` doesn't know.

**What browsers do,** by Dawn's source at `d988a1d`: on D3D12 and D3D11, so on Windows, every shader is compiled with `D3DCOMPILE_IEEE_STRICTNESS` (`/Gis`) unless a toggle or the page says otherwise. On Vulkan it writes no `NoContraction`, and Metal gets "relaxed" math, so there the driver may contract. To look like Chrome on Windows a shader needs the option, on Vulkan and OpenGL as well.

**What it costs** in `examples/shaders`, in percent of the time without, on an RTX 4090:

| | Vulkan | D3D12 | D3D11 | OpenGL |
|---|---|---|---|---|
| `paint`, fragment | 107 | 105 | 115 | 108 |
| `fill`, compute | 106 | 106 | 115 | 106 |
| `paint_lamp`, fragment | 106 | 108 | 113 | 107 |
| `fill_lamp`, compute | 104 | 105 | 114 | 110 |
| `paint_sum`, fragment | 157 | 111 | 127 | 192 |
| `fill_sum`, compute | 148 | 115 | 147 | 143 |
| `paint_shadow`, `fill_shadow` | 100 | 100 | 100 | 102 |

So: only for the shaders that need it, and measured. Another program on the card can make a run look 3 times slower, so measure twice. `shader_speed` ends with 1 here if over 200 pixels at the edges of things differ, as they may.

## Measure it

**Before a shader that matters is shipped, measure it both ways.** The program takes any two builds of `speed.wgsl` and one of the four backends, and is the pattern for others:

```powershell
node tools/shaders/build.mjs --out build/speed/after examples/shaders/speed.wgsl
```

```powershell
node tools/shaders/build.mjs --keep-loop-counters --out build/speed/before examples/shaders/speed.wgsl
```

```powershell
blood build shader_speed.main -o build/shader_speed.exe
```

```powershell
build/shader_speed.exe vulkan build/speed/before build/speed/after
```

`--keep-loop-counters` changes nothing in GLSL: for OpenGL, compare with what `naga` itself writes. After a change to the passes or to `loops.mjs`, run it and the tests.

## Traps

- **`fxc` is slow with large shaders:** minutes for one that `dxc` does in seconds. It inlines every call, so a long function called from many places costs each time. `--formats spv,dxil,glsl` leaves it out while you work.
- **`fxc` can't write `v[i] = x`** to a vector or a matrix with an `i` it doesn't know (X3500). The tool writes it as a choice for each part, in a struct, too. What is left is a list inside a struct, `s.list[i] = x`: copy the list into a `var` first.
- **GLSL can only compare with a depth texture.** To load, measure or sample one without comparing, the tool gives it a second name as a plain texture, on a unit of its own. That works for globals, not for a depth texture that is a function's parameter.
- **`@align` and `@size`** can't be said in GLSL. The tool compares every offset and refuses where they matter. Pad with members.
- **Matrices with two rows** (`mat2x2f`, `mat3x2f`, `mat4x2f`) lie differently in GLSL's uniform buffers, and are refused there. Write `vec4f`s. In storage buffers they are fine.
- **A texture with two samplers** in one entry point doesn't exist in OpenGL, and naga refuses it.
- **`vertex_index` and `instance_index`** must be parameters, not members of a struct. `num_workgroups` doesn't exist in D3D: pass it in a uniform.
- **`unpack4xU8` and `unpack4xI8`** need `shaderInt8` in Vulkan. Shifts and masks don't.
- **A fragment shader that writes** a buffer or a texture is refused for D3D11, where such slots are counted together with the targets.
- **A loop that never ends** may do anything at all: see "Loops".

- **Entry points that differ only by an underscore or a number at the end** can't be told apart once naga has renamed them, and are refused where that matters.

## Checks

None of them uses the graphics card. The tests need `spirv-opt`, `spirv-val` and `glslangValidator`, all in the Vulkan SDK. The pairs are vertex and fragment shaders that belong together.

```powershell
node --test tools/shaders/build.test.mjs
```

```powershell
node tools/shaders/agree.mjs build/shaders
```

```powershell
python tools/shaders/check-d3d.py build/shaders mesh.vertex_main+mesh.fragment_main
```

```powershell
python tools/shaders/check-vk.py build/shaders "C:\path\to\vk_swiftshader.dll" mesh.vertex_main+mesh.fragment_main
```

```powershell
wsl python3 tools/shaders/check-gl.py build/shaders mesh.vertex_main+mesh.fragment_main
```

- The tests end with all their GLSL going through `check-gl.py`; without WSL or Mesa that one is skipped, and says so. `agree.mjs` compares the registers and units in the HLSL and GLSL with the JSON, and needs a build with `--keep`. The tests do that for all they build.
- `check-d3d.py` makes root signatures, input layouts and pipelines from the JSON on WARP. `check-vk.py` does the same on SwiftShader, which lies in Chrome's and Edge's folder; it is no validator, and has no ray queries, so those are skipped. That is `spirv-val`, through which the tests send all their SPIR-V. `check-gl.py` compiles and links with Mesa's software driver.
- That a pipeline can be made doesn't say that its picture is right. `examples/conformance` is for that.
