# bgame

A native game framework in [Blood](https://blood-lang.org) that talks straight to the graphics drivers: no Dawn, no
wgpu-native, no SDL, no GLFW.

**Early.** The core works everywhere Blood does. The four Windows backends (Vulkan, D3D12, D3D11, OpenGL) draw a triangle
into a window and into a texture; they are being rewritten as packages with buffers, textures, pipelines and compute. Linux
comes with them. macOS will be a skeleton at first.

```sh
blood pkg add github:Battleroid/bgame@<commit>
```

## What is in it

The core is pure Blood: no native code, no files, no clock, no network. The same seed and input give the same result on
every system.

| Files | What |
|---|---|
| `gpu.blood`, `frame.blood` | the contract a backend fulfills; a frame graph that orders passes and refuses cycles |
| `math.blood`, `camera.blood`, `sdf.blood`, `noise.blood` | vectors, quaternions, matrices, placement; views; distance functions and ray marching; seeded noise |
| `ecs.blood`, `particles.blood`, `scheduler.blood`, `path.blood` | entities with sparse columns, a particle pool, events by tick, A* on a grid |
| `app.blood`, `rng.blood`, `input.blood` | fixed steps of 1/60 s, chance that forks by system, one player's input in 16 words |
| `bits.blood`, `page.blood`, `session.blood`, `replay.blood` | bit-packed wire format, state sync that sends only what differs, host and guest in lockstep, replays |
| `assets.blood`, `audio.blood`, `ui.blood`, `config.blood`, `profile.blood`, `hotreload.blood` | WAV and OBJ from bytes, a mixer, layout, settings, frame times, changed files |

`examples/triangle/` is a program with the four backends as they are today.

## Working on it

[docs/guide/build-and-test.md](docs/guide/build-and-test.md) says what to install and run, [AGENTS.md](AGENTS.md) how the
work is organized, and [docs/plans/first-milestone.md](docs/plans/first-milestone.md) where it is going.
