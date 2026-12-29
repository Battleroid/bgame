// Shows that the cases can fail: spoils one shader at a time, runs all cases with it, and looks whether exactly those that
// should notice do. Needs a backend that draws.
//
// With `software` several run at once, and on a card one after the other.
//
//   node examples/conformance/prove.mjs <built program> <backend> [software] [--formats spv,dxil,dxbc,glsl]
//
// The unspoiled shaders have to be in build/shaders/conformance. Ends with 1 when a mistake stays unseen.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const good = join(root, 'build/shaders/conformance');

// In place of what stands there: this option of the list is left out.
const WITHOUT = Symbol('without');
// File, what stands there once, what stands there instead, and every case that has to fail.
const MISTAKES = [
  ['arguments', 'words[1] = 1u', 'words[1] = 0u', 'draw.from_compute'],
  ['arguments', 'words[6] = 18u', 'words[6] = 12u', 'draw.from_compute'],
  ['arguments', 'words[9] = 2u', 'words[9] = 1u', 'compute.indirect'],
  ['attributes', 'number = h_four;', 'number = h_four.yxzw;', 'draw.vertex_formats'],
  ['attributes', 'number = n_two;', 'number = n_two + 0.01;', 'draw.vertex_formats'],
  ['attributes', 'whole = b_four;', 'whole = b_four + 1u;', 'draw.vertex_formats'],
  ['count', 'vec4u(vertex / 6, instance, 7, 1)', 'vec4u(vertex / 6, instance + 1, 7, 1)', 'draw.count draw.indexed_count target.formats'],
  ['count', 'cell.w, 1)', 'cell.z, 1)', 'draw.indexed_count draw.instances'],
  ['depth', 'vec4f(textureLoad(depth, vec2i(at.xy), 0), 0.0, 0.0, 1.0)', 'vec4f(textureLoad(depth, vec2i(at.xy), 0) + 0.001, 0.0, 0.0, 1.0)', 'depth.bias depth.clear depth.compare depth.only depth.read_only depth.write depth.zeros'],
  ['depth', 'look.shift, look.layer, look.compare', 'look.shift, 0u, look.compare', 'depth.layers'],
  ['depth', 'vec4f(textureSampleCompareLevel(depth, how, at.xy * look.scale + look.shift, look.compare), 0.0', 'vec4f(1.0 - textureSampleCompareLevel(depth, how, at.xy * look.scale + look.shift, look.compare), 0.0', 'depth.compared depth.smooth'],
  ['groups', 'return second_too.color;', 'return second.color;', 'bind.groups'],
  ['groups', 'return third[1];', 'return third[0];', 'bind.groups'],
  ['hash', 'n * 12.9898 + 4.1414', 'n * 12.9898 + 4.1415', 'compute.rounding'],
  ['hash', 'fract(wave * 43758.5453)', 'fract(wave * 43758.55)', 'compute.rounding'],
  ['hash', WITHOUT, 'noContraction', 'compute.rounding'],
  ['hash', 'n * 0.1 * 0.3 * 0.7', 'n * (0.1 * 0.3 * 0.7)', 'compute.rounding'],
  ['own', 'array<u32, 4>(5u, 5u, 5u, 5u)', 'array<u32, 4>(5u, 5u, 6u, 5u)', 'compute.own'],
  ['own', '= n * 16u + i;', '= n * 16u + i + 1u;', 'compute.own'],
  ['own', 'before += place.far', 'before += place.far + 1u', 'compute.own'],
  ['load', 'load.layer, load.level);', 'load.layer, 0);', 'load.outside load.views'],
  ['load', 'textureLoad(numbers, vec2i(at.xy) + load.shift, load.level);', 'textureLoad(numbers, vec2i(at.yx) + load.shift, load.level);', 'load.formats'],
  ['load', 'textureLoad(numbers, vec2i(at.xy) + load.shift, 0);', 'textureLoad(numbers, max(vec2i(at.xy) + load.shift, vec2i(0)), 0);', 'load.outside_formats'],
  ['load', 'textureLoad(picture, vec2i(at.xy) + load.shift, 0).rgb', 'textureLoad(picture, vec2i(at.xy) + load.shift, 0).rrr', 'load.outside_formats'],
  ['load', 'textureLoad(layers, vec2i(at.xy) + load.shift, load.layer, 0)', 'textureLoad(layers, vec2i(at.xy) + load.shift, max(load.layer, 0), 0)', 'load.outside'],
  ['load', 'textureLoad(depth, vec2i(at.xy) + load.shift, load.level)', 'textureLoad(depth, vec2i(at.xy) + load.shift, max(load.level, 0))', 'load.outside_depth'],
  ['load', 'textureLoad(depth, vec2i(at.xy) + load.shift, 0)', 'textureLoad(depth, abs(vec2i(at.xy) + load.shift), 0)', 'load.outside_depth'],
  ['load', 'f32(textureNumLayers(layers))', 'f32(textureNumLayers(layers)) + 1.0', 'load.views'],
  ['look', 'look.level + floor(at.x)', 'look.level + 0.1 + floor(at.x)', 'sampler.filter sampler.mips'],
  ['look', 'textureSample(picture, how, at.xy', 'textureSample(picture, how, at.xy * 1.9', 'sampler.by_itself sampler.slanted'],
  ['looks', 'vec2u(id.x, 1u), 0)', 'vec2u(id.x, 1u), 0) * 2.0', 'store.then_look'],
  ['looks', 'place, 2, 0.0', 'place, 1, 0.0', 'store.then_look'],
  ['looks', '3.0, 4.0', '3.0, 5.0', 'store.then_look'],
  ['most_compute', 'vec4u(r_d[id.x] * 5u)', 'vec4u(r_c[id.x] * 5u)', 'bind.most_compute'],
  ['most_dynamic', 'return h;', 'return g;', 'bind.most_dynamic'],
  ['most_fragment', 'return u_l;', 'return u_k;', 'bind.most_fragment'],
  ['most_fragment', '(t_p, s_p,', '(t_o, s_p,', 'bind.most_fragment'],
  ['most_fragment', '(t_p, s_p,', '(t_p, s_o,', 'bind.most_fragment'],
  ['rays', 'ask.start, ask.way)', 'ask.start, -ask.way)', 'rays.against_walk rays.instances rays.many rays.order rays.rebuild rays.refit rays.triangle'],
  ['rays', 'ask.least, ', '0.0, ', 'rays.triangle'],
  ['rays', 'hit.barycentrics', 'hit.barycentrics.yx', 'rays.triangle'],
  ['rays', 'ask.mask', '0xffu', 'rays.instances'],
  ['rays', 'hit.instance_custom_data', 'hit.instance_index', 'rays.instances'],
  ['rays', 'u32(hit.front_face)', 'u32(!hit.front_face)', 'rays.instances'],
  ['rays', 'hit.world_to_object *', 'hit.object_to_world *', 'rays.instances'],
  ['rays', 'corners[id.x] +=', 'corners[id.x] -=', 'rays.order'],
  ['rays', '1u << i', '1u << (i ^ 1u)', 'rays.many'],
  ['rays', 'ask.level)', '0)', 'rays.many'],
  ['rects', 'return seen.at;', 'return seen.at + vec4f(0.0, 0.0, 0.01, 0.0);', 'draw.place'],
  ['rects', 'vec4f(0.0, 1.0, 0.0, 1.0), front)', 'vec4f(0.0, 1.0, 0.0, 1.0), !front)', 'draw.cull'],
  ['rects', 'Two(seen.color, seen.color)', 'Two(seen.color, seen.color.yxzw)', 'blend.over'],
  ['shape', 'here.x + 10u * here.y', 'here.x + 11u * here.y', 'compute.shape pipeline.many'],
  ['shape', 'workgroupBarrier();\n    if (here == 0u)', 'workgroupBarrier();\n    if (here == 1u && id.x > 8u)', 'compute.shape pipeline.many'],
  ['steps', '+ step.plus + id.x;', '+ step.plus;', 'compute.indirect compute.order submit.order'],
  ['steps', 'data[1] = arrayLength(&from_);', 'data[1] = arrayLength(&from_) + 1u;', 'compute.lengths'],
  ['store', 'vec2f(id.xy), -0.5', 'vec2f(id.xy), 0.5', 'store.formats'],
  ['store', 'f32(id.z) / 255.0, 1.0', 'f32(id.z + 1u) / 255.0, 1.0', 'store.views'],
  ['targets', 'color(7.0)', 'color(6.0)', 'target.many'],
  ['vertex_reads', '+ plus ', '', 'bind.vertex'],
];

const args = process.argv.slice(2);
const at = args.indexOf('--formats');
const formats = at < 0 ? 'spv,dxil,dxbc,glsl' : args.splice(at, 2)[1];
const [program, ...backend] = args;
// Which of the formats this backend takes. A shader that has no code for it can't be spoiled there.
const own = { vulkan: 'spv', d3d12: 'dxil', d3d11: 'dxbc', opengl: 'glsl' }[backend[0]];
const list = JSON.parse(readFileSync(join(here, 'shaders/shaders.json'), 'utf8')).shaders;
const mistakes = MISTAKES.filter(([file]) => list.some((s) => s.file === `${file}.wgsl` && (!s.formats || s.formats.includes(own))));
if (!program || !backend.length || !formats) {
  console.error('node examples/conformance/prove.mjs <built program> <backend> [software] [--formats spv,dxil,dxbc,glsl]');
  process.exit(64);
}

const run = (file, args) => new Promise((done) => {
  execFile(file, args, { cwd: root, maxBuffer: 1 << 26, timeout: 60_000 }, (error, out, err) => done({ code: error ? error.code ?? 'killed' : 0, out, err }));
});

// The cases that failed. A program that didn't get to its last line has proven nothing.
async function failures(shaders) {
  const { code, out, err } = await run(resolve(program), [...backend, '--shaders', shaders]);
  if (!/^\d+ cases, \d+ failed/m.test(out)) throw new Error(`the program ended with ${code}: ${err || out}`);
  return [...new Set([...out.matchAll(/^FAILED {2}(\S+):/gm)].map((m) => m[1]))].sort();
}

async function prove([file, from, to, expected], folder) {
  const text = readFileSync(join(here, `shaders/${file}.wgsl`), 'utf8').replaceAll('\r\n', '\n');
  if (from !== WITHOUT && text.split(from).length !== 2) throw new Error(`"${from}" has to stand once in ${file}.wgsl`);
  cpSync(good, folder, { recursive: true });
  writeFileSync(join(folder, `${file}.wgsl`), from === WITHOUT ? text : text.replace(from, () => to));
  // With all that the list says about it, and as often as it stands there.
  const source = join(folder, 'spoiled.list.json');
  writeFileSync(source, JSON.stringify({ shaders: list.filter((s) => s.file === `${file}.wgsl`).map((s) => (from === WITHOUT ? { ...s, [to]: undefined } : s)) }));
  const built = await run(process.execPath, [join(root, 'tools/shaders/build.mjs'), '--out', folder, '--formats', formats, '--jobs', '2', source]);
  if (built.code) throw new Error(`the spoiled shader doesn't build: ${built.err || built.out}`);
  const noticed = (await failures(folder)).join(' ');
  return { fine: noticed === expected && noticed !== '', noticed };
}

const work = mkdtempSync(join(tmpdir(), 'conformance-'));
let bad = 0;
try {
  const before = await failures(good);
  if (before.length) throw new Error(`these fail without a mistake: ${before.join(' ')}`);
  let next = 0;
  await Promise.all(Array.from({ length: backend.includes('software') ? Math.min(6, availableParallelism()) : 1 }, async () => {
    while (next < mistakes.length) {
      const n = next++;
      const [file, from, to, expected] = mistakes[n];
      const what = from === WITHOUT ? `${file}: without ${to}` : `${file}: ${from.replaceAll('\n', ' ')} -> ${to.replaceAll('\n', ' ')}`;
      try {
        const { fine, noticed } = await prove(mistakes[n], join(work, `${n}`));
        console.log(`${fine ? 'seen  ' : 'WRONG '}  ${what}: ${noticed || 'nobody noticed'}${fine ? '' : `, wanted ${expected}`}`);
        if (!fine) bad++;
      } catch (error) {
        bad++;
        console.log(`WRONG   ${what}: ${error.message}`);
      }
    }
  }));
  if (mistakes.length < MISTAKES.length) console.log(`${MISTAKES.length - mistakes.length} mistakes are in shaders that have no code for ${backend[0]}`);
  console.log(`${mistakes.length} mistakes, ${bad} not seen as they should be`);
} catch (error) {
  bad++;
  console.error(error.message);
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(bad ? 1 : 0);
