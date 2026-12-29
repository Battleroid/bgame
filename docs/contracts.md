# Contracts

What the packages agree on. The coordinator owns this file; everyone else asks. Where it disagrees with the code about a layout, the code is right and this gets corrected.

## Units and axes

- Meters, seconds, radians, kilograms. Right-handed, **Y up, -Z forward, +X right**. Yaw 0 looks along -Z and turns left when positive.
- Clip space is WebGPU's: +X right, **+Y up**, depth 0 to 1. A backend whose API differs corrects it itself; a game never knows.
- A step of a game is 1/60 s.

## How it fits together

- **The core (`bgame`) declares services,** and a package for a system fulfills them with layers. A game names services in `needs`; only its `main` names a system.
- **Every service has a simulated layer in the core,** which checks how it is used and writes down the calls. So everything above it is tested without a window, a card or a loudspeaker.
- **Shaders are written in WGSL** and translated before the build to SPIR-V, DXIL, DXBC and GLSL. Nothing is translated while a game runs.

## Folders and owners

| Folder | Track |
|---|---|
| root manifests, `AGENTS.md`, `docs/contracts.md`, `src/app/`, `src/contract/` once merged | coordinator |
| `src/number/`, `src/world/` | core: numbers and world |
| `src/net/` | core: network |
| `src/assets/` | assets |
| `.github/`, `pkg/macos/`, `docs/guide/ci.md` | CI and macOS |
| `tools/shaders/`, `docs/guide/shaders.md` | shader tool |
| `examples/triangle/` | nobody: the first backends, taken apart by the tracks that replace them |

The other tracks of the plan get their folders here when they start. All files of the core are in namespace `bgame`, whatever their folder. A change to a public name that another track uses goes through the coordinator.
