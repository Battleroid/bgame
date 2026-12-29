// node --test tools/shaders/build.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const tool = fileURLToPath(new URL('./build.mjs', import.meta.url)), folder = mkdtempSync(join(tmpdir(), 'bgame-shader-test-')), formats = process.platform === 'win32' ? 'spv,dxil,dxbc,glsl' : 'spv,glsl';
after(() => rmSync(folder, { recursive: true, force: true }));
let count = 0;
/** Builds these files, and gives what came out. */
function build(files, first, ...more) {
  const own = mkdtempSync(join(folder, 'in-')), out = join(folder, `out-${count++}`);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(own, name), typeof text === 'string' ? text : JSON.stringify(text));
  const r = spawnSync(process.execPath, [tool, '--out', out, '--formats', formats, '--keep', '--no-cache', ...more, join(own, first)], { encoding: 'utf8' });
  return { ...r, own, out, map: (name) => JSON.parse(readFileSync(join(out, `${name}.json`), 'utf8')), text: (name) => readFileSync(join(out, name), 'utf8') };
}
const works = (r) => { assert.equal(r.status, 0, r.stderr); return r; };

const MESH = `struct View { matrix: mat4x4f, eye: vec3f, time: f32 }
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(3) var<storage, read> places: array<mat4x4f>;
@group(1) @binding(0) var color: texture_2d<f32>;
@group(1) @binding(1) var linear: sampler;
@group(1) @binding(2) var shadows: texture_depth_2d_array;
@group(1) @binding(5) var compare: sampler_comparison;
struct Out { @builtin(position) clip: vec4f, @location(0) uv: vec2f }
@vertex fn place(@location(0) at: vec3f, @builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Out {
  var p = vec3f(0);
  p[i % 3u] = 1;
  return Out(view.matrix * places[n] * vec4f(at + p, 1), p.xy);
}
@fragment fn paint(in: Out) -> @location(0) vec4f {
  let far = textureLoad(shadows, vec2i(in.clip.xy), 1, 0) / f32(textureDimensions(shadows).x);
  return textureSample(color, linear, in.uv) * textureSampleCompareLevel(shadows, compare, in.uv, 1, far);
}
`;

test('a drawing shader in all formats, and its map', () => {
  const r = works(build({ 'mesh.wgsl': MESH }, 'mesh.wgsl')), map = r.map('mesh'), [place, paint] = map.entries, by = (name) => map.bindings.find((b) => b.name === name);
  assert.deepEqual(map.bindings.map((b) => [b.group, b.binding, b.kind]), [[0, 0, 'uniform'], [0, 3, 'storage'], [1, 0, 'texture'], [1, 1, 'sampler'], [1, 2, 'texture'], [1, 5, 'sampler']]);
  assert.equal(by('view').size, 80);
  assert.equal(by('places').stride, 64);
  assert.deepEqual([by('shadows').sample, by('shadows').dimension, by('compare').comparison, by('linear').comparison], ['depth', '2d-array', true, false]);
  assert.deepEqual([by('places').d3d11, by('color').d3d11, by('shadows').d3d11, by('compare').d3d11], [{ register: 't', slot: 0 }, { register: 't', slot: 1 }, { register: 't', slot: 2 }, { register: 's', slot: 1 }]);
  assert.deepEqual(by('compare').d3d12, { register: 's', index: 5, space: 1 });
  // The map of depths is on two units, once with the sampler that compares and once without.
  assert.deepEqual(map.glUnits, [{ unit: 0, texture: [1, 0], sampler: [1, 1] }, { unit: 1, texture: [1, 2], sampler: null }, { unit: 2, texture: [1, 2], sampler: [1, 5] }]);
  assert.deepEqual(by('shadows').gl.units, [1, 2]);
  assert.deepEqual([place.firstVertex, place.firstInstance, place.inputs], [true, true, [{ location: 0, name: 'at', type: 'vec3<f32>' }]]);
  assert.deepEqual([place.bindings, paint.bindings], [[0, 1], [2, 3, 4, 5]]);
  const glsl = r.text('mesh.paint.glsl');
  assert.match(glsl, /layout\(binding = 2\) uniform sampler2DArrayShadow/);
  assert.match(glsl, /layout\(binding = 1\) uniform sampler2DArray /);
  assert.match(r.text('mesh.place.glsl'), /gl_BaseInstance/);
  if (process.platform !== 'win32') return;
  assert.match(r.text('mesh.paint.dxil.hlsl'), /SamplerComparisonState compare : register\(s5, space1\);/);
  assert.match(r.text('mesh.paint.dxbc.hlsl'), /SamplerComparisonState compare : register\(s1\);/);
  assert.match(r.text('mesh.place.dxil.hlsl'), /cbuffer BgameDraw : register\(b0, space15\)/);
  assert.match(r.text('mesh.place.dxbc.hlsl'), /cbuffer BgameDraw : register\(b13\)[\s\S]*bgame_put\(p/);
});

test('a list, with includes, other files in the place of some, and constants', () => {
  const files = {
    'shaders.json': { shaders: [{ file: 'step.wgsl', constants: [{ TWICE: 0 }, { TWICE: 1 }] }, { file: 'step.wgsl', name: 'other', instead: { 'part.wgsl': 'another.wgsl' }, entries: ['go'], constants: [{ TWICE: 1 }] }] },
    'part.wgsl': 'fn value() -> f32 { return 1.0; }\n', 'another.wgsl': 'fn value() -> f32 { return 7.0; }\n',
    'step.wgsl': '// include: part.wgsl\noverride TWICE = false;\n@group(0) @binding(0) var<storage, read_write> all: array<f32>;\n@compute @workgroup_size(8, 4) fn go(@builtin(global_invocation_id) id: vec3u) { all[id.x] = select(3.0, 5.0, TWICE) * value(); }\n',
  };
  const r = works(build(files, 'shaders.json')), map = r.map('step');
  assert.deepEqual(map.entries.map((e) => [e.id, e.constants, e.workgroup]), [['go.TWICE0', { TWICE: 0 }, [8, 4, 1]], ['go.TWICE1', { TWICE: 1 }, [8, 4, 1]]]);
  assert.deepEqual(map.bindings[0].d3d11, { register: 'u', slot: 0 });
  assert.match(r.text('other.go.TWICE1.glsl'), /return 7\.0/);
  assert.match(r.text('step.go.TWICE1.glsl'), /return 1\.0/);
  // The same again gives the same bytes.
  const again = works(build(files, 'shaders.json')), names = readdirSync(r.out);
  assert.deepEqual(readdirSync(again.out), names);
  for (const n of names) assert.ok(readFileSync(join(r.out, n)).equals(readFileSync(join(again.out, n))), n);
});

test('a list at the end of a struct has its binding in GLSL, too', () => {
  const r = works(build({ 's.wgsl': 'struct All { many: u32, of_: array<vec4f> }\n@group(0) @binding(4) var<storage, read> a: All;\n@group(0) @binding(6) var<storage, read_write> b: All;\n@compute @workgroup_size(1) fn go() { b.of_[0] = a.of_[a.many]; }\n' }, 's.wgsl'));
  assert.deepEqual(r.map('s').bindings.map((b) => [b.size, b.stride, b.gl.storage]), [[32, 16, 0], [32, 16, 1]]);
  assert.match(r.text('s.go.glsl'), /binding = 0\) readonly buffer All_block/);
  assert.match(r.text('s.go.glsl'), /binding = 1\) buffer All_block/);
});

test('errors say which file and line', () => {
  const wrong = build({ 'a.wgsl': '// a\n// include: b.wgsl\n@fragment fn main() -> @location(0) vec4f { return vec4f(f()); }\n', 'b.wgsl': '\nfn f() -> f32 {\n  let x: i32 = 1.5;\n  return 1;\n}\n' }, 'a.wgsl');
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /b\.wgsl:3:7/);
  assert.match(build({ 'a.wgsl': '// include: nowhere.wgsl\n' }, 'a.wgsl').stderr, /a\.wgsl: cannot find nowhere\.wgsl/);
  assert.match(build({ 'a.wgsl': '// include: a.wgsl\n' }, 'a.wgsl').stderr, /includes itself/);
  const bent = build({ 'a.wgsl': 'struct S { a: f32, @align(16) b: f32 }\n@group(0) @binding(0) var<storage, read_write> s: S;\n@compute @workgroup_size(1) fn go() { s.b = s.a; }\n' }, 'a.wgsl', '--formats', 'glsl');
  assert.match(bent.stderr, /a\.wgsl:3: a, go, glsl: s would lie differently in memory/);
});

test('another naga is refused', () => {
  const r = spawnSync(process.execPath, [tool, '--out', join(folder, 'none'), '--naga', process.execPath, join(folder, 'x.wgsl')], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /this needs naga 31\.0\.1/);
  assert.ok(execFileSync('naga', ['--version'], { encoding: 'utf8' }).startsWith('31.0.1'));
});
