# bgame

A native game framework in [Blood](https://blood-lang.org) that talks straight to the graphics drivers: no Dawn, no
wgpu-native, no SDL, no GLFW.

**Early.** The core works everywhere Blood does. The four Windows backends (Vulkan, D3D12, D3D11, OpenGL) draw a triangle
into a window and into a texture; they are being rewritten as packages with buffers, textures, pipelines and compute. Linux
comes with them. macOS will be a skeleton at first.

```sh
blood pkg add github:Battleroid/bgame@<commit> --path pkg/bgame --name bgame
```

## What is in it

The core is pure Blood: no native code, no files, no clock, no network. The same seed and input give the same result on
every system.

| Folder | What |
|---|---|
| `pkg/bgame/src/app/` | fixed steps of 1/60 s, a frame graph that orders passes and refuses cycles, layout, frame times |
| `pkg/bgame/src/contract/` | graphics, window, input, sound and time as services, each with a simulated layer to test against |
| `pkg/bgame/src/number/` | vectors, quaternions, matrices, placement, cameras, distance functions and ray marching, seeded noise, chance that forks by system |
| `pkg/bgame/src/world/` | entities with sparse columns, a particle pool, events by tick, A* on a grid |
| `pkg/bgame/src/net/` | one player's input in 16 words, bit-packed wire format, state sync that sends only what differs, host and guest in lockstep, replays |
| `pkg/bgame/src/assets/` | GLB models with skins and clips, poses, PNG and JPEG with mip chains, WAV, OBJ, a mixer, settings, changed files |

`examples/triangle/` is a program with the four backends as they are today.

## Working on it

[docs/guide/build-and-test.md](docs/guide/build-and-test.md) says what to install and run, [AGENTS.md](AGENTS.md) how the
work is organized, and [docs/plans/first-milestone.md](docs/plans/first-milestone.md) where it is going.

## License

[MIT](LICENSE)
