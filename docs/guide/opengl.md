# OpenGL

`bgame_windows.gl`, in `pkg/windows/src/gl/`: `GpuDriver` over OpenGL 4.6 core. [gpu.md](gpu.md) says what each call becomes; this is what is special here.

```blood
provide { bgame_windows.gl.Gl } {
    provide { bgame_windows.gl.Driver(.Some(w), bgame_windows.gl.Options {}), bgame.Gpu.Hosted } { game(w)? }
}
```

- **`Driver(window, options)`** takes `.None` to draw offscreen. `Gl` is the calls to the system, which only the program may give.
- **`why_not(options)`** says in words why it doesn't open, for a layer can only fail `NoDevice`. It opens and closes everything once, so ask after a failure.
- **`Options.debug`** makes a debug context. `DebugLog.next_message()` gives what it says, except notices. In the tests every message is a failure.
- **`Options.library`** is the whole path of another `opengl32.dll`, such as Mesa's. For the tests set `LIBRARY` in `tests/kit_tests.blood`. Nobody has run it on Mesa yet, and a driver without `WGL_ARB_create_context_robustness` is refused.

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
- **NVIDIA's message 131218,** "being recompiled based on GL state": a shader with `flat` values is compiled again at its first draw, because the first corner counts here and the last one in OpenGL by default. It costs a hitch once for each such pipeline, so draw with it once while loading.

## Tests

`blood test pkg/windows/src/gl/tests/<file>.blood`, with `--show-output` to see what the driver said. They have `@tag("gpu")`. The one with a real window shows it for a moment.
