# To do

Work nobody has finished and no session owns. One bullet each: `**<prefix>: <title>**`, the owner's words if there are any, where to start. Delete the item in the merge that finishes it. The tracks of the first milestone are in `docs/plans/first-milestone.md`, not here.

- **chore: license.** The repository has none, so nobody else may use it. The owner decides; MIT is suggested.
- **feat: frame graph that runs.** `src/app/frame.blood` orders passes and knows how long each target lives, but nothing carries it out. Start once the GPU contract has a backend.
- **feat: Metal.** `bgame_macos` is a skeleton until somebody has a Mac to look at it.
- **feat: hot reload of code.** `src/assets/hotreload.blood` only compares file times. Blood can build a game's code as a library that is swapped while it runs (`blood guide ffi`, `--emit dylib`).
- **feat: morph targets.** `Model.from_glb` refuses a mesh with `targets` and a clip that moves `weights`. Start in `read_part` in `src/assets/glb.blood`; faces need them, bodies don't.
