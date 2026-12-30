#!/usr/bin/env bash
# Compares what bgame_linux declares of X11, xkbcommon, Vulkan, ALSA and the kernel with their real headers. Only this
# needs them (libxcb1-dev, x11proto-dev, libxkbcommon-dev, libxkbcommon-x11-dev, libvulkan-dev, libasound2-dev). Says
# which weren't there; with --all that is a failure.
set -euo pipefail
cd "$(dirname "$0")/.."
cc=${CC:-${BLOOD_CC:-cc}}
missing=0
check() { # FILE HEADER ...
  local file=$1; shift
  for h in "$@"; do
    if ! echo "#include <$h>" | "$cc" -fsyntax-only -xc - 2>/dev/null; then echo "not compared: $file, no <$h>"; missing=1; return; fi
  done
  "$cc" -fsyntax-only -Wall -Werror -Wno-unused-function -DBGAME_SYSTEM_HEADERS "$file"
  echo "the same: $file"
}
check proof/wire.c X11/Xproto.h X11/extensions/XI2proto.h X11/extensions/XKBproto.h X11/extensions/randrproto.h linux/input.h
check c/x11.c xcb/xcbext.h xkbcommon/xkbcommon-compose.h
[ -z "$(echo '#include <xkbcommon/xkbcommon-x11.h>' | "$cc" -fsyntax-only -xc - 2>&1)" ] || { echo "not compared: three functions of xkbcommon-x11.h"; missing=1; }
check c/linux.c xcb/xcb.h vulkan/vulkan_core.h
check c/alsa.c alsa/asoundlib.h
[ $missing = 0 ] || [ "${1:-}" != --all ]
