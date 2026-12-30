// node pkg/windows/src/d3d12/fixtures/make.mjs
// Writes `pkg/windows/src/d3d12/shaders_tests.blood`: the shaders in this folder as DXIL, each with a function that makes
// it. Needs what `tools/shaders/build.mjs` needs.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const list = JSON.parse(readFileSync(join(here, 'shaders.json'), 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'bgame-d3d12-'));
const FORMATS = { rgba8unorm: '.Rgba8Unorm', r32uint: '.R32Uint' };
const SAMPLES = { float: '.Float', depth: '.Depth', uint: '.Uint' };
const dimension = (b) => (b.dimension === '2d-array' ? '.D2Array' : '.D2');
const known = (table, key) => table[key] ?? (() => { throw new Error(`make.mjs doesn't know ${key}`); })();
const kind = (b) => ({
  uniform: () => '.Uniform(false)',
  storage: () => (b.access === 'read' ? '.ReadStorage' : '.Storage'),
  texture: () => `.Texture { sample: ${known(SAMPLES, b.sample)}, dimension: ${dimension(b)} }`,
  rayScene: () => '.RayScene',
  sampler: () => `.Sampler(${b.comparison ? '.Comparison' : '.Filtering'})`,
  storageTexture: () => `.StorageTexture { format: ${known(FORMATS, b.format)}, dimension: ${dimension(b)} }`,
})[b.kind]();
const places = (all) => (all ?? []).map((p) => `bgame.ShaderLocation { location: ${p.location}, uint: ${/u32/.test(p.type)} }`).join(', ');

const out = [`/// Made by \`fixtures/make.mjs\` from the WGSL beside it. Don't edit.`, 'namespace bgame_windows.d3d12', ''];
try {
  execFileSync(process.execPath, [resolve(here, '../../../../../tools/shaders/build.mjs'), '--formats', 'dxil', '--out', work, join(here, 'shaders.json')], { stdio: 'inherit' });
  for (const name of list.shaders.map((s) => s.file.replace(/\.wgsl$/, ''))) {
    const map = JSON.parse(readFileSync(join(work, `${name}.json`), 'utf8'));
    for (const e of map.entries) out.push(`priv const ${`${name}_${e.id}`.toUpperCase()}: str = "${readFileSync(join(work, e.files.dxil)).toString('base64')}"`);
    out.push('', `priv fn shader_${name}() -> bgame.Shader needs { bgame.Gpu } {`);
    for (const e of map.entries) out.push(`    let ${e.id}_code = from_base64(${`${name}_${e.id}`.toUpperCase()})`);
    out.push('    must(try bgame.Gpu.create_shader(bgame.ShaderDesc {', '        entries: [');
    for (const e of map.entries) {
      const more = [e.firstVertex || e.firstInstance ? 'reads_first: true' : '', e.inputs?.length ? `inputs: [${places(e.inputs)}]` : '', e.outputs?.length ? `outputs: [${places(e.outputs)}]` : '',
        e.workgroup ? `workgroup: [${e.workgroup.join(', ')}]` : '', `uses: [${e.bindings.join(', ')}]`, `dxil: ${e.id}_code`].filter(Boolean);
      out.push(`            bgame.ShaderEntry { name: "${e.id}", stage: .${e.stage[0].toUpperCase()}${e.stage.slice(1)}, ${more.join(', ')} }`);
    }
    out.push('        ]', '        slots: [');
    for (const b of map.bindings) {
      out.push(`            bgame.BindingSlot { group: ${b.group}, binding: ${b.binding}, kind: ${kind(b)}, min_size: ${b.size ?? 0}, d3d12_register: ${b.d3d12.index}, d3d12_space: ${b.d3d12.space}, d3d11_register: 0, gl_unit: 0 }`);
    }
    out.push('        ]', '    }))', '}', '');
  }
} finally { rmSync(work, { recursive: true, force: true }); }
writeFileSync(join(here, '../shaders_tests.blood'), out.join('\n'));
