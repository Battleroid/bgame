# Vulkan

`pkg/vulkan/` is `GpuDriver` over Vulkan 1.2 or newer, the same code on Windows and Linux. What differs between them comes from `bgame.VkPlatform`.

```blood
provide { bgame_vulkan.Vk } { provide { bgame_vulkan.Driver(.Some(w), bgame_vulkan.Options {}), bgame.Gpu.Hosted } { game(w)? } }
```

`.None` draws offscreen. `Options { renderer: .Software }` takes a driver that needs no card, `debug: true` switches the validation layer on. `cards()` lists what is there and the first thing that each lacks.

**A card needs** Vulkan 1.2 with timeline semaphores and dynamic rendering (part of 1.3, before that `VK_KHR_dynamic_rendering`). The rest is in `lacks` in `device.blood`.

## Where to change what

| File | What |
|---|---|
| `vk.c`, `vk_api.h`, `native.blood` | one C function a call, the part of Khronos's header it uses, and how Blood sees both. A new call needs all three; copy its declaration from `vulkan_core.h` 1.3.204 |
| `numbers.blood`, `names.blood` | Vulkan's numbers, and which of them a word of the contract is |
| `device.blood` | instance, choice of card, device, validation |
| `memory.blood`, `holes.blood` | blocks of 64 MB, and what is free in them |
| `resources.blood`, `pipelines.blood` | everything with a `create_*` |
| `upload.blood` | copies that wait for the next `submit` |
| `tracking.blood` | which barrier a use needs. Pure |
| `submit.blood` | recording a list |
| `surface.blood` | the window's pictures |
| `state.blood`, `driver.blood` | everything together, and the layers |

## Decisions

- **Barriers:** every use of a buffer or a mip is one bit of a set (`USE_*`). All that a command needs goes into one barrier for all memory; only a change of layout names its image.
- **Memory that was used before:** a new buffer or image begins with a barrier behind what the card last did in its block. Seeing on the timeline that a submission is done proves that it ended, which is enough after a read, but it makes nobody see its writes, and those are left to a barrier (Memory Aliasing and Semaphore Signaling in the specification).
- **`submit` that fails is `DeviceLost`.** The backend then waits for the card, so that everything can be freed at once.
- **Pipelines are ready when they are made.** `*_pipeline_ready` is always `true`: a Blood task can't outlive the call that began it.
- **A swapchain that is out of date** is made again by the backend when the window kept its size. When it didn't, `acquire` gives `None` until `configure_surface`. A lost surface is asked for again from `VkPlatform`.
- **A picture that is given back** stays for the next `acquire`, since Vulkan can't take one back.
- **Dynamic uniform buffers:** Vulkan promises 8 in a pipeline, the contract allows 16. An RTX 4090 has 15. More than the card has fails `Unsupported`.
- **Uploads use memory that needs no flush** (`HOST_COHERENT`), which every card has.

## Test it

```powershell
blood build bgame_vulkan_tests.main -o build/vulkan.exe
```

```powershell
blood build bgame_vulkan_tests.screen.main -o build/screen.exe
```

- `examples/conformance` proves what is drawn. `examples/vulkan` tries what that can't see: a swapchain, resizing, minimizing, work in flight, frames without an allocation. `vulkan` draws to a headless surface. NVIDIA's driver and Mesa on Windows have none: there it draws offscreen alone and says so. `screen` needs Windows: it opens a window on top of all others and reads its pixels from the screen.
- **`vulkan software memory`** lets every call that can run out of memory do so once, and then counts what was made and not destroyed. `lost`, `surface` and `date` do the same for a lost card, a lost surface and a swapchain that is out of date. Run it after a change to how anything is made or freed. `screen` takes the same words, for a driver without a headless surface.
- **`software` without a software driver installed:** Chrome and Edge bring SwiftShader. Set `VK_DRIVER_FILES` to the `vk_swiftshader_icd.json` beside their program.
- **`debug`** needs the validation layer (`vulkan-validationlayers` on Ubuntu) and fails `Unsupported` without it. When that found an error, the program traps as the driver closes; a warning or a note is only printed. `vulkan`, `screen` and `conformance vulkan` take the word `debug`.
- **Barriers** are looked at only with `VK_LAYER_VALIDATE_SYNC=1` in the environment, and what shaders do to storage only with `VK_LAYER_SYNCVAL_SHADER_ACCESSES_HEURISTIC=1` as well: without that a missing barrier before a dispatch goes unnoticed. Layers before 1.3.296, Ubuntu 24.04's among them, don't follow a timeline semaphore in this check and call a hazard what the program waited for. They take `VK_LAYER_ENABLES=VK_VALIDATION_FEATURE_ENABLE_SYNCHRONIZATION_VALIDATION_EXT`.
- **llvmpipe passes all of conformance. SwiftShader fails two cases of the conformance program,** and not because of this backend: `depth.bias` (it takes the step of a float at each pixel's depth, not at the triangle's largest) and `load.views` (`textureLoad` from a view that begins at mip 1 reads one mip further).
