#!/usr/bin/env bash
# Proves that Vulkan and OpenGL draw in software here, on a screen that exists only in memory. Needs the packages that
# .github/workflows/drawing.yml installs.
set -euo pipefail

vulkan=$(vulkaninfo --summary)
grep -E 'deviceName|apiVersion|driverInfo' <<< "$vulkan"
grep -q 'deviceName *= llvmpipe' <<< "$vulkan" || { echo '::error::Vulkan has no software driver'; exit 1; }

gl=$(xvfb-run -a glxinfo -B)
grep -E 'renderer string|core profile version' <<< "$gl"
grep -q 'OpenGL renderer string: llvmpipe' <<< "$gl" || { echo '::error::OpenGL has no software driver'; exit 1; }
grep -qE 'core profile version string: 4\.[5-9]' <<< "$gl" || { echo '::error::OpenGL is older than 4.5'; exit 1; }

# A window, a swapchain and 60 pictures.
timeout 60 xvfb-run -a -s '-screen 0 1280x720x24' vkcube --c 60
echo 'vkcube drew 60 pictures'
