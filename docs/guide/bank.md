# Blood Bank

<https://bloodbank.console.so> lists public Blood packages and says whether each one works: <https://bloodbank.console.so/p/battleroid/bgame/index.html>.

- **"Works"** means: on Linux x86-64, with the newest Blood, `blood pkg add` succeeds in a new project and `blood check` finds nothing. It runs no test and no program.
- **When:** once a day, planned for 20:17 UTC but often started three to seven hours later by GitHub, for whatever is on `master`, or on the newest tag if there is one. A failure is looked at again after a week, or as soon as `master` moves.
- **It takes the newest Blood,** not our pin, so a release can break the label without a change here.
- `node tools/bank-check.mjs` does the same for every library at the last commit, in a few seconds. `--github` takes the pushed commit, as the site does. `BLOOD=… --newest` tries another Blood.
- How the site decides is in `indexer/check.mjs`, `rules.mjs` and `manifest.mjs` of `github.com/consolelabs/bloodbank`. When the script and the site disagree, start there; the script names the commit it follows.

**Which packages it lists:** those without an `entry` and with a lower-case name that isn't one of Blood's own packages. It never looks into folders called `examples`, `tests`, `demo`, `lab`, `bench` and the like, so a program there doesn't count. With a program anywhere else, every library needs a `///` description and there may be at most 12 packages; otherwise 40.

**Where the script is stricter on purpose:**
- A library that the site would silently leave out is a failure.
- A program without an `entry` fails the check; the site drops it from its list.
- It looks at the last commit. The site shows the newest version tag as long as that works, so a broken `master` only shows with the next tag. `--github` does as the site does.

**Packages that need each other:** `bgame_windows` depends on `bgame` in the same repository. Blood refuses such a dependency from a `file://` address, so the script sets `BLOOD_PKG_ALLOW_LOCAL=1`, except with `--github`. Run that one after a push that adds or moves a package.

**A capability that a package uses but doesn't declare:** the site grants it and says "Works". So does the script, with a line that says so. Declare it.

The site also checks in a sandbox without a network and a home folder; the script only sets `BLOOD_OFFLINE`. And it reads a `package.blood` in the usual shape, one field after the other with its value on the same line.
