# Shaders

WGSL is the only source. `tools/shaders/build.mjs` turns it into what each backend loads, before the program is built. Nothing is translated at run time.

| Backend | Gets | By way of |
|---|---|---|
| Vulkan | `.spv`, SPIR-V 1.3 (Vulkan 1.1) | `naga`, `spirv-opt` |
| D3D12 | `.dxil`, shader model 6.0 | `naga` to HLSL, `dxc` |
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
- `entries`: only these entry points; all without it. `constants`: values of `override`s, each set a file of its own. Numbers, `true` or `false`.
- Results are `<name>.<id>.<format>`, where `id` is the entry point and its constants (`main.VERTICAL1`), and one `<name>.json`.
- `--help` has the rest: `--formats`, `--only`, `--jobs`, `--keep` (the HLSL), `--report` (times), `--no-cache`.
- `naga` must be **31.0.1**, exactly: the tool changes naga's HLSL and GLSL afterwards and knows how this version writes them. For another version, change `NAGA` in `build.mjs` and run every check below.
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
| first vertex and instance | - | root constants `b0, space15` | `b13` | - |

- D3D11 and OpenGL have no groups. There the numbers are counted over all entry points of a shader that are built, in order of group and binding. **They change when a shader's bindings change: read them from the JSON, never write them down.** One slot is the same for all entry points of a shader. Two globals at the same group and binding, for different entry points, share one.
- So the vertex and the fragment shader of a pipeline must come from the same shader in the list.
- **OpenGL texture units** stand for a texture with a sampler. `glUnits` lists them: `{ unit, texture: [g, b], sampler: [g, b] or null }`. Put the texture and its sampler object on that unit, or for `null` sampler object 0 and the texture's own compare mode off. One texture can be on two units.
- **First vertex and instance:** D3D's own counts begin at 0 whatever the draw says. Where an entry point has `firstVertex` or `firstInstance`, set `{ u32 first_vertex, u32 first_instance }` before the draw.

The JSON, `version` 1, begins with `name`, `naga` and, if there is SPIR-V, `spirvOpt`: the version of each, `null` with `--no-spirv-opt`. Then:

| Field | What |
|---|---|
| `entries[]` | `name`, `id`, `stage`, `constants`, `workgroup`, `files` by format, `bindings` (places in the list below), `glUnits` (units it uses), `capabilities` (what a Vulkan device must be asked for; what all have isn't listed) |
| vertex entries | `inputs[]`: `location`, `name`, `type`; `firstVertex`, `firstInstance` |
| fragment entries | `outputs[]`: `location`, `type`; `blendSource` 0 and 1 where two of them are for one target (`@blend_src`) |
| `bindings[]` | `group`, `binding`, `name`, `kind` (`uniform`, `storage`, `texture`, `sampler`, `storageTexture`), `stages` |
| buffers | `size`: the least it must be bound with, `@size` and `@align` counted, a list without an end as one; `stride` of that list; `access` |
| textures | `dimension`, `sample` (`float`, `depth`, `sint`, `uint`), `filtered`: used with a sampler; storage: `format`, `access` |
| samplers | `comparison` |
| each binding | `vulkan`, `d3d12`, `d3d11`, `gl`: where it goes |

## Load them

`ShaderMap` in `pkg/bgame/src/assets/shader.blood` reads the JSON and says which files the backend needs. The game reads those, and gets a `ShaderModule`, which makes the shader:

```blood
let map = ShaderMap.from_json("mesh.json", json, Gpu.limits().api, ShaderLimits {})?
let codes = [std.sys.Fs.read("shaders/$file")? for file in map.files()]
let module = map.with_code(move codes)?
let shader = module.create()?          // again after `DeviceLost`, without reading anything
```

- A pipeline asks for an entry point by its `id`, constants included: `main.VERTICAL1`.
- **A `ShaderFileError` names the file, the entry point and the binding.** What the contract has no place for is `Unsupported` there, on every backend alike: `blendSource`, `sint`, `multisampled`, `1d`, `3d` and `cube` textures, storage textures that are read, buffers and textures written by a shader that draws, `i32` and `f16` inputs and outputs, every capability but `Int8`. So `sample_index`, `@interpolate(…, sample)` and `dot4U8Packed` build, but don't load.
- **`Invalid` is a map that contradicts itself,** such as two bindings on one register. The tool never writes one.
- **A new field in the JSON** that a backend has to know about needs a new `version`: the loader skips fields it doesn't know.

## What a backend must do

- **Coordinates stay WebGPU's.** Vulkan: a viewport of negative height. OpenGL: `glClipControl(GL_UPPER_LEFT, GL_ZERO_TO_ONE)`, and turn the picture over in the last blit.
- **Entry points:** `main` in GLSL, the WGSL name in SPIR-V. D3D doesn't ask.
- **D3D vertex inputs** have the semantic `LOC`, with the location as its index.
- **Ends of buffers:** SPIR-V and GLSL don't check them. Turn on `robustBufferAccess`, and make a robust context. Loads outside a texture give 0 everywhere.

## Faster SPIR-V

`spirv-opt` runs over fragment and compute shaders with the passes in `optimize.mjs`. Another program's passes got up to 2.8 times faster with them and `combine-access-chains`. bgame's own shaders show no such gain:

| `examples/shaders`, us | naga alone | as built | with `combine-access-chains` | `spirv-opt -O` |
|---|---|---|---|---|
| `paint`, fragment | 290 | 295 | 418 | 421 |
| `fill`, compute | 267 | 271 | 385 | 395 |
| `paint_lamp`, fragment | 739 | 724 | 724 | 546 |
| `fill_lamp`, compute | 715 | 696 | 696 | 528 |

RTX 4090, driver 610.88, SPIRV-Tools 2026.5, 1920 by 1080, the middle of 100 rounds in which the two took turns. The same code against itself is within 0.2 %. Other cards weren't measured.

- **`combine-access-chains` is left out.** It looks up a buffer's list anew at each use, where naga does it once at the top of the function. That alone made `paint` 1.4 times slower.
- **`inline-entry-points-exhaustive` is left out, and so is plain `-O`.** It helped `paint_lamp` by a quarter, and made shaders elsewhere up to 3 times slower.
- **`merge-return` is for fragment shaders alone.** It made no difference here in either stage.
- **Vertex shaders stay as naga writes them.** No gain was seen, and two that compute the same place, one of them for the depth alone, keep doing it in the same way.
- **Before a shader that matters is shipped, measure it both ways.** The program takes any two builds of `speed.wgsl`, and is the pattern for others:

```powershell
node tools/shaders/build.mjs --formats spv --out build/speed/after examples/shaders/speed.wgsl
```

```powershell
node tools/shaders/build.mjs --formats spv --no-spirv-opt --out build/speed/before examples/shaders/speed.wgsl
```

```powershell
blood build shader_speed.main -o build/shader_speed.exe
```

```powershell
build/shader_speed.exe build/speed/before build/speed/after
```

After a change to the passes, run it and the tests. They hold that the map stays the same.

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
- naga ends every loop after 2^64 turns in SPIR-V and HLSL, which costs a little. Its command line can't turn that off.

- **Entry points that differ only by an underscore or a number at the end** can't be told apart once naga has renamed them, and are refused where that matters.

## Checks

None of them uses the graphics card. The tests need `spirv-opt` and `spirv-val`, both in the Vulkan SDK. The pairs are vertex and fragment shaders that belong together.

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
- `check-d3d.py` makes root signatures, input layouts and pipelines from the JSON on WARP. `check-vk.py` does the same on SwiftShader, which lies in Chrome's and Edge's folder; it is no validator. That is `spirv-val`, through which the tests send all their SPIR-V. `check-gl.py` compiles and links with Mesa's software driver.
- That a pipeline can be made doesn't say that its picture is right. `examples/conformance` is for that.
