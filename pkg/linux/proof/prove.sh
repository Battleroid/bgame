#!/usr/bin/env bash
# Everything of bgame_linux that needs a screen, speakers or Vulkan, on ones that exist only in memory. Needs xvfb-run, a
# C compiler, libxcb, libxkbcommon-x11, libasound and, for the surface, a Vulkan driver that VK_DRIVER_FILES may name.
#
#     BLOOD=<path> bash pkg/linux/proof/prove.sh [window|sound|surface|headers ...]
#
# Without a name it does them all, beside each other.
set -euo pipefail
cd "$(dirname "$0")/../../.."
blood=${BLOOD:-$HOME/.local/blood-$(cat tools/blood-version)/blood}
cc=${CC:-${BLOOD_CC:-cc}}
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
# What a real server or thread answers may differ each time, so nothing is taken from an earlier run.
export BLOOD_NO_VERDICT_CACHE=1

# Each looks for a free number from its own on. From the same one, two that start together can land on one screen, which goes when the first of them ends.
# -noreset: when its last program leaves, a server otherwise starts over, and hangs up on whoever connects meanwhile.
screen() { local from=$1; shift; xvfb-run -n "$from" -a -s '-screen 0 1280x720x24 -noreset' "$@"; }

# The locale has accents that wait for the next letter.
window() { BGAME_OWN_SERVER=1 LC_ALL=en_US.UTF-8 screen 100 "$blood" --db "$folder/window" test --tag desktop --timeout 60; }
sound() {
  "$cc" -shared -fPIC -Wall -o "$folder/libspeaker.so" pkg/linux/proof/speaker.c /usr/lib/*/libasound.so.2
  sed "s|FOLDER|$folder|" pkg/linux/proof/asound.conf > "$folder/asound.conf"
  # One after the other: they share the card.
  BLOOD_JOBS=1 BGAME_SPEAKER=$folder ALSA_CONFIG_PATH=$folder/asound.conf "$blood" --db "$folder/sound" test --tag sound --timeout 60
}
# The program in examples/look, in a workspace of its own, for it isn't one of this repository's.
surface() {
  mkdir "$folder/ws"
  cp -r pkg package.lock pkg/linux/examples/look "$folder/ws/"
  sed 's|"examples/\*"|"look"|' workspace.blood > "$folder/ws/workspace.blood"
  (cd "$folder/ws" && "$blood" --db "$folder/look" build look.main -o "$folder/look.bin")
  screen 200 "$folder/look.bin" surface
  screen 300 "$folder/look.bin" tour
}
headers() { bash pkg/linux/proof/headers.sh; }

pids=()
for part in "${@:-window sound surface headers}"; do for one in $part; do $one > "$folder/$one.txt" 2>&1 & pids+=("$!:$one"); done; done
failed=0
for p in "${pids[@]}"; do
  if wait "${p%%:*}"; then echo "ok      ${p#*:}"; else echo "FAILED  ${p#*:}"; failed=1; fi
  cat "$folder/${p#*:}.txt"
done
exit $failed
