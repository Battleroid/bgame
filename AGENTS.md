# bgame

A native game framework in Blood that talks straight to the graphics drivers: Vulkan, D3D12, D3D11 and OpenGL, with no SDL, GLFW, Dawn or wgpu between. One pure core, and a package for each system. The first game on it is in a private repository of its own.

The owner: "i want this to make use of blood's advantages full send, no slop work, no laziness".

## Topic guides

Read what covers the area you touch before you start. This file is only the index.

| Path | Read it when |
|---|---|
| `docs/plans/first-milestone.md` | always: what is being built, in which order, and the standard it is held to |
| `docs/contracts.md` | always: units, conventions between packages, who owns which folder |
| `docs/guide/packages.md` | anything in a `package.blood`, native code, or a new package |
| `docs/guide/bank.md` | the label on Blood Bank, or a failing `bank-check` |
| `docs/guide/gpu.md` | the graphics contract: using it, or writing a backend |
| `docs/guide/conformance.md` | proving a graphics backend, or a case that every backend has to pass |
| `docs/guide/windows.md` | the window, input and clock on Windows |
| `docs/guide/windows-audio.md` | sound and the microphone on Windows |
| `docs/guide/linux.md` | `pkg/linux/`: X11, gamepads, ALSA, the clock, and proving them without a screen or a card |
| `docs/guide/vulkan.md`, `d3d12.md`, `d3d11.md`, `opengl.md` | that backend, or its API behaving oddly |
| `docs/guide/core.md` | `pkg/bgame/src/number/`, `pkg/bgame/src/world/`: math, chance, noise, entities, particles, paths |
| `docs/guide/shaders.md` | any shader, or how a backend finds its bindings |
| `docs/guide/assets.md` | models, animation, pictures, sound, settings: anything in `pkg/bgame/src/assets/` |
| `docs/guide/text.md` | letters: fonts, atlases, lines of text, what a browser's canvas does differently |
| `docs/guide/build-and-test.md` | building, running, testing, tools and their versions |
| `docs/guide/network.md` | `pkg/bgame/src/net/`, replays, or a game that several play |
| `docs/guide/ci.md` | anything in `.github/`, a red check, tests for one system or a graphics card |

- **Growth rule:** new detail goes into a topic guide in `docs/guide/`, started by the session that owns the area and added to the table above. This file gets at most a one-line pointer. Keep guides short: what someone needs to change the thing, nothing else.

## Skills

The real skills are in `.agents/skills/<name>/SKILL.md`: plain Markdown that names no assistant or vendor-only tool as a requirement, so any agent can follow it. An assistant that looks elsewhere gets a thin entry that points there (`.claude/skills/<name>/SKILL.md`). Add, rename or remove both together, and never put instructions in the thin entry.

| Skill | Use it for |
|---|---|
| `blood-code` | any `.blood` file, or a problem building |
| `gpu-backend` | a layer for `GpuDriver`: Vulkan, D3D12, D3D11, OpenGL |

## Rules

- **Every library passes Blood Bank's check,** on Linux, as a downloaded package: `node tools/bank-check.mjs`. So no library may hold `std.Unsafe` (`docs/guide/packages.md`).
- **The core is pure:** no native code, `caps: []`, no file, clock or network. Whoever needs those passes the result in.
- **Wrong use shouldn't compile.** What has to be freed is `linear`. States are types. Failures are typed and named in `fails`, never a number. No bare `u64` in a public signature.
- **Nothing allocates in a frame, a step or an audio block** after warm-up, and a test with `@budget(max_heap_allocs: 0)` holds it.
- **C only calls the system.** One short function for one call, no logic, no state but the table of function pointers. Everything else is Blood.
- **The same seed and input give the same result** on every system. No clock and no other source of chance in the core.
- **No stubs, no "for now", no ignored error.** What isn't done is in `TODO.md`, not in the code. `bgame_macos` is the one exception, and says so when it runs.
- **Speed is measured:** no claim and no `simd` without numbers from `blood bench` or `blood profile`.
- **Nothing is reported as working that nobody ran.** Say what you ran and what you couldn't.
- Blood's version is pinned in `tools/blood-version` and `workspace.blood`. Never upgrade it as part of other work.
- This repository is **public**. Nothing of the game, its assets or anything bought ever goes in, in no commit and no picture.
- Other projects on this PC are read only.
- American English everywhere.
- If antivirus blocks a tool or build, stop and report. Never add an exclusion or restore a file to get past it.

## Testing

- `blood test` while you work. Before a commit `blood check`, `blood lint`, `blood test`, then `node tools/bank-check.mjs`, which looks at the commit.
- Parsers and everything that reads bytes from outside: property tests and `--fuzz`.
- What is drawn is proven on every backend that draws it, by reading the picture back.
- What must not compile has a test that it doesn't.
- Slow runs are split and run beside each other.

## Coordinator and sessions

Work runs from a coordinator session that does only quick, small things itself and hands everything else to subsessions.

- **As much at once as possible,** up to eight sessions. When one ends, the next track that is ready starts.
- **Starting a subsession:** one task per session, each in its own worktree and branch cut from `master`. The title starts with its purpose: `feat:`, `fix:`, `chore:`, `spike:`. The brief quotes the owner's own words, says what done looks like, and names running sessions whose files overlap.
- **Ownership:** `docs/contracts.md` says who owns which folder. To change a file you don't own, a contract, or a manifest at the root, ask through the coordinator, who changes it once for all.
- **Finishing, for a session:** merge `master` into your branch, run the tests, commit, and report the hash, what works, what is open, and the paths of captures. Then stop. **A session never merges into `master` and never pushes.**
- **Review:** a second session gets the diff without the author's conclusions. What it finds is fixed before the merge.
- **Merging, for the coordinator:** push the branch, open a pull request so that CI runs, with pictures if something visible changed (hosted on the `pr-media` branch), and merge when it is green. Never with force.
- **For the owner to decide:** scope, public contracts, anything in the game's own repository, licenses, spending, failed gates, and how things look and feel. The coordinator decides the rest and writes the reason into the commit.
- **Cleanup:** the coordinator archives a session without asking when its work is merged, its branch has nothing `master` lacks and its worktree nothing uncommitted.
- **Git:** plain `git commit`; never write the author's name or email into a command. Stage explicit paths. Never rewrite `master`, never use a bare `git stash`. If a permission prompt or check blocks something, stop and report; never loosen permissions.
- **The graphics card is shared** with other projects: one short run at a time from each session.

## Keeping notes fresh

Every fact has one home, and nothing is written down that Git or the session list already knows.

| What | Where |
|---|---|
| how it works, decisions, numbers | the topic guide, or a comment at the code |
| work nobody has finished | `TODO.md` |
| what is running, and who owns it | the session list |
| what was done, when, by whom | `git log` |

- **A to-do item** is one bullet: `**<prefix>: <title>**`, the owner's words if there are any, where to start. No dates, status, hashes or Done list.
- **Changed how something works?** Correct its guide in the same commit. Replace the old line, never add "now" or "update" beside it.
