# To do

Work nobody has finished and no session owns. One bullet each: `**<prefix>: <title>**`, the owner's words if there are any, where to start. Delete the item in the merge that finishes it. The tracks of the first milestone are in `docs/plans/first-milestone.md`, not here.

- **feat: frame graph that runs.** `pkg/bgame/src/app/frame.blood` orders passes and knows how long each target lives, but nothing carries it out. Start once the GPU contract has a backend.
- **feat: Metal.** `bgame_macos` is a skeleton until somebody has a Mac to look at it.
- **feat: hot reload of code.** `pkg/bgame/src/assets/hotreload.blood` only compares file times. Blood can build a game's code as a library that is swapped while it runs (`blood guide ffi`, `--emit dylib`).
- **feat: morph targets.** `Model.from_glb` refuses a mesh with `targets` and a clip that moves `weights`. Start in `read_part` in `pkg/bgame/src/assets/glb.blood`; faces need them, bodies don't.
- **refactor: one count of steps.** `Tick` in `pkg/bgame/src/app/app.blood` (used by `pkg/bgame/src/world/scheduler.blood`) and `Step` in `pkg/bgame/src/net/step.blood` are the same thing. Keep `Step`, which can't overflow.
- **fix: a camera's direction far from the origin.** `Camera.view` goes through a point ahead and back, which costs about 0.001 rad at 10 km. Use the rotation's own direction; recorded values in `pkg/bgame/src/number/golden_tests.blood` change with it.
- **test: what must not compile.** Several misuses were tried by hand, such as a forged entity and an unfinished walk of a page. `pkg/bgame/src/contract/refused/check.mjs` does it for the contracts; give it programs for the rest.
- **test: what only a person can try.** Sound: unplug the device, change the default, Bluetooth. Window: pads, a second monitor with another scale, AltGr, a held cursor with Alt+Tab. `docs/guide/windows.md` and `windows-audio.md` say how.
- **test: gamepads on Linux with a real one.** Only made-up events have tested `pkg/linux/src/pads/`. Start `look window 60` in `pkg/linux/examples/look` with a pad plugged in, press everything, and look at what X and Y say.
- **test: bgame_linux on a real Linux desktop.** Sound at a real card or sound server, and the captured mouse under a window manager. `look tour` and `look tone 2`.
- **feat: a place for the feeding thread on Linux.** `bgame_linux.SoundPlaces` always says `Unsupported`. Where a person may (`RLIMIT_RTPRIO`), `SCHED_RR` with `SCHED_RESET_ON_FORK` works, and RealtimeKit gives it over D-Bus elsewhere. Start in `pkg/linux/src/sound/places.blood`.
- **feat: input methods on Linux,** for Chinese, Japanese and Korean. `docs/guide/linux.md` says what text does today.
- **fix: a buffer that a shader only measures is 0 long in NVIDIA's OpenGL.** `tools/shaders` could add a read to such a shader; `compute.lengths` in `examples/conformance` shows it.
