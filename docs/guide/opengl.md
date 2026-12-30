# OpenGL

`bgame_windows.gl`, in `pkg/windows/src/gl/`: `GpuDriver` over OpenGL 4.6 core. [gpu.md](gpu.md) says what each call becomes; this is what is special here.

```blood
provide { bgame_windows.gl.Gl } {
    provide { bgame.PipelineMaker.Idle, bgame_windows.gl.Driver(.Some(w), bgame_windows.gl.Options {}), bgame.Gpu.Hosted } { game(w)? }
}
```

- **`Driver(window, options)`** takes `.None` to draw offscreen. `Gl` is the calls to the system, which only the program may give.
- **`PipelineMaker.Idle`** is for `bgame_tasks.create_pipelines` alone.
- **`why_not(options)`** says in words why it doesn't open, for a layer can only fail `NoDevice`. It opens and closes everything once, so ask after a failure.
- **`Options.debug`** makes a debug context. `DebugLog.next_message()` gives what it says, except notices. In the tests a message is a failure, except where 131218 and 131154 below say otherwise.
- **`Options.library`** is the whole path of another `opengl32.dll`, such as Mesa's; for that one also set `GALLIUM_DRIVER=llvmpipe`. `conformance opengl software` takes the path from `BGAME_OPENGL`, and the tests take theirs from `LIBRARY` in `tests/kit_tests.blood`. Mesa 26.3.3's llvmpipe passes both. A driver without `WGL_ARB_create_context_robustness` is refused.

| File | What |
|---|---|
| `calls.c`, `calls.blood` | one function for each call |
| `context.blood`, `state.blood` | opening, limits, failures, messages |
| `resources.blood`, `programs.blood`, `look.blood` | buffers, textures, groups; shaders and pipelines; fixed state |
| `play.blood`, `surface.blood` | a submission; the window |

## What isn't obvious

- **The pixel format is set through `gdi32`.** After `opengl32.dll`'s own `wglSetPixelFormat`, NVIDIA's driver refuses the context with error 2000. A window keeps its format for life, so the next `Driver` on it takes the one that is there.
- **One vertex array for everything,** always bound. A buffer that is deleted leaves the bound one by itself; from others it would have to be taken by hand.
- **A pipeline knows its routes:** which unit takes what of which group. A draw compares them with what is bound and calls OpenGL only for the difference. All of that is forgotten at the start of a submission, for names are used again.
- **Readable and writable buffers get their zeros from the program,** not from `glClearNamedBufferSubData`: that would put them into the card's memory, and NVIDIA's driver complains when they move out again.
- **Depth bias is measured when the layer opens** (`measure.blood`). OpenGL leaves the step to the driver, and NVIDIA's is twice that of the other APIs.
- **Framebuffers are kept,** 64 of them, and go with their textures.
- **Programs link while the game goes on.** `submit` waits for those in its list and makes all framebuffers before it does anything, so what fails there can be told. An error after that is `DeviceLost`.
- **Many pipelines at once** go to the driver's own threads (`GL_KHR_parallel_shader_compile`). NVIDIA's has none until `glMaxShaderCompilerThreadsKHR` is called, with it says at once that all are done, and then does about half of the work when it is asked for `GL_LINK_STATUS`, one program after another. So `create_pipelines` asks for one, and the game has its turn in between: a picture waits as long as the longest program takes. With one thread instead of all, that was twice as long, and the whole a fifth longer.
- **More contexts are no better,** tried in C with 1 to 8 threads and a shared context each: 1600 ms at best where the driver's own threads took 1460, and clearing a picture waited up to 890 ms, for the compiler lets one in at a time and drawing waits for it.
- **No program is set while something is cleared.** NVIDIA's driver looks at it all the same, and warns when a texture of its units is gone (131222).
- **NVIDIA's message 131218,** "being recompiled based on GL state": now and then it compiles a shader again at a draw, most often one with `flat` values, for the first corner counts here and the last one in OpenGL by default. That can be a hitch, so draw with each pipeline once while loading. The tests let it pass.
- **NVIDIA's `length()` is 0** for a storage buffer that the shader asks nothing else of. A read that really can happen, even behind a condition, is enough to get the right number. Seen with driver 610.88; `compute.lengths` of the conformance program fails for that.
- **More of NVIDIA's messages about speed:** 131186, a buffer moves between memories, after `clear_buffer` on one that the program also writes; 131154, a large copy waits for drawing. Only the test that reads a whole window lets that pass.
- **Mesa's llvmpipe** gives -1.0079 for -128 in a `Snorm8x4` attribute, where everybody else gives -1. Write -127.
- **A window whose inside is exactly the screen gets the screen for itself from NVIDIA's driver,** without being asked: `SHQueryUserNotificationState` says `QUNS_RUNNING_D3D_FULL_SCREEN`, past Windows' own composition. So in `Borderless` and `Fullscreen` `BitBlt` and `PrintWindow` see the last picture from before, for as long as it lasts, and desktop duplication loses its access again and again. Swaps go on at the screen's rate, and each new duplication sees a current picture. It stays so without the focus, with a border outside the screen and with `WS_EX_LAYERED`. One row or column more or less than the screen, and Windows composes it and every capture is right. Driver 610.88, a single screen of two. A picture for a file is best read from the game's own texture, which none of this touches.
- **The end waits for a window that was just hidden,** or it would stay on the screen until all programs are compiled: `windows.md`, "Hidden".

## Tests

`blood test pkg/windows/src/gl/tests/<file>.blood`, with `--show-output` to see what the driver said. They have `@tag("gpu")`. Those with a window show it for a moment.
