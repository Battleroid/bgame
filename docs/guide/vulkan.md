# Vulkan

`pkg/vulkan/` is `GpuDriver` over Vulkan 1.2 or newer, the same code on Windows and Linux. What differs between them comes from `bgame.VkPlatform`.

```blood
provide { bgame_vulkan.Vk } { provide { bgame_vulkan.Compiler, bgame_vulkan.Driver(.Some(w), bgame_vulkan.Options {}), bgame.Gpu.Hosted } { game(w)? } }
```

`.None` draws offscreen. `Options { renderer: .Software }` takes a driver that needs no card, `debug: true` switches the validation layer on. `cards()` lists what is there and the first thing that each lacks.

**A card needs** Vulkan 1.2 with timeline semaphores and dynamic rendering and `robustImageAccess`. Every card of 1.3 has these two, by its specification; before that they are `VK_KHR_dynamic_rendering` and `VK_EXT_image_robustness`. A card without them is refused with `NoDevice`, and `cards()` says why: shaders leave it to the card to see that a load lies outside a texture (`shaders.md`). The rest is in `lacks` in `device.blood`.

## Where to change what

| File | What |
|---|---|
| `vk.c`, `vk_api.h`, `native.blood` | one C function a call, the part of Khronos's header it uses, and how Blood sees both. A new call needs all three; copy its declaration from `vulkan_core.h` 1.3.204 |
| `numbers.blood`, `names.blood` | Vulkan's numbers, and which of them a word of the contract is |
| `device.blood` | instance, choice of card, device, validation |
| `memory.blood`, `holes.blood` | blocks of memory, and what is free in them |
| `resources.blood`, `pipelines.blood` | everything with a `create_*` |
| `rays.blood` | meshes and scenes for rays, their builds, the memory to build in |
| `upload.blood` | copies that wait for the next `submit` |
| `tracking.blood` | which barrier a use needs. Pure |
| `submit.blood` | recording a list |
| `surface.blood` | the window's pictures |
| `state.blood`, `driver.blood` | everything together, and the layers |

## Decisions

- **Barriers:** every use of a buffer or a mip is one bit of a set (`USE_*`). All that a command needs goes into one barrier for all memory; only a change of layout names its image.
- **Memory that was used before:** a new buffer or image begins with a barrier behind what the card last did in its block. Seeing on the timeline that a submission is done proves that it ended, which is enough after a read, but it makes nobody see its writes, and those are left to a barrier (Memory Aliasing and Semaphore Signaling in the specification).
- **`submit` that fails is `DeviceLost`.** The backend then waits for the card, so that everything can be freed at once.
- **Pipelines are ready when they are made.** `*_pipeline_ready` is always `true`: a Blood task can't outlive the call that began it. Many at once are made by the game's threads ([gpu.md](gpu.md)): `Driver` leaves plans at `Desk`, which `Compiler` gives, and threads take them there. All use one `VkPipelineCache`, which Vulkan lets them.
- **A swapchain that is out of date** is made again by the backend when the window kept its size. When it didn't, `acquire` gives `None` until `configure_surface`. A lost surface is asked for again from `VkPlatform`.
- **The next picture is fetched by `present` and `configure_surface`,** which wait up to 100 ms for it. `acquire` asks once more without waiting, and gives `None` when there is none, as the contract wants it (`gpu.md`). It also asks for the window's size each time, 3 us on Windows with NVIDIA's driver, since the picture may be older than a change of that.
- **A picture that is given back** stays for the next `acquire`, since Vulkan can't take one back.
- **Uploads use memory that needs no flush** (`HOST_COHERENT`), which every card has.
- **Blocks grow:** the first of a kind has 4 MB, 1 MB where the program reads, and each one after it is as large as all of its kind before, up to 32 MB. What needs more than half of that has memory of its own.
- **What the card needs when it falls behind is there from the start:** five chunks of 1 MB from the first upload on, four command pools from the first submission on, and five semaphores to fetch pictures with, for the submissions that the card may be behind (`MAX_FRAMES`) and the one that is being written. So the first time it falls behind makes nothing new, as long as a picture is one submission and uploads up to 1 MB. More than that is made when it is first needed.
- **Uploads wait in chunks,** each with memory of its own. The first of a submission has 1 MB, and each one after it is as large as all before it, up to 16 MB, so 160 MB for a level are about 14 pieces. Of those up to 8 MB at least five stay, and at least 8 MB. A free chunk that 120 submissions did without goes back to the driver, one with each submission. The next level takes its chunks anew, which costs 6 ms for 160 MB on an RTX 4090.

## Rays

A card says `limits().rays` with `VK_KHR_acceleration_structure`, `VK_KHR_ray_query`, `VK_KHR_deferred_host_operations` and the features `accelerationStructure`, `rayQuery` and `bufferDeviceAddress`. All of them are turned on or none, and without them nothing below is reached. What builds have to wait for is in [gpu.md](gpu.md).

- **Memory with addresses:** a buffer that is asked for its address needs memory with a flag, and the flag counts for a whole block. Where the card has rays, all blocks for buffers of the card alone have it, so `BUF_RAYS` splits nothing into more blocks. Those for pictures, uploads and reading back don't.
- **Builds in a row** wait in `Rays.builds` until another command comes, then all go behind one barrier, beside each other. When one has to wait for one before it, or the memory to build in is used up, those before it are recorded first. `built_in` and `read_in` say in which such run a mesh or a scene was last used.
- **Memory to build in** is one buffer for everything. It grows at `create_ray_mesh` and `create_ray_scene`, never in a frame, until all that is there could be built at once, but for that only up to 16 MB. It never shrinks. The one before is freed at a `submit` or at the next growth, once the card is done with all that was submitted. When there is no memory to grow, that fails only if what is there is too little for the largest.
- **Instances** go with the next `submit` like every other upload, into a buffer of the scene's own. A second `write_ray_scene` before that takes the place of the first.
- **What a build reads is `SHADER_READ`** at the stage `ACCELERATION_STRUCTURE_BUILD`: corners, indices and instances. Meshes and scenes themselves are `ACCELERATION_STRUCTURE_READ` and `WRITE`.
- **NVIDIA's driver takes about 31 MB of the system's memory and some 40 MB of the card's** as soon as a device has the extensions, whether a game uses rays or not. A game's level, ten seconds in, two runs each, RTX 4090, driver 610.88: 81 to 83 MB shared and 550 to 622 on the card with the extensions, 50 to 52 and 516 to 556 without. Leaving out the features or the flag for addresses changed nothing, so it isn't bgame's memory.
- **A pool of sets has scenes only where the card has rays.** Another driver doesn't know that kind of descriptor.

## Test it

```powershell
blood build bgame_vulkan_tests.main -o build/vulkan.exe
```

```powershell
blood build bgame_vulkan_tests.screen.main -o build/screen.exe
```

- `examples/conformance` proves what is drawn. `examples/vulkan` tries what that can't see: a swapchain, resizing, minimizing, work in flight, frames without an allocation. `vulkan` draws to a headless surface. NVIDIA's driver and Mesa on Windows have none: there it draws offscreen alone and says so. `screen` needs Windows: it opens a window on top of all others and reads its pixels from the screen.
- **`vulkan software memory`** lets every call that can run out of memory do so once, and then counts what was made and not destroyed. `lost`, `surface` and `date` do the same for a lost card, a lost surface and a swapchain that is out of date. That the device is asked for `robustImageAccess`, and that a card without is refused, every run looks at: on NVIDIA's driver, Mesa and SwiftShader the pictures are the same without it, so `conformance` can't tell. That memory for a level goes back, and that a thousand pictures after it ask for none, every run looks at as well. So is a card that stands still for four pictures: nothing is made for that, right at the start and after a large upload. Where the card has rays, so are 400 frames that build and look, up to three of them on their way at once, and a device that is told there are none. `hidden` lets the screen give no picture back, and adds up who waits for one. Run it after a change to how anything is made or freed. `screen` takes the same words, for a driver without a headless surface.
- **`software` without a software driver installed:** Chrome and Edge bring SwiftShader. Set `VK_DRIVER_FILES` to the `vk_swiftshader_icd.json` beside their program.
- **`debug`** needs the validation layer (`vulkan-validationlayers` on Ubuntu) and fails `Unsupported` without it. When that found an error, the program traps as the driver closes; a warning or a note is only printed. `vulkan`, `screen` and `conformance vulkan` take the word `debug`.
- **Barriers** are looked at only with `VK_LAYER_VALIDATE_SYNC=1` in the environment, and what shaders do to storage only with `VK_LAYER_SYNCVAL_SHADER_ACCESSES_HEURISTIC=1` as well: without that a missing barrier before a dispatch goes unnoticed. Layers before 1.3.296, Ubuntu 24.04's among them, don't follow a timeline semaphore in this check and call a hazard what the program waited for. They take `VK_LAYER_ENABLES=VK_VALIDATION_FEATURE_ENABLE_SYNCHRONIZATION_VALIDATION_EXT`.
- **The layer doesn't see two of the barriers for rays,** for a scene knows its meshes only by address: a mesh that is refitted after a scene that was built from it, and one that is refitted after a dispatch that looked through it. Left out on purpose, neither made a message, nor a wrong picture on Mesa. The others did: `rays.*` in `conformance` with `debug`, or `vulkan`. So look at `read_in` and `use_scene` twice when you change them.
- **llvmpipe passes all of conformance. SwiftShader fails two cases of the conformance program,** and not because of this backend: `depth.bias` (it takes the step of a float at each pixel's depth, not at the triangle's largest) and `load.views` (`textureLoad` from a view that begins at mip 1 reads one mip further).

## How long the start takes

`examples/vulkan/src/start.blood` tells it for each backend. Milliseconds, RTX 4090, driver 610.88, Windows 11, the middle of 9 runs that weren't the first:

| | opening the card | `configure_surface` with `.Vsync` | both |
|---|---|---|---|
| Vulkan | 165 | 160 | 325 |
| D3D12 | 189 | 3 | 192 |

All but about a millisecond is inside four calls of the driver, timed one by one in a changed copy of the backend: `vkCreateInstance` 125 to 155, the formats of the surface 3, `vkCreateDevice` 35 to 40, `vkCreateSwapchainKHR` 160 to 200. The first `acquire` finds its picture there already. Leaving out what can be left out, the question for the loader's version, changed nothing that could be measured, for `vkCreateInstance` then does that work itself.

- **The swapchain is slow because NVIDIA's driver shows `FIFO` pictures through D3D12:** within that call it loads `d3d12.dll` and its own D3D driver and opens a device there, what D3D12 pays when the card is opened. `IMMEDIATE` and `MAILBOX` don't go that way and take 10 ms. The number of images, their usage, the size, a hidden window and exclusive full screen left alone make no difference.
- **Each later one with `.Vsync` takes 25 ms,** so call `configure_surface` once when the size has settled, not at every event.
- **Not done:** a D3D12 device that another thread opens beside `vkCreateInstance` brings the swapchain down to 37 ms and the whole start from 339 to 234 (a C program without bgame, the middle of 5). That leans on the insides of one driver, and every game would hold a second device.
- **What a game can do:** begin to read files and unpack them on other threads before it opens the card. Calls of `Gpu` stay on one thread (`gpu.md`).

```powershell
blood build bgame_vulkan_tests.start.main -o build/start.exe
```

```powershell
build/start.exe vulkan
```

## `discard` in a shader that writes depth

Such a pass can take several times as long as the same one without `discard`. That is the card and its driver, not this backend: D3D11 and D3D12 have it too, and the numbers differ either way. `examples/vulkan/src/discard.blood` shows it, us of the card, RTX 4090, driver 610.88, 1440 by 1080, four color targets, the nearest layer first, the middle of 40 rounds:

| | Vulkan: without, with | D3D12: without, with | depth first: Vulkan, D3D12 |
|---|---|---|---|
| 4 layers of 256 tiles, one draw | 67, 119 | 68, 89 | 74, 73 |
| the same in 64 draws | 65, 87 | 68, 89 | 74, 74 |
| 40 layers of 256 tiles, one draw | 75, 93 | 77, 97 | 98, 100 |
| 4096 stacks of 8 tiles, one draw | 80, 544 | 83, 558 | 124, 126 |
| 4 layers of 10,000 tiles, 1000 draws | 91, 92 | 90, 97 | 118, 114 |
| the same, every other draw without `discard` | 123, 327 | 137, 349 | 117, 114 |

- **Why:** depth is still tested before the shader, but with a `discard` it can only be written after it. Whatever comes close behind is tested against the old depth, passes, and is shaded for nothing. Counted on Vulkan with `FRAGMENT_SHADER_INVOCATIONS`, in a changed copy of the backend: 1.85, 1.34, 1.34, 8.00, 1.10 and 1.00 shaded pixels for each pixel of the picture, row by row, and 1.00 in all without `discard`.
- **Taking turns costs by itself:** in the last row nothing is shaded in vain, and still it takes three times as long. It looks as if the card waits at each change between the two ways to write depth; that is a guess from the times.
- **How much is shaded in vain is up to the driver,** which takes a draw apart in its own way on each API. In the first row Vulkan does worse than D3D12 until the draw comes in 64 pieces.
- **What changes nothing on Vulkan,** in these times or those of similar scenes: the usage of the depth and color images (sampled, transfer, storage, input attachment), `GENERAL` for attachments, loading or clearing, storing or not, a render pass in place of dynamic rendering, a stencil part, `D16`, reversed depth, depth clamp, a viewport of positive height, `robustBufferAccess`, SPIR-V from naga with and without `spirv-opt` or from DXC, `OpKill` or demote.
- **What a game can do:** draw what has no `discard` first and all that has one after it, not by turns. Where cut things stand close behind each other, draw their depth first in a pass of its own, with a fragment shader that only cuts, and then their colors with `Equal`, without writing depth and without `discard`: the last column. WGSL's `@invariant` on the position makes sure that both pipelines get the same depth, and the program compares the pictures. It costs up to a third more where little is drawn in vain.

```powershell
node tools/shaders/build.mjs --out build/speed/discard examples/vulkan/shaders/discard.wgsl
```

```powershell
blood build bgame_vulkan_tests.discard.main -o build/discard.exe
```

```powershell
build/discard.exe vulkan build/speed/discard
```
