// What `spirv-opt` does to naga's SPIR-V, and where it is found. Why these passes: docs/guide/shaders.md, "Faster SPIR-V".
import { existsSync, readdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/** The passes of `spirv-opt -O` in SPIRV-Tools 2026.5, in their order, without `merge-return`, `inline-entry-points-exhaustive` and `combine-access-chains`.
 * They are written out here so that another version doesn't choose others. `spirv-opt --help` lists those of `-O`. */
const PASSES = [
  'wrap-opkill', 'eliminate-dead-branches', 'eliminate-dead-functions', 'eliminate-dead-code-aggressive', 'private-to-local',
  'eliminate-local-single-block', 'eliminate-local-single-store', 'eliminate-dead-code-aggressive', 'scalar-replacement=0', 'convert-local-access-chains',
  'eliminate-local-single-block', 'eliminate-local-single-store', 'eliminate-dead-code-aggressive', 'ssa-rewrite', 'eliminate-dead-code-aggressive',
  'ccp', 'eliminate-dead-code-aggressive', 'loop-unroll', 'eliminate-dead-branches', 'redundancy-elimination', 'simplify-instructions',
  'scalar-replacement=0', 'convert-local-access-chains', 'eliminate-local-single-block', 'eliminate-local-single-store', 'eliminate-dead-code-aggressive',
  'ssa-rewrite', 'eliminate-dead-code-aggressive', 'vector-dce', 'eliminate-dead-inserts', 'eliminate-dead-branches', 'simplify-instructions', 'if-conversion',
  'copy-propagate-arrays', 'reduce-load-size', 'eliminate-dead-code-aggressive', 'merge-blocks', 'redundancy-elimination', 'eliminate-dead-branches',
  'merge-blocks', 'simplify-instructions',
];
/** `merge-return` comes behind the first `eliminate-dead-branches`, which it needs, as in `-O`. */
const MERGED = PASSES.toSpliced(2, 0, 'merge-return');

/** The arguments for an entry point of this stage, without the files. `null`: naga's code stays as it is. `merge`: with
 * `merge-return` in a compute shader, too. */
export function passesFor(stage, merge = false) {
  if (stage === 'vertex') return null;
  return ['--target-env=vulkan1.1', '--preserve-bindings', '--preserve-interface', ...(merge || stage === 'fragment' ? MERGED : PASSES).map((p) => `--${p}`)];
}

/** A program of SPIRV-Tools: that of the Vulkan SDK in `VULKAN_SDK`, of the newest one in its usual place on Windows, or the one in `PATH`. */
export function spirvTool(name) {
  const file = process.platform === 'win32' ? `${name}.exe` : name, sdks = 'C:/VulkanSDK';
  const usual = process.platform === 'win32' && existsSync(sdks) ? readdirSync(sdks).filter((v) => /^\d/.test(v)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map((v) => join(sdks, v)) : [];
  const folders = [...[process.env.VULKAN_SDK, ...usual].filter(Boolean).flatMap((s) => [join(s, 'Bin'), join(s, 'bin')]), ...(process.env.PATH ?? '').split(delimiter).filter(Boolean)];
  return folders.map((f) => join(f, file)).find(existsSync);
}
