---
name: gpu-backend
description: Write or change a graphics backend of bgame, a layer for GpuDriver over Vulkan, D3D12, D3D11 or OpenGL. Use for pkg/vulkan, pkg/windows/src/d3d12, d3d11 or gl, and for a picture that differs between backends.
---

# A graphics backend

Read `docs/guide/gpu.md` first: it says what each call becomes on each API and what a backend has to watch. Then `pkg/bgame/src/contract/gpu.blood` (its second half), `commands.blood` and `shader.blood`, `docs/guide/shaders.md` for where bindings go, and "Calling a driver without `std.Unsafe`" in `docs/guide/packages.md`. `blood-code` applies as well.

## How it is built

- **Driver objects stay inside,** each `linear`, kept in a table under `id.index()`. Nothing of the API is in a public signature.
- **C has one short function for each call,** no logic and no state but function pointers. A struct that points to others is put together there, on the stack.
- **The rules are checked already.** `Gpu.Hosted` turns away whatever breaks one, so don't check again. What the driver itself answers is never ignored: every result becomes a `GpuError`.
- **A half-finished start cleans up** with `errdefer`, and the layer frees everything when it ends, in the right order, after the card is done.
- **`submit` allocates nothing** once warm. A test with `@budget(max_heap_allocs: 0)` holds it.
- **The debug layer or validation** is on only when `main` asks for it, and then every message is a failure in the tests.
- **A software adapter** can be asked for: WARP, or Mesa. That is how CI runs it.

## Prove it

1. Draw offscreen, read back, compare with the value that arithmetic gives, not with a picture that the same code made.
2. Run it on this PC's card and on the software adapter. One short run at a time: the card is shared.
3. Run `examples/conformance` as soon as it is on `master`.
4. When backends differ, find out which one is wrong by the rule in `docs/guide/gpu.md`. Never widen a tolerance to make it pass.

A rule of the contract that an API can't keep goes to the coordinator, with the smallest case that shows it.
