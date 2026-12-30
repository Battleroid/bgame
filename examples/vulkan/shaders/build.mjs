// node examples/vulkan/shaders/build.mjs
// Makes `src/shaders.blood` from the `.wgsl` beside this script, by way of tools/shaders. Run it after a change to one.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, '../../..');
const names = ['draw', 'count', 'look'];
const FORMATS = { rgba8unorm: 'Rgba8Unorm' };
const DIMENSIONS = { '2d': 'D2', '2d-array': 'D2Array' };

function kind(b) {
  const dimension = DIMENSIONS[b.dimension];
  switch (b.kind) {
    case 'uniform': return '.Uniform(false)';
    case 'storage': return b.access === 'read' ? '.ReadStorage' : '.Storage';
    case 'texture': return `.Texture { sample: .${b.sample[0].toUpperCase()}${b.sample.slice(1)}, dimension: .${dimension} }`;
    case 'storageTexture': return `.StorageTexture { format: .${FORMATS[b.format]}, dimension: .${dimension} }`;
    case 'rayScene': return '.RayScene';
    case 'sampler': return `.Sampler(.${b.comparison ? 'Comparison' : 'Filtering'})`;
    default: throw new Error(`no word for ${b.kind}`);
  }
}
const places = (list) => `[${(list ?? []).map((l) => `bgame.ShaderLocation { location: ${l.location}, uint: ${/u32|vec\du/.test(l.type)} }`).join(', ')}]`;

const out = mkdtempSync(join(tmpdir(), 'bgame-vulkan-'));
try {
  execFileSync('node', [join(ROOT, 'tools/shaders/build.mjs'), '--formats', 'spv', '--out', out, ...names.map((n) => join(HERE, `${n}.wgsl`))], { stdio: 'inherit' });
  let text = '/// Made by `shaders/build.mjs`. Change the `.wgsl` files, not this.\nnamespace bgame_vulkan_tests\n';
  for (const name of names) {
    const j = JSON.parse(readFileSync(join(out, `${name}.json`), 'utf8'));
    const codes = j.entries.map((e, i) => `    let code_${i} = unhex("${readFileSync(join(out, e.files.spv)).toString('hex')}")`);
    const slots = j.bindings.map((b) => `        bgame.BindingSlot { group: ${b.group}, binding: ${b.binding}, kind: ${kind(b)}, min_size: ${b.size ?? 0}, d3d12_register: 0, d3d12_space: 0, d3d11_register: 0, gl_unit: 0 },`);
    const entries = j.entries.map((e, i) => `        bgame.ShaderEntry { name: "${e.id}", spirv_name: "${e.name}", stage: .${e.stage[0].toUpperCase()}${e.stage.slice(1)}, inputs: ${places(e.inputs)}, outputs: ${places(e.outputs)}, uses: [${e.bindings.join(', ')}], spirv: code_${i} },`);
    text += `\npub fn ${name}_shader() -> bgame.Shader needs { bgame.Gpu } fails { bgame.GpuError } {\n${codes.join('\n')}\n    let slots: [bgame.BindingSlot; ${slots.length}] = [\n${slots.join('\n')}\n    ]\n    let entries: [bgame.ShaderEntry; ${entries.length}] = [\n${entries.join('\n')}\n    ]\n    bgame.Gpu.create_shader(bgame.ShaderDesc { entries, slots })?\n}\n`;
  }
  writeFileSync(join(HERE, '../src/shaders.blood'), text);
} finally { rmSync(out, { recursive: true, force: true }); }
