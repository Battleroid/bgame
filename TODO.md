# To do

Work nobody has finished and no session owns. One bullet each: `**<prefix>: <title>**`, the owner's words if there are any, where to start. Delete the item in the merge that finishes it. The tracks of the first milestone are in `docs/plans/first-milestone.md`, not here.

- **feat: ray tracing by the card's own units.** The owner: "at some point, can we look into integrating actual RTX CUDA ray tracing, since I have an NVIDIA GPU, and offer it as an option". Vulkan's `VK_KHR_ray_query` and D3D12's inline ray tracing (DXR 1.1) reach the RT cores from a compute shader, on NVIDIA, AMD and Intel, without CUDA. Wanted: acceleration structures in the graphics contract, building and refitting them, a question whether the card can, and ray queries through the shader tool (check what naga does with them). D3D11 and OpenGL have nothing like it and say so.
- **feat: Metal.** `bgame_macos` is a skeleton until somebody has a Mac to look at it.
- **feat: hot reload of code.** `pkg/bgame/src/assets/hotreload.blood` only compares file times. Blood can build a game's code as a library that is swapped while it runs (`blood guide ffi`, `--emit dylib`).
- **feat: morph targets.** `Model.from_glb` refuses a mesh with `targets` and a clip that moves `weights`. Start in `read_part` in `pkg/bgame/src/assets/glb.blood`; faces need them, bodies don't.
- **test: what only a person can try.** Sound: unplug the device, change the default, Bluetooth. Microphone: unplug it, change the default one, a headset over Bluetooth, and a call with a friend through speakers, to hear whether the echo is gone. Window: a screen reader such as Narrator with `examples/window --say`, pads, a second monitor with another scale, AltGr, a held cursor with Alt+Tab. `docs/guide/windows.md` and `windows-audio.md` say how.
- **test: gamepads on Linux with a real one.** Only made-up events have tested `pkg/linux/src/pads/`. Start `look window 60` in `pkg/linux/examples/look` with a pad plugged in, press everything, and look at what X and Y say.
- **test: bgame_linux on a real Linux desktop.** Sound and a microphone at a real card or sound server, and the captured mouse under a window manager. `look tour` and `look tone 2`.
- **feat: places for threads on Linux.** `bgame_linux.ThreadPlaces` always says `Unsupported`. For `.Sound`, where a person may (`RLIMIT_RTPRIO`), `SCHED_RR` with `SCHED_RESET_ON_FORK` works, and RealtimeKit gives it over D-Bus elsewhere. Start in `pkg/linux/src/places.blood`.
- **feat: input methods on Linux,** for Chinese, Japanese and Korean. `docs/guide/linux.md` says what text does today.
- **fix: a buffer that a shader only measures is 0 long in NVIDIA's OpenGL.** `tools/shaders` could add a read to such a shader; `compute.lengths` in `examples/conformance` shows it.
