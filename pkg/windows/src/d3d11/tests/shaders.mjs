// Turns the .wgsl beside it into shaders_tests.blood: `node pkg/windows/src/d3d11/tests/shaders.mjs`, after a change to one of them.
// The bytes are kept, so that the tests need neither naga nor fxc.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const here = import.meta.dirname, root = resolve(here, '../../../../..');
const sources = readdirSync(here).filter((f) => f.endsWith('.wgsl')).sort();
const folder = mkdtempSync(join(tmpdir(), 'bgame-d3d11-'));
const upper = (s) => s[0].toUpperCase() + s.slice(1);
/** `rgba32uint` as `Rgba32Uint`. */
const format = (s) => upper(s).replace(/(uint|unorm|float)/, (part) => upper(part)).replace('-srgb', 'Srgb');
const flag = (name, on) => (on ? `, ${name}: true` : '');

function kind(b) {
  const dimension = b.dimension === '2d-array' ? '.D2Array' : '.D2';
  switch (b.kind) {
    case 'uniform': return '.Uniform(false)';
    case 'storage': return b.access === 'read' ? '.ReadStorage' : '.Storage';
    case 'texture': return `.Texture { sample: .${upper(b.sample)}, dimension: ${dimension} }`;
    case 'storageTexture': return `.StorageTexture { format: .${format(b.format)}, dimension: ${dimension} }`;
    case 'sampler': return `.Sampler(${b.comparison ? '.Comparison' : '.Filtering'})`;
    default: throw new Error(`unknown kind ${b.kind}`);
  }
}
const locations = (list) => list.map((l) => `bgame.ShaderLocation { location: ${l.location}${flag('uint', l.type.includes('u32'))} }`).join(', ');

try {
  execFileSync('node', [join(root, 'tools/shaders/build.mjs'), '--out', folder, '--formats', 'dxbc', ...sources.map((f) => join(here, f))]);
  const consts = [], makers = [];
  for (const source of sources) {
    const name = source.replace('.wgsl', ''), map = JSON.parse(readFileSync(join(folder, `${name}.json`), 'utf8'));
    const entries = map.entries.map((e) => {
      const bytes = [...readFileSync(join(folder, e.files.dxbc))], id = `${name}_${e.id}`.toUpperCase();
      const lines = [];
      for (let i = 0; i < bytes.length; i += 40) lines.push(`    ${bytes.slice(i, i + 40).join(', ')},`);
      consts.push(`priv const ${id}: [u8; ${bytes.length}] = [\n${lines.join('\n')}\n]`);
      return `            bgame.ShaderEntry { name: "${e.id}", stage: .${upper(e.stage)}${flag('reads_first', e.firstVertex || e.firstInstance)}, `
        + `inputs: [${locations(e.inputs ?? [])}], outputs: [${locations(e.outputs ?? [])}], uses: [${e.bindings.join(', ')}], dxbc: ${id} }`;
    });
    const slots = map.bindings.map((b) => `            bgame.BindingSlot { group: ${b.group}, binding: ${b.binding}, kind: ${kind(b)}, min_size: ${b.size ?? 0}, `
      + `d3d12_register: 0, d3d12_space: 0, d3d11_register: ${b.d3d11.slot}, gl_unit: 0 }`);
    makers.push(`priv fn ${name}_shader() -> bgame.Shader needs { bgame.Gpu } {\n    must(try bgame.Gpu.create_shader(bgame.ShaderDesc {\n`
      + `        entries: [\n${entries.join('\n')}\n        ]\n        slots: [${slots.length ? `\n${slots.join('\n')}\n        ` : ''}]\n    }))\n}`);
  }
  writeFileSync(join(here, 'shaders_tests.blood'), `/// Made by shaders.mjs from the .wgsl files beside it. Don't edit.\nnamespace bgame_windows.d3d11\n\n${[...makers, ...consts].join('\n\n')}\n`);
} finally { rmSync(folder, { recursive: true, force: true }); }
