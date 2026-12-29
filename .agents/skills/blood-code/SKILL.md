---
name: blood-code
description: Write, change, test or debug Blood code in bgame. Use for any .blood file, package.blood, a Blood diagnostic, or a problem building.
---

# Blood in bgame

Blood is new and changes with every release, so don't write it from memory and don't guess syntax from Rust. The pinned version is in `tools/blood-version`.

## Before you write

1. Use the compiler of that version (`docs/guide/build-and-test.md`). If it is missing, stop and report.
2. Read the skill that came with it: `share/blood/skill/SKILL.md` in its folder, and `references/traps.md` beside it. Its "Write this / Not" table prevents most errors.
3. Look things up as you go: `blood guide <topic>`, and `blood map --sig '<pattern>'` for exact signatures. For native code read `blood guide ffi` and `docs/guide/packages.md`.

## What Blood is used for here

- **`linear`** for whatever has to be freed or ended, with `defer` and `errdefer` for the way out.
- **Types for states:** an operation takes the state it needs by `move` and returns the next one. An `enum` instead of two `bool`s that can contradict each other.
- **`fails { Error }`** with a variant for each cause, `?` to pass it on. Never a code, never a silent `catch`.
- **`service` and `layer`** at every border to the system, with a simulated layer.
- **`requires`** for what a caller must keep; `type X = u32 where …` for numbers with a range.
- **Views and `move`** instead of `.clone()`. A clone in a loop needs a reason.
- **`for`, `if … is`, comprehensions, `match`** instead of `loop` with a counter where they fit.

## The loop

1. Edit, then `blood test`. It only runs tests whose result can have changed.
2. Once at the end: `blood check`, `blood lint`, commit, `node tools/bank-check.mjs`.
3. Look at it running, if it does something one can see or hear.

## Traps found here

Add one line for each thing that cost you more than a few minutes: what you saw, then what fixed it.

- `needs std.Unsafe, which an external dependency may never hold`, only in `bank-check`: call through C instead (`docs/guide/packages.md`).
- `std.os.args()` needs `std.sys.Env` on `main` and `.Env` in the package's `caps`.
- A layer that borrows: `layer S.Name(d: view Dev): S`, not `view d: Dev`.
- `with_box { g => ... }` refused with `block_expand` when the block writes to a `mut` parameter: take the value with `std.hot.box_take` and put it back in a `defer`.
- `Rng.new(1).next()` refused: a `mut` receiver has to be a local or a field, never a call's result.
- `@budget(max_heap_allocs: 0)` traps at the allocation itself, also in a helper several calls down. Take a few steps first, so that vectors have their size.
- `region`, `move`, `linear`, `view` and `from` are taken; pick another name for a field.
- `m is not bound` after `if try f() is .Ok(m)`: write `if (try f()) is .Ok(m)`.
- `no method` on a type of your own: a `priv fn Type.name` is only seen in its own file. Between files, use a free `priv fn`.
- `@std.Json(raw)` wants a `str` with a default, not an `Option`.
- Several `blood test --fuzz` at once wait for each other: give each its own `--db FOLDER`.
- Only the body of `main` or of a test may `provide` a service that calls C. A helper has to have it in `needs`.
