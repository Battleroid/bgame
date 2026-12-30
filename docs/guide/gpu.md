# The graphics contract

`Gpu` is what a game calls, `GpuDriver` is what a backend implements, and `Gpu.Hosted` stands between them. The shape is WebGPU's. The calls and their rules are described at the code; this is what is behind them.

| To do this | Read |
|---|---|
| use it | `gpu.blood`, `pipelines.blood`, `desc.blood`, `encoder.blood`, `frames.blood`, `bag.blood`, `pass_times.blood`, `rays.blood` |
| write a backend | the second half of `gpu.blood`, `commands.blood`, `shader.blood`, and the tables here |
| change a rule | `encoder.blood` for what a call shows by itself, `rules.blood` and `ray_rules.blood` for the rest, `error.blood` for its name |

```blood
let w = Window.open(WindowDesc { title: "Works" })?
defer Window.close(move w)
provide { bgame_vulkan.Compiler, bgame_vulkan.Driver(.Some(w), bgame_vulkan.Options {}), Gpu.Hosted } {    // the card
    defer Window.hide(w)    // its driver may take seconds to end
    game(w)?
}
provide { Gpu.Sim } { game_test()? }                          // memory
```

## Who makes the handles

**The problem:** `Buffer` is `linear` and its fields are `priv`, so only the package that declares it can make one. That keeps a game from inventing one, and a backend in another package as well. A public `Buffer.from_raw` would let both.

**So a backend never makes one.** `Gpu.Hosted` is in the same package as the types:

1. The game calls `Gpu.create_buffer(desc)`.
2. `Gpu.Hosted` checks `desc`, makes a `BufferId` and calls `GpuDriver.create_buffer(id, desc)`.
3. The backend makes its `VkBuffer` and keeps it in a table under `id.index()`.
4. `Gpu.Hosted` wraps the id in a `Buffer` and gives that to the game. If the driver failed, the id is taken back and no handle ever existed.

| Who | Can | Can't |
|---|---|---|
| game | own `Buffer`, copy its `BufferId` and `BufferSlice` | make either, or free one twice, or forget to: none of that compiles |
| game | call `Gpu` | call `GpuDriver`: a function only has the services in its `needs`, and asking for that one stands in its signature |
| backend | use ids as keys | make one, or see a handle |

- **An id that outlived its object** is found when it is used. It holds a number of its `Gpu` that no other in the process has, a place, and how often that place was used: `Rule.StaleHandle`, `Rule.ForeignHandle`.
- **Every backend gets the same checks,** and the simulated one too, since they are all behind `Gpu.Hosted`. A program that breaks no rule on `Gpu.Sim` breaks none anywhere.
- **Destroying waits by itself.** `Gpu.Hosted` holds back `destroy_*` until the last submission that uses the object is done. A backend can free at once.
- **A backend knows nothing of `Window.set_mode`.** Another mode of the window or its screen is only another size, and `configure_surface` follows it. `examples/modes` goes through all of them with each backend and the API's own checks: run it after a change to a swap chain (`docs/guide/windows.md`).
- `Window`, `Audio`, `Mic`, `ThreadPlaces` and their drivers work the same way. `ThreadPlaces` is `shareable`: each thread calls it for itself, to go before those of other programs. `.Sound` is for a task that feeds an `AudioFeed` or empties a `MicTap` (`docs/guide/windows-audio.md`), `.Loop` for the loop of a game (`docs/guide/windows.md`).

`node pkg/bgame/src/contract/refused/check.mjs` holds the "doesn't compile" part, for the contracts and for the rest of the core: programs that must be refused, each beside one that differs only in the mistake and must not.

## Decisions

- **Recording is plain data.** `Encoder`, `RenderPass` and `ComputePass` only fill a list, so they need no service, can't fail, and allocate nothing once lists are warm. `Gpu.submit` checks the list and hands it over whole. A backend can go through it twice: once to find barriers, once to record. D3D11 and OpenGL just play it.
- **The first broken rule is told by `submit`,** with the number of its command. Nothing of that list reaches the card.
- **Ids in passes, not handles.** Blood shares no `linear` value with another thread. Ids, slices and views can be copied, so a worker can record. The encoder goes there and back through a `std.sync.Channel`: `tests/worker_tests.blood`.
- **No `?` while an encoder is open:** it would leak the encoder, so Blood refuses it. A frame has two halves: first everything that can fail (`write_buffer`, slices, `acquire`), then `begin_encoder`, the passes and `submit`, with no `?` between. A `SurfaceFrame` is given back by hand when `submit` fails: match on it and call `discard_frame`.
- **One submission after another.** One queue, fences numbered 1, 2, 3. There is no second queue, since D3D11 and OpenGL have none.
- **A lost device stays lost.** All calls fail `DeviceLost`, everything can still be freed, and the program leaves the `provide` block and enters a new one. Nothing comes back by magic with its contents gone.
- **`write_buffer` and `write_texture` count from the next submission on,** as in WebGPU. So one buffer can be written each frame while the card still reads the last contents.

**From Blood's `gpu` package:** `RowLayout`, `DeviceBox` and `max_mip_levels` are used as they are, and its `CacheKey` and `LruIndex` suit a backend that wants to keep pipelines or views. Two parts don't fit:
- `LeaseTracker` is for fences that finish in any order, with a fixed room for leases. Submissions here finish in order, so one number for each object does it.
- `FrameRing` wants a `gpu.Fence`, which only a `LeaseTracker` makes. `Frames` is the same idea with this `Fence`.

## Three helpers for a renderer

They only call `Gpu`, so no backend knows of them, and nothing in them allocates once a game runs.

| What | For |
|---|---|
| `Frames` | what the card may still be busy with, once for each frame in flight |
| `GpuBag` | things that go all at once: make them in the bag, keep the ids and views, free the bag. A bag for what depends on the window's size, another for what stays, whose `bind_group` makes groups for the first |
| `PassTimes<S>` | milliseconds on the card for each part of a picture (`of`), a section of it (`span`) or all of it, read some pictures later without a wait |

- **`PassTimes` is one for the whole picture.** Where several layers record it, one service of the game owns it and hands out `stamp`.
- **All timed passes of a picture go into one submission,** and that is handed in before the next `begin`. Otherwise `submit` says `Rule.StillInUse`.
- **It needs `end`,** with that submission. A picture without it isn't measured, for nobody knows whether the card ever got it.
- **`begin` takes in one picture, `look` all that are done.** Read once in every picture after `begin` to miss none, or after `look` for the newest.
- **A pass that got a stamp and never ran isn't counted:** its place still holds the number from the last time, or 0. The conformance case `time.parts` asks this of every backend.

There is no frame graph that runs passes: the order of a renderer's passes is code that reads from top to bottom, and Blood can't store a closure that captures or uses a service, so a graph couldn't hold what its passes do.

## Rules that come from one API

| Rule | Because of |
|---|---|
| `BUF_UNIFORM` only goes with copies | D3D11 constant buffers |
| `BUF_MAP_READ` only goes with `BUF_COPY_DST` | D3D11 staging, D3D12 readback heaps |
| textures are copied only to a `BUF_MAP_READ` buffer, and never from a buffer | D3D11 can't copy between the two |
| such a copy begins at a multiple of 512, its rows at multiples of 256 | D3D12 footprints |
| uniform buffers are written in steps of 16 bytes, the last may be shorter | D3D11 drops other parts of a constant buffer |
| a set of timestamps waits until the card is done with it | Vulkan has to reset it first |
| 8 written bindings in a stage, buffers and textures together | D3D11.0 has 8 `u` registers |
| 8 dynamic uniform buffers in a pipeline | Vulkan promises no more, and SwiftShader has no more |
| the first pass on a window's picture clears it | flip swap chains keep nothing |
| bindings begin at multiples of 256 | D3D12 constant buffers, D3D11.1 offsets |
| one dispatch doesn't bind a buffer to read and to write, not even two parts of it | D3D11 binds views of whole resources |
| storage is written in compute shaders only | D3D11 counts such slots with the color targets |
| a storage texture is written, never read | D3D11 reads typed views in few formats |
| vertex and fragment shader come from one `ShaderDesc` | OpenGL and D3D11 slots are counted over the module |
| no index buffer with a strip | what cuts a strip differs |
| indirect draws begin at vertex and instance 0 | D3D doesn't tell a shader where they begin |
| for an indexed one the index buffer is set from its start | OpenGL takes no offset there |
| no upload to a `BUF_MAP_READ` buffer | nobody could say when to read it |
| depth textures aren't copied | each API has other rules for it |
| a mesh for rays says the format of its indices when it is created | both APIs want it to say how much memory a build takes |
| a scene for rays is built again after each build or refit of a mesh in it | D3D12 says so. Vulkan's words only ask that the meshes are valid |
| the place of an instance doesn't squash it flat | Vulkan: the matrix has to have an inverse |
| `Min` and `Max` want both factors `One` | D3D and OpenGL ignore the factors, WebGPU forbids others |

**Left out, since nothing needs it yet:** MSAA, stencil, 3D and cube textures, compressed formats, occlusion queries, render bundles, `layout: "auto"`, pipeline constants (each set is a shader of its own).

## Rays

Where `Gpu.limits().rays` says so, compute shaders can send rays through the card's own units. D3D11 and OpenGL never can: there and on older cards `create_ray_mesh`, `create_ray_scene`, a layout with `.RayScene` and a shader that has one fail `Unsupported`. A buffer with `BUF_RAYS` is fine everywhere, so one for both ways needs no second path.

```blood
// Once. A frame takes no memory on the card: all that building needs is there from here on.
let body = Gpu.create_ray_mesh(RayMeshDesc { corners, triangles, moves: true, made: .FastToBuild })?
let world = Gpu.create_ray_scene(RaySceneDesc { instances: 256 })?      // bind(0, world.bound())
let from = RayTriangles { corners: skinned.whole(), corner_count: corners, indices: .Some(indices.whole()), triangles }

// Each frame, outside of passes. The first time `build_ray_mesh`.
Gpu.write_ray_scene(world, [RayInstance { mesh: body.id(), place: stands.to_mat4(), number: 7 }])?
let e = Gpu.begin_encoder()
e.refit_ray_mesh(body.id(), from)
e.build_ray_scene(world.id())
```

- **The order is meshes, scenes, dispatches.** A scene whose mesh was built or refitted after it is `RaySceneBehind`, also when nothing moved. Build all meshes in a row, for the card does them beside each other: 64 bodies took 0.35 ms, and one alone 0.21 (RTX 4090).
- **Refit what bends, move what is stiff.** 64 bodies of 3,072 triangles took 0.1 ms to refit, and 0.03 made `.FastToBuild`, with rays as fast. What never bends needs only its instance. A refit may move corners and nothing else: `Gpu.Sim` finds other indices, and nobody finds a triangle that is there now and was not at the build.
- **What was written counts from the next build of the scene on.** Until then shaders see the old one. The same instances can be built again without writing them.
- **A mesh may be destroyed while a scene has it:** it stays until the card is done. The scene then is `StaleHandle` until it is built from instances without it.
- **The shader gets** `instance_custom_data`, which is `number`, `instance_index`, the place in the list, and `primitive_index`, the triangle. `mask` and the ray's own have to share a bit. All triangles are opaque, so a query never stops at a candidate unless the ray says `RAY_FLAG_FORCE_NO_OPAQUE`. `shaders.md` has the WGSL.
- **A game without them:** `provide { Gpu.SimWithoutRays }`.
- **Left out:** boxes, which were slower than their triangles, making a mesh smaller after its build, refitting a scene, and ray tracing pipelines.

## Many pipelines at the first start

`bgame_tasks.create_pipelines(renders, computes, between)`, in `pkg/tasks/`, makes them beside each other and calls `between` meanwhile, where the game draws and answers its window. All or none: `PipelinesError` says which was the first that couldn't be made.

```blood
provide { std.tasks.PoolTasks, bgame_vulkan.Vk } {
    provide { bgame_vulkan.Compiler, bgame_vulkan.Driver(.Some(w), bgame_vulkan.Options {}), bgame.Gpu.Hosted } { game(w)? }
}
// needs { bgame.Gpu, bgame.PipelineMaker, std.tasks.Tasks }
let (draws, works) = bag.keep_pipelines(bgame_tasks.create_pipelines(renders, computes, { done => try loading_picture(done) })?)
```

- **`PipelineMaker` comes from the backend:** `Compiler` ahead of `Driver` for Vulkan and D3D12, `bgame.PipelineMaker.Idle` for D3D11 and OpenGL. `Gpu.Sim` has it. Vulkan's and D3D12's `Driver` always need their `Compiler`, also in a program that makes its pipelines one by one.
- **`between` has to wait by itself,** by `present` or `Clock.wait_until`. It gets how many are made, and gives `false` to stop.
- **The longest first:** they decide when all are done, and numbers are taken in the order of the lists.
- **Each part of a description in a list needs a name,** an empty `groups` too: the list borrows it.
- **Without threads** the same goes one after another, with `Gpu.begin_pipelines`, `look_pipelines` and `end_pipelines`. They are in the core, and the threads are not, for the core has no capability.

A start with nothing in the driver's cache, 31 pipelines, two of them about ten times as long as the others: `node examples/start/cold.mjs`. RTX 4090, driver 610.88, the middle of 3 rounds, with a picture offscreen every 4 ms.

| | one after another, ms | at once, ms | longest without a picture, ms | pictures | first use of all, ms |
|---|---|---|---|---|---|
| vulkan | 1497 | 447 | 7 | 107 | 0 |
| d3d12 | 1216 | 392 | 4 | 95 | 2 |
| d3d11 | 8 | 9 | 9 | 0 | 236 |
| opengl | 2700 | 1506 | 328 | 30 | 1 |

The last column is a picture that uses all of them for the first time.

## Each call on each API

What to use, not how to write it. "Staging" is memory of the backend's own that both sides see, used again when its fence is done.

### Things

| `GpuDriver` | Vulkan 1.2 | D3D12 | D3D11.1 | OpenGL 4.6 |
|---|---|---|---|---|
| `create_buffer` | `vkCreateBuffer`, device memory, `vkCmdFillBuffer` 0 | `CreatePlacedResource` in shared heaps up to 512 KB, zeroed before its first use; above that and for `BUF_MAP_READ` `CreateCommittedResource`, zeroed by itself | `CreateBuffer`, `DEFAULT`, first contents 0 | `glNamedBufferStorage` with zeros |
| ... with `BUF_STORAGE` | `STORAGE_BUFFER` | `ALLOW_UNORDERED_ACCESS`, raw views | `SHADER_RESOURCE`, `UNORDERED_ACCESS`, `ALLOW_RAW_VIEWS` | `GL_SHADER_STORAGE_BUFFER` |
| ... with `BUF_UNIFORM` | `UNIFORM_BUFFER` | size rounded up to 256 | `CONSTANT_BUFFER`, size rounded up to 256 | `GL_UNIFORM_BUFFER` |
| ... with `BUF_MAP_READ` | host visible and cached, stays mapped | `READBACK` heap | `STAGING`, see below | persistent map |
| `write_buffer` | staging, `vkCmdCopyBuffer` ahead of the next list | upload heap, `CopyBufferRegion` | `UpdateSubresource`; for a constant buffer see below | `glNamedBufferSubData` |
| `read_buffer` | the mapped memory | `Map` | `Map(READ)` | the mapped memory |
| `create_texture` | `vkCreateImage`, cleared to 0 | `CreateCommittedResource` | `CreateTexture2D`, then cleared to 0 | `glTextureStorage2D` or `3D`, `glClearTexImage` |
| `write_texture` | staging, `vkCmdCopyBufferToImage` | upload heap with a footprint, `CopyTextureRegion` | `UpdateSubresource` with the row pitch | `glTextureSubImage*`, `GL_UNPACK_ROW_LENGTH` |
| a `TextureView` | `VkImageView` | SRV, RTV, DSV or UAV | the same | `glTextureView`; mip and layer when it is attached |
| `create_sampler` | `vkCreateSampler` | sampler heap | `CreateSamplerState` | `glCreateSamplers`; `GL_COMPARE_REF_TO_TEXTURE` to compare |
| `create_shader` | `vkCreateShaderModule` | keep the bytes | keep the bytes | keep the text; link in the pipeline |
| `create_bind_group_layout` | `vkCreateDescriptorSetLayout` | ranges of a root signature | keep the entries | keep the entries |
| `create_bind_group` | `vkAllocateDescriptorSets`, update | descriptors in a heap | a list of views | a list of names |
| `create_render_pipeline` | `vkCreateGraphicsPipelines`, dynamic rendering or a render pass | root signature, `CreateGraphicsPipelineState` | input layout, shaders, blend, depth and raster state | program, vertex array, saved state |
| `create_compute_pipeline` | `vkCreateComputePipelines` | `CreateComputePipelineState` | `CreateComputeShader` | program |
| `*_pipeline_ready` | made in the call, so `true`: a Blood task can't outlive it | the same | the same | `GL_COMPLETION_STATUS_KHR`, or `true` |
| `plan_pipeline`, for many | all but the call to the driver | the same | the whole pipeline | compile and link, without waiting |
| `PipelineMaker.make` | `vkCreate*Pipelines` | root signature, `Create*PipelineState` | nothing: `PipelineMaker.Idle` | the same |
| `finish_pipeline` | take what a thread made | the same | `Ready` | `GL_COMPLETION_STATUS_KHR`, then `GL_LINK_STATUS` |
| `create_timestamps` | `VkQueryPool` | query heap and readback buffer | a `TIMESTAMP` query each, and `TIMESTAMP_DISJOINT` | `glCreateQueries(GL_TIMESTAMP)` |
| `read_timestamps` | results times `timestampPeriod` | divided by the queue's frequency | divided by the disjoint query's frequency | nanoseconds already |

### Commands

| `GpuCommand` | Vulkan | D3D12 | D3D11 | OpenGL |
|---|---|---|---|---|
| `BeginRender` | `vkCmdBeginRendering`, load and store ops | `OMSetRenderTargets`, `Clear*View`, `DiscardResource` | the same, `DiscardView` | framebuffer, `glClearNamedFramebuffer*`, `glInvalidate*` |
| ... `depth.read_only` | `DEPTH_STENCIL_READ_ONLY_OPTIMAL` | `DEPTH_READ` and `PIXEL_SHADER_RESOURCE` | DSV with `READ_ONLY_DEPTH` | `glDepthMask(false)` |
| `SetBindGroup` | `vkCmdBindDescriptorSets` with offsets | descriptor tables; a root CBV for each dynamic binding | `*SetShaderResources`, `*SetConstantBuffers1`, `CSSetUnorderedAccessViews` | `glBindBufferRange`, `glBindTextureUnit`, `glBindSampler`, `glBindImageTexture` |
| `SetVertexBuffer`, `SetIndexBuffer` | `vkCmdBind*Buffer` | `IASet*Buffer` | `IASet*Buffer` | `glVertexArrayVertexBuffer`, `glVertexArrayElementBuffer` |
| `SetViewport` | negative height, see below | as it is | as it is | `glViewportIndexedf` |
| `Draw`, `DrawIndexed` | `vkCmdDraw*` | `Draw*Instanced`, first two root constants | `Draw*Instanced`, `b13` | `glDraw*InstancedBaseVertexBaseInstance` |
| `DrawIndirect`, `DispatchIndirect` | `vkCmd*Indirect` | `ExecuteIndirect` | `*InstancedIndirect` | `gl*Indirect` |
| `Dispatch` | `vkCmdDispatch`, then a barrier | `Dispatch`, then UAV barriers | `Dispatch`; the driver orders them | `glDispatchCompute`, `glMemoryBarrier` |
| `CopyBuffer` | `vkCmdCopyBuffer` | `CopyBufferRegion` | `CopySubresourceRegion`, see below | `glCopyNamedBufferSubData` |
| `ClearBuffer` | `vkCmdFillBuffer` | `CopyBufferRegion` from a buffer of zeros | the same, `CopySubresourceRegion` | `glClearNamedBufferSubData` |
| `CopyTexture` | `vkCmdCopyImage` | `CopyTextureRegion` | `CopySubresourceRegion` | `glCopyImageSubData` |
| `CopyTextureToBuffer` | `vkCmdCopyImageToBuffer` | `CopyTextureRegion` to a footprint | a staging texture, see below | `glGetTextureSubImage` into the buffer |
| pass timestamps | `vkCmdWriteTimestamp` | `EndQuery`, `ResolveQueryData` | `End` of the query | `glQueryCounter` |

### Rays

D3D11 and OpenGL have none. Vulkan: `VK_KHR_acceleration_structure`, which wants `VK_KHR_deferred_host_operations`, `VK_KHR_ray_query` and `bufferDeviceAddress`. D3D12: `RaytracingTier` 1.1, shader model 6.5. `limits().rays` only when all of it is there.

| | Vulkan | D3D12 |
|---|---|---|
| `create_buffer` with `BUF_RAYS`, where `rays` | `ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY`, `SHADER_DEVICE_ADDRESS`, in memory with `VK_MEMORY_ALLOCATE_DEVICE_ADDRESS_BIT` | nothing; `NON_PIXEL_SHADER_RESOURCE` while it is read |
| `create_ray_mesh`, `create_ray_scene` | `vkGetAccelerationStructureBuildSizesKHR` with the counts of the description, `vkCreateAccelerationStructureKHR` | `GetRaytracingAccelerationStructurePrebuildInfo`, a buffer in `RAYTRACING_ACCELERATION_STRUCTURE`, where it stays |
| `write_ray_scene` | staging, then a buffer of the scene's own; `RayInstance.put` with `vkGetAccelerationStructureDeviceAddressKHR` | the same with `GetGPUVirtualAddress`; begins at a multiple of 16 |
| `BuildRayMesh`, `BuildRayScene` | `vkCmdBuildAccelerationStructuresKHR`, those in a row in one call unless one waits for another | `BuildRaytracingAccelerationStructure` for each, without barriers between those in a row unless one waits for another |
| `RefitRayMesh` | `MODE_UPDATE`, from itself onto itself | `PERFORM_UPDATE`, the same |
| `.RayScene` in a group | `ACCELERATION_STRUCTURE_KHR` | SRV of the kind `RAYTRACING_ACCELERATION_STRUCTURE`, made from the address, without a resource |

- **Memory to build in:** what a mesh or a scene needs for a build, and a mesh for a refit, is known at its creation, so grow what the backend has for all of them there and never in a frame. Vulkan: at multiples of `minAccelerationStructureScratchOffsetAlignment`. D3D12: of 256. Builds that run beside each other need parts of their own; when the next one doesn't fit, a barrier, and from the start again.
- **Barriers, all of them needed also between builds in a row:**

| First | then |
|---|---|
| a copy or shader writes corners, indices or instances | a build reads them |
| a build reads corners, indices or instances | they are written again |
| a mesh is built or refitted | a scene with it is built, or the mesh is built or refitted again |
| a scene is built | a mesh in it is built or refitted, the scene is built again, or a dispatch reads it |
| a dispatch reads a scene | that or a mesh in it is built again |
| a build uses a part of the memory to build in | another uses the same part |

- Vulkan: a build reads corners, indices and instances at `ACCELERATION_STRUCTURE_BUILD` with `SHADER_READ`, not with `ACCELERATION_STRUCTURE_READ`. Meshes and scenes are read and written with `ACCELERATION_STRUCTURE_READ` and `_WRITE`, in a dispatch at `COMPUTE_SHADER`, and the memory to build in takes both.
- D3D12: corners, indices and instances go to `NON_PIXEL_SHADER_RESOURCE` and back. UAV barriers are for meshes, scenes and the memory to build in.
- Flags: `PREFER_FAST_TRACE` or `PREFER_FAST_BUILD` from `made`, `ALLOW_UPDATE` from `moves`, the same at every build and refit. Geometry is `OPAQUE`.
- Vulkan's `maxVertex` is `corner_count - 1`.
- A scene that nobody wrote to, or wrote nothing to, is built with 0 instances.
- `Gpu.Hosted` allows 16 scenes in a stage and `MAX_RAY_INSTANCES`, `MAX_RAY_TRIANGLES`, which both APIs promise.

### Submissions and the window

| `GpuDriver` | Vulkan | D3D12 | D3D11 | OpenGL |
|---|---|---|---|---|
| `submit` | `vkQueueSubmit`, timeline semaphore = `fence.number()` | `ExecuteCommandLists`, `Signal(fence.number())` | play it, then `EnqueueSetEvent`, so that waiting sleeps | play it, then `glFenceSync`, `glFlush` |
| `completed` | `vkGetSemaphoreCounterValue` | `GetCompletedValue` | `GetData` of the oldest queries | `glClientWaitSync` with 0 |
| `wait` | `vkWaitSemaphores` | `SetEventOnCompletion` | `GetData` until it is there | `glClientWaitSync` |
| `configure_surface` | `vkCreateSwapchainKHR` | flip swap chain, `ResizeBuffers` when the card is done | the same | a texture of that size |
| `acquire` | the picture that `present` fetched; out of date is `None` | `GetCurrentBackBufferIndex` | buffer 0 | that texture |
| `present` | `vkQueuePresentKHR`, then `vkAcquireNextImageKHR` for the next one | `Present1` | `Present1` | blit upside down, `SwapBuffers` |
| `DeviceLost` | `VK_ERROR_DEVICE_LOST` | `DXGI_ERROR_DEVICE_REMOVED`, `_RESET`, `_HUNG` | the same | `glGetGraphicsResetStatus` |

## For who writes a backend

**All**
- `acquire` that gives `None` hasn't waited: the game waits by itself then, and would do so twice. D3D12 waits in `acquire` for its turn, up to a second, and then has a picture whatever came of it. D3D11 and OpenGL wait in `present` alone. Vulkan only knows after the wait whether there is a picture, so there `present` waits for the next one, up to 100 ms, and `acquire` takes what is there. It waits for the card once when it has to make the swapchain anew.
- Clip space is WebGPU's: +X right, +Y up, depth 0 to 1, with textures and the screen from the top left. A backend whose API differs corrects it itself; a game never knows. D3D11 and D3D12 have it so already. Vulkan: a viewport of negative height, and front faces stay what they were. OpenGL: `glClipControl(GL_UPPER_LEFT, GL_ZERO_TO_ONE)`, row 0 of a texture on top, and the last blit turns the picture over.
- New buffers and textures hold zeros. After `Discard` anything goes.
- Each dispatch sees what those before it wrote, and each pass what the passes before it did. The rules say that nothing within one dispatch or render pass conflicts.
- Everything set in a pass stays set when the pipeline changes, and may be set before there is one: groups, also those past the new pipeline's last one, vertex and index buffers, viewport, scissor. D3D11 and OpenGL can only bind groups once they know the pipeline, for its shader has the slots: note what is set, and bind before the draw. Vulkan and D3D12 drop bindings when the layout or root signature changes, so set all the pipeline's groups again before the next draw.
- A `Texture` binding with `UnfilterableFloat` can hold a depth texture. Reading depth as a plain float and comparing with it are two bindings or, in OpenGL, two units.
- `ShaderDesc.entries` may lack your format for an entry point nobody uses. Fail `MissingBlob` when a pipeline asks for it, not before.
- A pipeline that shares a format with an earlier one is made anew. Keep a cache on disk outside, if at all: the core has no files.
- `plan_pipeline` may not keep the descriptions: copy what `make` needs. The shader and layouts stay until it is finished or forgotten, whatever the game destroys.
- No layer may start threads beside or below a `Driver` that borrows the window: Blood refuses the program (`worker_violation`), and only in `blood build`, not in `blood check`. So what threads call is a layer without parameters, `Compiler`, with its state behind a `Mutex`.
- What the constants of `desc.blood` promise, check once when the layer opens, and fail `NoDevice` when the card has less. OpenGL promises no storage buffers in vertex shaders, for one.

**Vulkan**
- Turn on `robustBufferAccess`: the shaders don't check the ends of buffers. `maxStorageBufferRange` is `max_storage_size`.
- Turn on `robustImageAccess`: nor do they check the places of `textureLoad`, but for the mip (`shaders.md`).
- The swapchain's image must be `PRESENT_SRC` at `present`, and nothing in the list says so.

**D3D12**
- Root signature at worst: 4 groups with 2 tables each, 8 root CBVs, 2 constants. That is 26 of 64 words.
- A dynamic uniform binding's size isn't in a root CBV. The shader's own struct bounds it.
- Timestamps go to the set's readback buffer at the end of the list.

**D3D11**
- Needs 11.1 for `*SetConstantBuffers1`: first and count in constants of 16 bytes, both in steps of 16, so round the size up to 256.
- A resource can't be bound to read and to write at once, and D3D drops the older binding without an error. Before you bind views to write, clear the slots that read them, and the other way around. After a compute pass clear all writing slots.
- `CopyTextureToBuffer`: copy to a staging texture, and note where in the buffer it belongs. `read_buffer` maps it and copies the rows it is asked for, which may begin in the middle of one. `CopyBuffer` writes to such buffers, too: keep all writes in order and let the later one win.
- A part of a constant buffer: `UpdateSubresource` with a box does nothing, without an error, whatever `ConstantBufferPartialUpdate` says (tried on WARP). Write to a scratch buffer and copy it over with `CopySubresourceRegion`. A last piece that isn't a multiple of 16 is filled up with zeros: the buffer's memory was rounded up.
- A `D2` view of one layer of an array is a `TEXTURE2DARRAY` view with one slice, though the shader says `Texture2D`: there is no other. WARP reads the right layer.
- Registers are counted over the module and stages have 13 `b` and 16 `s`. `tools/shaders` refuses more.
- There is one immediate context, so everything happens in `submit`. No deferred contexts.
- Timestamps need one disjoint query around the whole list. If it says disjoint, give 0.

**OpenGL**
- One context, on the thread that opened the layer. Make it 4.6 core, robust, with `LOSE_CONTEXT_ON_RESET`.
- A texture unit stands for a pair of texture and sampler: `ShaderDesc.pairs`. A pair without a sampler gets sampler object 0 and the texture's own compare mode off.
- Bind a storage view as a `glTextureView` with `layered` true. Without the view it begins at layer 0, whatever its base layer is.
- Set both filters of every texture and `glTextureView` to `GL_NEAREST_MIPMAP_NEAREST` and `GL_NEAREST` once. The default asks for mips and mixing, which leaves `Rgba32Uint` incomplete, and then even `texelFetch` gives nothing.
- `gl_unit` is counted over a whole module. The specification promises only 8 image units and 8 storage blocks for all stages together: compare with `GL_MAX_IMAGE_UNITS`, `GL_MAX_COMBINED_SHADER_STORAGE_BLOCKS`, `GL_MAX_COMBINED_SHADER_OUTPUT_RESOURCES` and the like, and fail `Unsupported`.
- A uniform buffer's memory and range are rounded up to 256, for a block's size may be more than what is in it. Take care that the range ends in the memory.
- `glMemoryBarrier` after each dispatch that writes and before whatever uses it: storage, images, textures, vertex, index and indirect buffers, copies and uploads, framebuffers, mapped memory. After a list that writes to a `BUF_MAP_READ` buffer, `GL_CLIENT_MAPPED_BUFFER_BARRIER_BIT`.
- `depth.read_only` draws with a texture attached that a shader reads. That is allowed while depth writes are off, and worth a look in the conformance run.

## Coming from WebGPU

| WebGPU | Here |
|---|---|
| `requestAdapter`, `requestDevice`, `limits`, `features` | the backend's layer, `Gpu.limits()` |
| `device.lost` | `GpuError.DeviceLost` from any call |
| `pushErrorScope`, `popErrorScope` | the error of the call itself |
| `createBuffer`, `createTexture`, `createSampler`, `.destroy()` | `create_*`, `destroy_*` |
| `createShaderModule` | `create_shader` with a `ShaderDesc`, filled from the JSON that `tools/shaders` writes |
| `createBindGroupLayout`, `createBindGroup` | the same. `layout: "auto"`: write the layout out |
| `createPipelineLayout` | `groups` of the pipeline |
| `createRenderPipeline`, `createComputePipelineAsync` | `create_*_pipeline`, then `*_pipeline_ready`. `constants`: a shader for each set |
| `createView` | `t.view()`, `t.view_with(..)`, `t.mip_view(mip, layer)` |
| `queue.writeBuffer`, `queue.writeTexture` | `write_buffer`, `write_texture`. While recording: before `begin_encoder` |
| `copyExternalImageToTexture` | decode it, multiply by alpha if you want that, `write_texture` |
| `createCommandEncoder`, `finish`, `queue.submit` | `begin_encoder`, `submit` |
| `beginRenderPass`, `beginComputePass`, `end` | `e.begin_render(..)`, `e.begin_compute(..)`, `p.end()` gives the encoder back |
| `depthReadOnly` | `view.read_only_depth()` |
| `setBindGroup(i, g, [offset])`, `setPipeline`, `setVertexBuffer`, `setIndexBuffer`, `setScissorRect`, `setViewport` | the same names in lower case |
| `draw`, `drawIndexed`, `dispatchWorkgroups`, `*Indirect` | `draw`, `draw_indexed`, `dispatch`, `*_indirect` |
| `clearBuffer`, `copyBufferToBuffer`, `copyTextureToTexture`, `copyTextureToBuffer` | `clear_buffer`, `copy_buffer`, `copy_texture`, `copy_texture_to_buffer` |
| `mapAsync`, `getMappedRange`, `unmap` | `poll_fence`, then `read_buffer` |
| no counterpart yet; naga's `acceleration_structure`, `ray_query` | `create_ray_mesh`, `create_ray_scene`, `BindingKind.RayScene` |
| `createQuerySet`, `resolveQuerySet`, `timestampWrites` | `create_timestamps`, `timestamps` of a pass, `read_timestamps`. One set for each frame in flight, or `PassTimes` |
| `onSubmittedWorkDone` | `in_flight`, `poll_fence`, or `Frames` |
| `context.configure`, `getCurrentTexture` | `configure_surface`, `acquire`, `present` |
| `getPreferredCanvasFormat` | `surface_format` |
| `bgra8unorm`, `rgba8unorm`, `rgba16float`, ... | `TextureFormat`. `depth24plus` is `Depth32Float` |

## The simulated card

`Gpu.Sim` runs every rule and really does copies, uploads, clears and timestamps, so they can be read back. It follows index buffers, also those of meshes for rays, and indirect arguments to see that they stay in bounds, which no real backend does. It draws no triangles, runs no shaders and follows no rays. `Gpu.SimWithoutRays` is the same without units for rays, and `SimLimits` lets a test have a card of its own. `GpuTape` tells what was asked of the driver, makes the card slow, makes one call fail, or loses the device.

## Not yet tried on a card

The contract was checked against the four APIs on paper. `examples/conformance` should look at these first:
- D3D11: raw views on a buffer that is also a vertex or index buffer, with the debug layer on.
