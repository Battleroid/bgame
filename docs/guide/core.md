# The core

## Numbers and world

`pkg/bgame/src/number/` is math, chance, noise, distances and shapes; `pkg/bgame/src/world/` is entities, particles, paths and events. All of it is pure, and nothing allocates after warm-up.

### What must not change

`golden_tests.blood` in both folders holds the results bit for bit: chance, noise, distances, turns, matrices, cameras, particles, entity slots, event order, and which of several equally short paths comes out. Worlds, replays and lockstep rest on them. If one fails, the change is wrong. A deliberate change of results is the owner's to decide.

- Sums keep their order, and nothing uses `fma`: both change the last bit.
- `PathFinder` picks the lowest cost, then the first in its open list, and the last entry moves into the gap. The heap follows that rule; `plain_path` in `path_tests.blood` is the rule itself.
- A new draw from an `Rng` that something else also uses shifts everything after it. Take a `fork`.

### What takes no memory

Everything a frame or a step calls. Each such function has a call under `@budget(max_heap_allocs: 0)`: in `memory_tests.blood` for `number/`, in the file's own tests for `world/`. A new function gets one too.

- **`[f(x) for x in xs]` always makes a `Vec`,** also from a fixed array. Where that isn't wanted: `let out: [f64; 16] = [0.0; 16]` and a loop.

### How to use it

- **A step:** `World.spawn` and `despawn`, then `Column.each`, `values_mut` or `retain`, and `Column.sweep(world)` for every column after the last `despawn`. A stale `Entity` finds nothing, even when its slot is used again.
- **Removing while iterating:** `Column.retain`. The compiler refuses it inside a loop over `entities()` or `values()`.
- **Paths:** keep one `PathFinder`. What `find` answers is good until its next search. Cells come from `NavGrid.cell`.
- **Events:** `Scheduler<T>` with an enum of the game for `T`, at `now.later(90)`, where `now` is the `Step` a session counts; pass the same `out` to `due` every step.
- **Culling:** `camera.frustum()`, then `sees(bounds.moved(matrix))`.
- **Many at once:** `Mat4.mul_each` for a skeleton, `Noise.fbm_each` for ground. Same bits as one by one.
- **Smooth turns:** `slerp` is even, `toward` is cheaper and good enough for small angles.
- **Always drawn:** `Aabb.ENDLESS` as bounds.
- `Camera.with_size` ignores a minimized window; `Mat4.perspective` refuses one.

### Fast versions

A file with a `// Kernel:` header is tuned, and names the plain version and the test that compares both. Measured with `blood bench` on a Ryzen 9 7950X3D, before and after:

| What | Plain | Fast |
|---|---|---|
| 64 matrix products | 0.29 µs | 0.13 µs |
| `fbm` with 5 octaves at 4096 points | 72 µs | 32 µs |
| 4096 particles, a step | 2.3 µs | 0.95 µs |
| 4096 particles, counting the living | 0.91 µs | 0.20 µs |
| a path across 64 x 64 cells, a quarter blocked | 202 µs | 31 µs |
| a step with 1000 events waiting and none due | 1.0 µs | 0.6 ns |

- **Never store a choice between a new number and the one already there** (`select(on, new, old)` into the same place). LLVM makes a masked store of it, which AMD runs so slowly that eight at once lost to one by one. Add `select(on, change, -0.0)` instead; adding -0 changes no number.
- Benches are in `bench_tests.blood`, so that they aren't part of what a game sees: `blood bench pkg/bgame/src/world`.
