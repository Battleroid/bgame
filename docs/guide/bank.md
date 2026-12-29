# Blood Bank

<https://bloodbank.console.so> lists public Blood packages and says whether each one works: <https://bloodbank.console.so/p/battleroid/bgame/index.html>.

- **"Works"** means: on Linux x86-64, with the newest Blood, `blood pkg add` succeeds in a new project and `blood check` finds nothing. It runs no test and no program.
- **When:** once a day at 20:17 UTC, for whatever is on `master`, or on the newest tag if there is one. A failure is looked at again after a week, or as soon as `master` moves.
- **It takes the newest Blood,** not our pin, so a release can break the label without a change here.
- `node tools/bank-check.mjs` does the same for every library at the last commit, in a few seconds. `--github` takes the pushed commit, as the site does. `BLOOD=… --newest` tries another Blood.
- How the site decides is in `indexer/check.mjs` and `indexer/rules.mjs` of `github.com/consolelabs/bloodbank`. When the script and the site disagree, start there.
