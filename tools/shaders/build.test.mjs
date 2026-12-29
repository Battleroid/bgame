// node --test tools/shaders/build.test.mjs
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, copyFileSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { agree } from './agree.mjs';
import { OddStep, exactGlsl, exactSpirv } from './exact.mjs';
import { OddLoad, checkedMips } from './loads.mjs';
import { OddLoop, plainGlsl, uncountedHlsl, uncountedSpirv } from './loops.mjs';
import { globalsOf } from './module.mjs';
import { SHARED, sharedGlsl } from './own.mjs';
import { passesFor, spirvTool } from './optimize.mjs';
import { OddShadow, shadowGlsl } from './shadow.mjs';
import { reflect } from './spirv.mjs';

const here = fileURLToPath(new URL('.', import.meta.url)), tool = process.env.BGAME_SHADER_TOOL ?? join(here, 'build.mjs'), windows = process.platform === 'win32', folder = mkdtempSync(join(tmpdir(), 'bgame-shader-test-')), formats = windows ? 'spv,dxil,dxbc,glsl' : 'spv,glsl';
after(() => rmSync(folder, { recursive: true, force: true }));
let count = 0;
/** Builds these files, and gives what came out. */
function build(files, first, ...more) {
  const own = mkdtempSync(join(folder, 'in-')), out = join(folder, `out-${count++}`);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(own, name), typeof text === 'string' ? text : JSON.stringify(text));
  const r = spawnSync(process.execPath, [tool, '--out', out, '--formats', formats, '--keep', '--no-cache', ...more, join(own, first)], { encoding: 'utf8' });
  return { ...r, own, out, map: (name) => JSON.parse(readFileSync(join(out, `${name}.json`), 'utf8')), text: (name) => readFileSync(join(out, name), 'utf8') };
}
const works = (r) => {
  assert.equal(r.status, 0, r.stderr);
  const { compared, wrong } = agree(r.out);
  // SPIR-V alone has no registers in words.
  assert.ok(compared > 0 || !readdirSync(r.out).some((f) => /\.(dxil|dxbc|glsl)$/.test(f)));
  assert.deepEqual(wrong, []);
  built.push(r.out);
  return r;
};
const fails = (r, why) => { assert.equal(r.status, 1, 'it ended without an error'); assert.match(r.stderr, why); };
/** Everything that was built, for the last test. */
const built = [];
/** One shader in one file. */
const one = (code, ...more) => build({ 's.wgsl': code }, 's.wgsl', ...more);
const listed = (code, shader, ...more) => build({ 's.wgsl': code, 'shaders.json': { shaders: [{ file: 's.wgsl', ...shader }] } }, 'shaders.json', ...more);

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
  if (!windows) return;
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

test('the number of workgroups is refused for Direct3D, whatever it is called', () => {
  const code = '@group(0) @binding(0) var<storage, read_write> o: array<u32>;\n@compute @workgroup_size(1) fn go(@builtin(num_workgroups) count: vec3u) { o[0] = count.x; }\n';
  if (windows) for (const format of ['dxil', 'dxbc']) fails(one(code, '--formats', format), /num_workgroups/);
  works(one(code, '--formats', 'spv,glsl'));
  works(one('struct Told { num_workgroups: vec3u }\n@group(0) @binding(0) var<storage, read_write> o: array<u32>;\n@group(0) @binding(1) var<uniform> told: Told;\n@compute @workgroup_size(1) fn go() { o[0] = told.num_workgroups.x; }\n'));
});

test('two globals at one binding, for two entry points', () => {
  const r = works(one(`@group(0) @binding(0) var ta: texture_2d<f32>;
@group(0) @binding(0) var tb: texture_2d<f32>;
@group(0) @binding(1) var<storage, read> sa: array<f32>;
@group(0) @binding(1) var<storage, read> sb: array<f32>;
@group(0) @binding(2) var last: texture_2d<f32>;
@fragment fn a() -> @location(0) vec4f { return textureLoad(ta, vec2i(0), 0) * sa[0] + textureLoad(last, vec2i(0), 0); }
@fragment fn b() -> @location(0) vec4f { return textureLoad(tb, vec2i(0), 0) * sb[0] + textureLoad(last, vec2i(0), 0); }
`));
  assert.deepEqual(r.map('s').bindings.map((b) => [b.name, b.d3d11.slot]), [['ta', 0], ['tb', 0], ['sa', 1], ['sb', 1], ['last', 2]]);
});

test('matrices with two rows are refused in uniforms for GLSL, and work in storage buffers', () => {
  const code = (space, type) => `struct A { a: f32, m: ${type} }
@group(0) @binding(0) var<${space}> m: ${type};
@group(0) @binding(1) var<${space}> s: A;
@group(0) @binding(2) var<storage, read_write> o: array<vec2f>;
@compute @workgroup_size(1) fn alone() { o[0] = m[1]; }
@compute @workgroup_size(1) fn member() { o[0] = s.m[1]; }
`;
  for (const type of ['mat2x2f', 'mat3x2f', 'mat4x2f']) {
    const r = one(code('uniform', type), '--formats', 'glsl');
    fails(r, /alone, glsl: m would lie differently/);
    assert.match(r.stderr, /member, glsl: s would lie differently/);
    works(one(code('storage, read', type)));
  }
  works(one(code('uniform', 'mat3x3f').replaceAll('vec2f', 'vec3f')));
});

test('a depth texture that is loaded, measured, sampled and compared', () => {
  const r = works(one(`@group(0) @binding(0) var d: texture_depth_2d;
@group(0) @binding(1) var usual: sampler;
@group(0) @binding(2) var less: sampler_comparison;
@group(0) @binding(3) var list: texture_depth_2d_array;
@fragment fn all(@location(0) uv: vec2f) -> @location(0) vec4f {
  return textureSample(d, usual, uv) + textureSampleLevel(d, usual, uv, 1) + textureGather(d, usual, uv) + textureSampleCompare(d, less, uv, 0.5) + textureLoad(d, vec2i(1), 0)
    + textureSampleLevel(list, usual, uv, 2, 1) + textureGather(list, usual, uv, 1) + f32(textureNumLayers(list));
}
@fragment fn sampled(@location(0) uv: vec2f) -> @location(0) vec4f { return vec4f(textureSample(d, usual, uv)); }
`));
  assert.deepEqual(r.map('s').glUnits, [{ unit: 0, texture: [0, 0], sampler: [0, 1] }, { unit: 1, texture: [0, 0], sampler: [0, 2] }, { unit: 2, texture: [0, 3], sampler: [0, 1] }]);
  // Which is which can't be told once naga has renamed them.
  fails(one('@group(0) @binding(0) var d: texture_depth_2d;\n@fragment fn far_() -> @location(0) vec4f { return vec4f(textureLoad(d, vec2i(0), 0)); }\n@fragment fn far() -> @location(0) vec4f { return vec4f(2); }\n', '--formats', 'glsl'), /far_ and far differ only at the end/);
  fails(one('@group(0) @binding(0) var d: texture_depth_2d;\n@group(0) @binding(1) var s: sampler;\nfn f(t: texture_depth_2d) -> f32 { return textureSampleLevel(t, s, vec2f(0), 0); }\n@fragment fn go() -> @location(0) vec4f { return vec4f(f(d)); }\n', '--formats', 'glsl'), /can only compare with a depth texture that is a parameter/);
});

test('sizes count what @size and @align add', () => {
  const r = works(one('struct U { a: f32, @size(64) b: f32 }\nstruct V { @align(32) a: vec4f, b: vec4f, c: f32 }\n@group(0) @binding(0) var<uniform> u: U;\n@group(0) @binding(1) var<storage, read_write> v: V;\n@compute @workgroup_size(1) fn go() { v.c = u.b; }\n', '--formats', formats.replace(',glsl', '')));
  assert.deepEqual(r.map('s').bindings.map((b) => b.size), [68, 64]);
});

test('what a list asks for in vain is an error', () => {
  const code = 'override TWICE = false;\n@group(0) @binding(0) var<storage, read_write> o: array<f32>;\n@compute @workgroup_size(1) fn go() { o[0] = select(1.0, 2.0, TWICE); }\n';
  fails(listed(code, { instead: { 'tint.wgsl': 'red.wgsl' } }), /instead of tint\.wgsl, which nothing here includes/);
  fails(listed(code, { constants: [{ TWICE: 'yes' }] }), /TWICE of s must be a number or true or false, not "yes"/);
  fails(listed(code, { constants: [{ TWICE: null }] }), /must be a number/);
  fails(listed(code, { constants: [] }), /at least one set of values/);
  fails(listed(code, { constants: [{ THRICE: 1 }] }), /has no override THRICE/);
  fails(listed(code, { constants: [{ TWICE: 1 }, { TWICE: true }] }), /go\.TWICE1 twice/);
  works(listed(code, { constants: [{ TWICE: true }] }));
  fails(one(code, '--formats', 'spv,'), /there is no ""/);
});

test('another library beside the compiler is another compiler', { skip: !windows && 'only on Windows' }, () => {
  const kits = 'C:/Program Files (x86)/Windows Kits/10/bin', kit = readdirSync(kits).filter((v) => /^10\./.test(v)).map((v) => join(kits, v, 'x64')).findLast((v) => { try { return statSync(join(v, 'fxc.exe')).isFile(); } catch { return false; } });
  const code = '@compute @workgroup_size(1) fn go() {}\n', own = mkdtempSync(join(folder, 'kit-')), cache = join(own, 'cache'), out = join(own, 'out');
  for (const [format, program, libraries] of [['dxbc', 'fxc', ['d3dcompiler_47.dll']], ['dxil', 'dxc', ['dxcompiler.dll', 'dxil.dll']]]) {
    const at = join(own, program);
    mkdirSync(at);
    for (const f of [`${program}.exe`, ...libraries]) copyFileSync(join(kit, f), join(at, f));
    const go = () => { const r = spawnSync(process.execPath, [tool, '--out', out, '--formats', format, '--cache', cache, `--${program}`, join(at, `${program}.exe`), join(own, 's.wgsl')], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return readdirSync(cache).length; };
    writeFileSync(join(own, 's.wgsl'), code);
    const first = go();
    assert.equal(go(), first);
    for (const [i, l] of libraries.entries()) { writeFileSync(join(at, l), Buffer.concat([readFileSync(join(at, l)), Buffer.alloc(16)])); assert.equal(go(), first + i + 1, l); }
  }
});

test('formats have the names WebGPU gives them', () => {
  const r = works(one('@group(0) @binding(0) var a: texture_storage_2d<rg11b10ufloat, write>;\n@group(0) @binding(1) var b: texture_storage_2d<bgra8unorm, write>;\n@group(0) @binding(2) var c: texture_storage_2d<rgb10a2unorm, write>;\n@compute @workgroup_size(1) fn go() { textureStore(a, vec2i(0), vec4f(1)); textureStore(b, vec2i(0), vec4f(1)); textureStore(c, vec2i(0), vec4f(1)); }\n', '--formats', formats.replace(',glsl', '')));
  assert.deepEqual(r.map('s').bindings.map((b) => b.format), ['rg11b10ufloat', 'bgra8unorm', 'rgb10a2unorm']);
});

test('only what a Vulkan device must be asked for is a capability', () => {
  const fragment = (more, what) => `@group(0) @binding(0) var t: texture_1d<f32>;\n@group(0) @binding(1) var s: sampler;\n@fragment fn go(@location(0) x: vec4f${more}) -> @location(0) vec4f { return ${what}; }\n`;
  // SPIR-V alone, in which `agree` has nothing to compare.
  const told = (code) => { const r = one(code, '--formats', 'spv'); assert.equal(r.status, 0, r.stderr); return r.map('s').entries[0].capabilities; };
  const fine = fragment('', 'dpdxFine(x) + dpdyCoarse(x) + fwidthCoarse(x)');
  assert.equal(told(fine), undefined);
  works(one(fine));
  assert.equal(told(fragment('', 'textureSample(t, s, x.x) * f32(textureDimensions(t))')), undefined);
  assert.equal(told('@group(0) @binding(0) var t: texture_storage_1d<rgba8unorm, write>;\n@compute @workgroup_size(1) fn go() { textureStore(t, 0, vec4f(1)); }\n'), undefined);
  assert.deepEqual(told(fragment(', @builtin(sample_index) i: u32', 'x * f32(i)')), ['SampleRateShading']);
  const bytes = (what) => `@group(0) @binding(0) var<storage, read_write> o: array<u32>;\n@compute @workgroup_size(1) fn go() { o[0] = ${what}; }\n`;
  assert.deepEqual(told(bytes('pack4xU8(unpack4xU8(o[1]))')), ['Int8']);
  assert.deepEqual(told(bytes('dot4U8Packed(o[1], o[2])')), ['DotProduct', 'DotProductInput4x8BitPacked']);
});

test('two sources for blending are one target', () => {
  const r = works(one('enable dual_source_blending;\nstruct O { @location(0) @blend_src(0) a: vec4f, @location(0) @blend_src(1) b: vec4f }\n@fragment fn go() -> O { return O(vec4f(1), vec4f(0.5)); }\n'));
  assert.deepEqual(r.map('s').entries[0].outputs, [{ location: 0, type: 'vec4<f32>', blendSource: 0 }, { location: 0, type: 'vec4<f32>', blendSource: 1 }]);
});

test('what is only named, and what is in a comment', () => {
  const r = works(one('/* @fragment fn never() {} /* nor */ @compute fn this() {} */\n// @fragment fn nor_this() {}\n@group(0) @binding(0) var t: texture_2d<f32>;\n@group(0) @binding(1) var d: texture_depth_2d;\n@group(0) @binding(2) var s: sampler_comparison;\n@fragment fn go() -> @location(0) vec4f { _ = t; _ = d; _ = s; return vec4f(0); }\n')), map = r.map('s');
  assert.deepEqual(map.entries.map((e) => e.name), ['go']);
  assert.equal(map.bindings[2].comparison, true);
});

test('a place in a vector or a matrix that is not known beforehand', () => {
  const r = works(one(`struct S { v: vec3f, m: mat3x3f, two: mat2x2f }
@group(0) @binding(0) var<storage, read_write> o: array<vec4f>;
@group(0) @binding(1) var<uniform> i: vec4u;
@compute @workgroup_size(1) fn go() {
  var a = mat4x4f(); var s: S; var l: array<vec4f, 3>;
  a[i.x] = vec4f(1); a[i.y][i.z] = 2; a[i.x].y = 3; a[1][i.x] = 4;
  s.v[i.x] = 1; s.m[i.x] = vec3f(2); s.m[i.x][2] = 9; s.two[i.x] = vec2f(3); s.two[i.x][i.y] = 7;
  l[i.x] = vec4f(1); l[i.y].y = 2; l[i.x][i.y] = 5;
  o[0] = a[0] + a[1] + a[2] + a[3] + vec4f(s.v, 1) + vec4f(s.m[1], 1) + vec4f(s.two[0], s.two[1]) + l[0] + l[1] + l[2];
}
`));
  // Without `inout`, what is written to such a matrix is lost.
  if (windows) for (const format of ['dxil', 'dxbc']) assert.match(r.text(`s.go.${format}.hlsl`), /void SetMatVectwoOnS\(inout S obj/);
});

/** Fragments leave a function by several `return`s, one of them in a loop: what `merge-return` is for. */
const LEAVES = `@group(0) @binding(0) var<storage, read> blobs: array<vec4f>;
@group(0) @binding(1) var never: texture_2d<f32>;
@group(1) @binding(0) var color: texture_2d<f32>;
@group(1) @binding(1) var smooth_: sampler;
@group(1) @binding(2) var depth: texture_depth_2d;
@group(1) @binding(3) var less: sampler_comparison;
fn look(t: texture_2d<f32>, s: sampler, at: vec2f) -> vec4f { if (at.x < 0) { return vec4f(0); } return textureSampleLevel(t, s, at, 0); }
fn march(from_: vec3f) -> vec4f {
  var p = from_;
  for (var i = 0u; i < 32u; i++) {
    let far = distance(p, blobs[i % arrayLength(&blobs)].xyz);
    if (far < 0.01) { return look(color, smooth_, p.xy); }
    if (far > 9) { return vec4f(textureSampleCompareLevel(depth, less, p.xy, 0.5)); }
    p.z += far;
  }
  return vec4f(0);
}
@fragment fn paint(@builtin(position) at: vec4f) -> @location(0) vec4f { _ = never; return march(at.xyz); }
@compute @workgroup_size(4, 2) fn work(@builtin(global_invocation_id) id: vec3u) { _ = march(vec3f(id)); }
@vertex fn place(@location(2) at: vec4f, @builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return at * f32(i); }
`;
const run = promisify(execFile);
/** One after the other in as many lines as there are cores. */
const each = (list, work) => { let next = 0; return Promise.all(Array.from({ length: availableParallelism() }, async () => { while (next < list.length) await work(list[next++]); })); };

test('spirv-opt changes nothing in what the map is made of', async () => {
  const own = mkdtempSync(join(folder, 'same-')), root = join(here, '../..'), entries = [];
  writeFileSync(join(own, 'mesh.wgsl'), MESH);
  writeFileSync(join(own, 'leaves.wgsl'), LEAVES);
  for (const from of [own, join(root, 'examples/conformance/shaders'), join(root, 'examples/vulkan/shaders'), join(root, 'examples/shaders')]) for (const f of readdirSync(from).filter((f) => f.endsWith('.wgsl'))) {
    const file = join(from, f), name = basename(f, '.wgsl'), dump = join(own, `${name}.txt`);
    execFileSync('naga', [file, dump, '--keep-coordinate-space']);
    const globals = globalsOf(readFileSync(dump, 'utf8'));
    for (const [, stage, entry] of readFileSync(file, 'utf8').matchAll(/@(vertex|fragment|compute)\b[^{};]*?\bfn\s+(\w+)/g)) entries.push({ file, name, stage, entry, globals });
  }
  const seen = { fragment: 0, compute: 0, pairs: 0 };
  await each(entries, async ({ file, name, stage, entry, globals }) => {
    const passes = passesFor(stage), before = join(own, `${name}.${entry}.before.spv`), after_ = join(own, `${name}.${entry}.after.spv`);
    if (!passes) return;
    await run('naga', [file, before, '--keep-coordinate-space', '--entry-point', entry, '--compact', '-g', '--spirv-version', '1.3']);
    await run(spirvTool('spirv-opt'), [...passes, before, '-o', after_]);
    // Pairs come in the order of the code that uses them, which passes may change. The map sorts them.
    const told = (f) => { const r = reflect(readFileSync(f), globals); return { ...r, pairs: r.pairs.map((p) => JSON.stringify(p)).sort() }; }, was = told(before);
    assert.ok(!readFileSync(before).equals(readFileSync(after_)), `${name}.${entry} is as before`);
    assert.deepEqual(told(after_), was, `${name}.${entry}`);
    seen[stage]++;
    seen.pairs += was.pairs.length;
  });
  assert.ok(seen.fragment > 10 && seen.compute > 5 && seen.pairs > 10, JSON.stringify(seen));
});

test('spirv-opt runs over fragments and compute, and without it the code is naga\'s', () => {
  const spv = (r, name) => readFileSync(join(r.out, name)), opt = works(one(LEAVES)), plain = works(one(LEAVES, '--no-spirv-opt'));
  assert.match(opt.map('s').spirvOpt, /^v\d+\.\d+/);
  assert.equal(plain.map('s').spirvOpt, null);
  const { spirvOpt: _, ...map } = opt.map('s'), { spirvOpt: __, ...other } = plain.map('s');
  assert.deepEqual(map, other);
  for (const name of ['s.paint.spv', 's.work.spv']) assert.ok(!spv(opt, name).equals(spv(plain, name)), name);
  assert.ok(spv(opt, 's.place.spv').equals(spv(plain, 's.place.spv')));
  // SPIR-V 1.3 is what Vulkan 1.1 takes.
  for (const name of ['s.paint.spv', 's.work.spv', 's.place.spv']) assert.equal(spv(opt, name).readUInt32LE(4), 0x10300, name);
});

test('no spirv-opt is an error, unless none is wanted', () => {
  const own = mkdtempSync(join(folder, 'opt-')), missing = join(own, 'none.exe');
  fails(one(LEAVES, '--spirv-opt', missing), /spirv-opt was not found at .*none\.exe[\s\S]*vulkan\.lunarg\.com[\s\S]*--spirv-opt[\s\S]*--no-spirv-opt/);
  fails(one(LEAVES, '--spirv-opt', process.execPath), /is no spirv-opt that runs/);
  fails(one(LEAVES, '--spirv-opt', missing, '--no-spirv-opt'), /contradict each other/);
  // Other formats don't need it.
  const r = one(LEAVES, '--spirv-opt', missing, '--formats', 'glsl');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!('spirvOpt' in r.map('s')));
});

test('another spirv-opt is another compiler', () => {
  const own = mkdtempSync(join(folder, 'kept-')), cache = join(own, 'cache'), program = join(own, basename(spirvTool('spirv-opt')));
  copyFileSync(spirvTool('spirv-opt'), program);
  writeFileSync(join(own, 's.wgsl'), LEAVES);
  const go = () => { const r = spawnSync(process.execPath, [tool, '--out', join(own, 'out'), '--formats', 'spv', '--cache', cache, '--spirv-opt', program, join(own, 's.wgsl')], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return readdirSync(cache).length; };
  assert.equal(go(), 2);
  assert.equal(go(), 2);
  utimesSync(program, 1, 1);
  assert.equal(go(), 4);
});

/** All kinds of loops, and at the end one of the program's own that looks like naga's counter. */
const LOOPS = `@group(0) @binding(0) var<storage, read_write> o: array<u32>;
fn plain(n: u32) -> u32 { var s = 0u; for (var i = 0u; i < n; i++) { if (i % 7u == 3u) { continue; } if (i == 40u) { return s; } s = (s + i) % 9973u; } return s; }
fn nested(n: u32) -> u32 {
  var s = n + 1u;
  for (var i = 0u; i < n; i += 2u) {
    for (var k = i; k < 30u; k++) { if (k % 5u == 1u) { continue; } if (s % 11u == 4u) { s += 3u; break; } s = (s * 3u + k) % 9973u; }
    if (s % 3u == 0u) { continue; }
    s += 1u;
  }
  return s;
}
fn picked(n: u32) -> u32 { var s = n; loop { switch s % 4u { case 1u: { s += 2u; continue; } case 2u: { s += 5u; } default: {} } s += 1u; if (s > 90u) { break; } continuing { s += 1u; } } return s; }
fn last(n: u32) -> u32 { var s = n; loop { switch s % 4u { case 1u: { s += 2u; continue; } default: {} } s += 3u; continuing { s += 1u; break if s > 70u; } } return s; }
fn until(n: u32) -> u32 { var s = n; loop { if (s % 5u == 2u) { s += 4u; continue; } s += 3u; continuing { for (var k = 0u; k < 3u; k++) { s += k; } break if s > 80u; } } while (s > 9u) { s -= 7u; } return s; }
@compute @workgroup_size(1) fn go(@builtin(global_invocation_id) id: vec3u) {
  o[0] = plain(id.x) + nested(id.x) + picked(id.x) + last(id.x) + until(id.x);
  var loop_bound = vec2u(4294967295u, 4294967295u);
  loop { if (all(loop_bound == vec2u(0u, 0u))) { break; } loop_bound -= vec2u(u32(loop_bound.y == 0u), 1u); o[1] ^= loop_bound.y; }
}
`;
const many = (text, what) => text.match(what)?.length ?? 0;
/** How often each instruction is in SPIR-V. */
const counted = (bytes) => { const all = {}; for (let i = 20; i < bytes.length; i += 4 * bytes.readUInt16LE(i + 2)) all[bytes.readUInt16LE(i)] = (all[bytes.readUInt16LE(i)] ?? 0) + 1; return all; };

test('no loop has a counter of naga, and those of the program stay', () => {
  const out = works(one(LOOPS, '--no-spirv-opt')), kept = works(one(LOOPS, '--no-spirv-opt', '--keep-loop-counters')), optimized = works(one(LOOPS)), spv = (r) => counted(readFileSync(join(r.out, 's.go.spv')));
  const [a, b] = [spv(out), spv(kept)], MERGE = 246, ALL = 155, VARIABLE = 59, loops = b[MERGE];
  assert.equal(loops, 9);
  assert.deepEqual([a[MERGE], a[ALL], b[ALL], b[VARIABLE] - a[VARIABLE]], [loops, 1, loops + 1, loops]);
  // Optimized, the one of the program is still there, too.
  assert.deepEqual([spv(optimized)[ALL]], [1]);
  for (const format of windows ? ['dxil', 'dxbc'] : []) {
    const [now, before] = [out, kept].map((r) => r.text(`s.go.${format}.hlsl`));
    assert.deepEqual([many(before, /while\(true\)/g), many(before, /loop_bound_\d+ -=/g)], [loops, loops]);
    assert.deepEqual([many(now, /while\(true\)/g), many(now, /loop_bound_\d+/g)], [loops, 0]);
    assert.match(now, /loop_bound = \(_e\d+ - uint2\(/);
  }
});

test('one shader of a list can keep its counters', () => {
  const all = (r) => counted(readFileSync(join(r.out, 's.go.spv')))[155];
  assert.equal(all(works(listed(LOOPS, { keepLoopCounters: true }))), 10);
  assert.equal(all(works(listed(LOOPS, { keepLoopCounters: false }))), 1);
  fails(listed(LOOPS, { keepLoopCounters: 'yes' }), /"keepLoopCounters" of s\.wgsl must be true or false/);
});

/** A load from every kind of texture: the first six from a mip that has to be looked for, the others from the first or from textures with only one. */
const LOADS = `struct Place { at: vec3i, layer: i32, mip: i32, far: vec2u }
@group(0) @binding(0) var<uniform> p: Place;
@group(0) @binding(1) var flat_: texture_2d<f32>;
@group(0) @binding(2) var list: texture_2d_array<u32>;
@group(0) @binding(3) var deep: texture_depth_2d_array;
@group(0) @binding(4) var solid: texture_3d<f32>;
@group(0) @binding(5) var line: texture_1d<f32>;
@group(0) @binding(6) var many: texture_multisampled_2d<f32>;
@group(0) @binding(7) var kept: texture_storage_2d<r32uint, read>;
@group(0) @binding(8) var<storage, read_write> o: array<vec4f>;
fn through(t: texture_2d<f32>, mip: u32) -> vec4f { return textureLoad(t, p.far, mip); }
@compute @workgroup_size(1) fn go() {
  o[0] = textureLoad(flat_, p.at.xy, p.mip);
  o[1] = vec4f(textureLoad(list, p.at.xy, p.layer, p.mip));
  o[2] = vec4f(textureLoad(deep, p.far, u32(p.layer), p.mip));
  o[3] = textureLoad(solid, p.at, p.mip);
  o[4] = textureLoad(line, p.at.x, 3);
  o[5] = through(flat_, u32(p.mip));
  o[6] = textureLoad(flat_, p.at.xy, 0) + textureLoad(solid, p.at, 0u) + textureLoad(many, p.at.xy, p.mip);
  o[7] = vec4f(textureLoad(list, p.far, p.layer, 0) + textureLoad(kept, p.at.xy)) + textureLoad(deep, p.far, 1, 0);
}
`;
const FETCH = 95, QUERIES = { size: 103, sizeOfMip: 104, levels: 106 }, SWITCH = 250;

test('the card looks where a load lies, and only a mip that may be missing is looked for', () => {
  const spv = (r) => counted(readFileSync(join(r.out, 's.go.spv'))), out = works(one(LOADS, '--no-spirv-opt')), a = spv(out), b = spv(works(one(LOADS, '--no-spirv-opt', '--keep-load-checks')));
  assert.deepEqual([a[FETCH], a[QUERIES.levels], a[QUERIES.size], a[QUERIES.sizeOfMip], a[SWITCH]], [11, 6, undefined, undefined, undefined]);
  assert.ok(b[QUERIES.sizeOfMip] > 0 && b[SWITCH] > 0);
  // Optimized the check is still there.
  const c = spv(works(one(LOADS)));
  assert.ok(c[QUERIES.levels] > 0 && !c[QUERIES.sizeOfMip] && !c[SWITCH]);
  // OpenGL promises it, too, but not for textures with several samples.
  assert.match(out.text('s.go.glsl'), /textureSize/);
  assert.doesNotMatch(works(one(LOADS.replace(' + textureLoad(many, p.at.xy, p.mip)', ''))).text('s.go.glsl'), /textureQueryLevels|textureSize/);
});

test('one shader of a list can keep its checks of loads', () => {
  const size = (r) => counted(readFileSync(join(r.out, 's.go.spv')))[QUERIES.sizeOfMip] ?? 0, kept = works(listed(LOADS, { keepLoadChecks: true }));
  assert.ok(size(kept) > 0);
  assert.match(kept.text('s.go.glsl'), /textureSize/);
  assert.equal(size(works(listed(LOADS, { keepLoadChecks: false }))), 0);
  fails(listed(LOADS, { keepLoadChecks: 1 }), /"keepLoadChecks" of s\.wgsl must be true or false/);
});

test('a load that naga writes in another way is refused', () => {
  const own = mkdtempSync(join(folder, 'load-'));
  writeFileSync(join(own, 's.wgsl'), LOADS);
  execFileSync('naga', ['s.wgsl', 's.spv', '--image-load-bounds-check-policy', 'Unchecked', '--spirv-version', '1.3'], { cwd: own });
  const bytes = readFileSync(join(own, 's.spv'));
  for (let i = 20; i < bytes.length; i += 4 * bytes.readUInt16LE(i + 2)) if (bytes.readUInt16LE(i) === FETCH) { bytes.writeUInt32LE(10, i + 20); break; }
  assert.throws(() => checkedMips(bytes), OddLoad);
});

test('merge-return for one compute shader of a list', () => {
  assert.ok(!passesFor('compute').includes('--merge-return'));
  const all = passesFor('compute', true);
  assert.equal(all.indexOf('--merge-return'), all.indexOf('--eliminate-dead-branches') + 1);
  assert.deepEqual(all, passesFor('fragment'));
  const read = (r) => readFileSync(join(r.out, 's.go.spv')), code = `@group(0) @binding(0) var<storage, read_write> o: array<u32>;
fn left(n: u32) -> u32 { for (var i = 0u; i < n; i++) { if (o[i] == 7u) { return i; } if (o[i] > n) { return n + 2u; } } return n; }
@compute @workgroup_size(1) fn go(@builtin(global_invocation_id) id: vec3u) { o[id.x] = left(id.x); }
`;
  assert.ok(!read(works(listed(code, { mergeReturn: true }))).equals(read(works(listed(code, {})))));
  fails(listed(MESH, { mergeReturn: true }), /"mergeReturn" of s is for compute shaders, and here is none/);
  fails(listed(code, { mergeReturn: 'yes' }), /"mergeReturn" of s\.wgsl must be true or false/);
});

test('a loop that naga writes in another way is refused', () => {
  const own = mkdtempSync(join(folder, 'odd-')), at = (name) => join(own, name);
  writeFileSync(at('s.wgsl'), LOOPS);
  for (const [to, ...more] of [['s.spv', '--spirv-version', '1.3'], ['s.hlsl', '--shader-model', '60'], ['s.comp', '--profile', 'core460']]) execFileSync('naga', [at('s.wgsl'), at(to), '--keep-coordinate-space', '--entry-point', 'go', ...more]);
  const hlsl = readFileSync(at('s.hlsl'), 'utf8'), glsl = readFileSync(at('s.comp'), 'utf8'), spv = readFileSync(at('s.spv'));
  for (const [from, to] of [['== uint2(0u, 0u))) { break; }', '== uint2(1u, 0u))) { break; }'], ['.y == 0u, 1u);', '.y == 0u, 2u);'], ['= uint2(4294967295u, 4294967295u);', '= uint2(4294967295u, 7u);']]) { assert.ok(hlsl.includes(from)); assert.throws(() => uncountedHlsl(hlsl.replace(from, to)), OddLoop, from); }
  assert.throws(() => plainGlsl(glsl.replace('loop_init = false;', 'loop_init = true;')), OddLoop);
  assert.throws(() => plainGlsl(`${glsl}x -= uvec2(1u);`), OddLoop);
  // A subtraction that is none, and what comes out put in again: there the counters are missing.
  const bent = Buffer.from(spv);
  for (let i = 20; i < bent.length; i += 4 * bent.readUInt16LE(i + 2)) if (bent.readUInt16LE(i) === 130) { bent.writeUInt16LE(128, i); break; }
  assert.throws(() => uncountedSpirv(bent), OddLoop);
  assert.throws(() => uncountedSpirv(uncountedSpirv(spv)), OddLoop);
});

test('loops in GLSL count as before', () => {
  const own = mkdtempSync(join(folder, 'loops-')), file = join(own, 's.comp');
  writeFileSync(join(own, 's.wgsl'), LOOPS);
  execFileSync('naga', [join(own, 's.wgsl'), file, '--keep-coordinate-space', '--entry-point', 'go', '--profile', 'core460']);
  const glsl = readFileSync(file, 'utf8'), plain = plainGlsl(glsl);
  // That with a `break` behind the `continue` of a `switch` keeps its flag, and `until`, whose own is moved, has none.
  assert.deepEqual([many(glsl, /bool loop_init/g), many(plain, /bool loop_init/g)], [7, 1]);
  // With numbers this small, and division that cuts off, these functions mean the same in JavaScript.
  const load = (text) => Object.fromEntries([...text.matchAll(/^uint (\w+)\(uint (\w+)\) \{\n([\s\S]*?)^\}/gm)].map(([, name, n, body]) => [name, new Function(n, body.replace(/\b(uint|bool) (?=\w+ =)/g, 'let ').replace(/\buint (\w+);/g, 'let $1;').replace(/\b(\d+)u\b/g, '$1').replace(/\((\w+ \/ \d+)\)/g, 'Math.floor($1)'))]));
  const [was, is] = [load(glsl), load(plain)];
  assert.deepEqual(Object.keys(is), ['plain', 'nested', 'picked', 'last', 'until']);
  for (const name of Object.keys(is)) { const all = (f) => Array.from({ length: 70 }, (_, n) => f[name](n)); assert.deepEqual(all(is), all(was), name); assert.ok(new Set(all(is)).size > 1, name); }
});

/** Steps with floats in every place where one can stand. */
const STEPS = `struct V { a: f32, m: mat3x3f }
struct B { k: f32, l: array<vec4f> }
@group(0) @binding(0) var<storage, read_write> b: B;
@group(0) @binding(1) var picture: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(2) var<uniform> u: V;
@group(0) @binding(3) var t: texture_2d<f32>;
@group(0) @binding(4) var s: sampler;
@group(0) @binding(5) var<storage, read> from_: array<f32>;
@group(0) @binding(6) var<storage, read_write> turns: atomic<u32>;
@group(0) @binding(7) var<storage, read_write> whole: array<i32>;
var<private> p: vec3f = vec3f(1, 2, 3);
var<private> z: V;
var<workgroup> sum: f32;
const TABLE = array<f32, 3>(1, 2, 3);
fn hash(x: f32) -> f32 { return fract(sin(x * 12.9898 + 4.1414) * 43758.5453); }
fn three(x: f32) -> array<f32, 3> { let y = x * 1.7 + 0.5; return array<f32, 3>(y * y + x, y * 3.0 + x, 1.0); }
fn keep(x: f32) { p.y = x; }
fn both(x: f32, o: ptr<function, f32>) -> V { *o = x * 3.0 + 1.0; return V(x * x + 1.0, u.m); }
fn look(at: texture_2d<f32>, how: sampler, x: vec2f) -> vec4f { return textureSampleLevel(at, how, x * 2.0 + 1.0, 0); }
@compute @workgroup_size(8) fn go(@builtin(global_invocation_id) id: vec3u) {
  let x = f32(id.x) + from_[id.x];
  var o: f32;
  let v = both(x, &o);
  var all = array<vec2f, 3>();
  all[id.x % 3u] = vec2f(x * 0.3 + 1.0);
  all[id.x % 3u].y = x * 0.2 + 1.0;
  if (x * 1.3 + 2.0 < hash(x)) { p.x += 1.0; } else if (x * 1.1 + 2.0 > 3.0) { p = p * x + 1.0; }
  switch i32(x * 1.7 + 0.5) { case 1: { p.y = 1.0; } default: {} }
  switch u32(x * 1.7 + 0.5) { case 1: { p.z = 1.0; } default: {} }
  z.a = x * 1.5 + 1.0;
  for (var i = 0; i < 4; i++) { z.a = z.a * x + f32(i); }
  if (id.x == 0u) { sum = x * 1.5 + 1.0; }
  workgroupBarrier();
  textureStore(picture, id.xy, vec4f(p * x + 1.0, 1.0));
  textureStore(picture, vec2i(vec2f(id.xy) * x + 0.5), vec4f(x));
  whole[u32(x * 1.9 + 0.5)] = whole[u32(x * 2.1 + 0.125)];
  whole[id.x + select(0u, 1u, id.x == 3u)] = 2;
  whole[bitcast<u32>(x * 2.7 + 1.0) % 4u] = i32(select(x, o, x * 1.7 + 0.5 < o));
  atomicStore(&turns, u32(x * 1.5 + 0.9));
  let was = atomicCompareExchangeWeak(&turns, 1u, u32(x * 2.0 + 1.0));
  keep(three(x * 0.7 + 0.1)[1] * 1.7 + f32(was.old_value));
  textureStore(picture, id.yx, look(t, s, vec2f(id.xy)));
  b.l[id.x] = vec4f(p, hash(x)) * 2.0 + vec4f(all[id.x % 3u], TABLE[id.x % 3u], z.a + sum + mix(x, o, 0.3) + v.a + modf(x * 1.3 + 1.0).fract + frexp(x).fract);
}
struct I { @builtin(position) at: vec4f, @location(0) c: vec3f, @location(1) @interpolate(flat) n: u32 }
@vertex fn place(@location(0) a: vec4f, @builtin(vertex_index) i: u32) -> I { return I(u.m[0].xyzz * a + 1.0, a.xyz * 2.0 + 1.0, i); }
struct F { @location(0) a: vec4f, @location(1) n: vec2u, @builtin(frag_depth) d: f32 }
@fragment fn paint(i: I) -> F { if (hash(i.c.x) < 0.1) { discard; } return F(vec4f(i.c * 2.0 + 1.0, 1.0), vec2u(i.c.xy * 3.0 + 1.0), i.c.x * 0.5 + 0.1); }
`;

/** The steps with floats in SPIR-V, and what has `NoContraction`. */
function stepsOf(bytes) {
  const marked = [], steps = [];
  for (let i = 20; i < bytes.length; i += 4 * bytes.readUInt16LE(i + 2)) {
    const op = bytes.readUInt16LE(i);
    if (op === 71 && bytes.readUInt32LE(i + 8) === 42) marked.push(bytes.readUInt32LE(i + 4));
    if ([127, 129, 131, 133, 136, 140, 141, 142, 143, 144, 145, 146, 147, 148].includes(op)) steps.push(bytes.readUInt32LE(i + 8));
  }
  return { marked, steps };
}

/** The steps in the GLSL of an entry point, as Khronos' own compiler understands them. */
function khronos(folder, id, stage) {
  const to = join(folder, `s.${id}.glsl.tmp`);
  execFileSync(spirvTool('glslangValidator'), ['-G', '--auto-map-locations', '-S', stage, '-o', to, join(folder, `s.${id}.glsl`)], { stdio: 'pipe' });
  const seen = stepsOf(readFileSync(to));
  rmSync(to);
  return seen;
}

test('noContraction reaches every step in every format, and nothing else changes', () => {
  const on = works(listed(STEPS, { noContraction: true })), off = works(listed(STEPS, { noContraction: false })), plain = works(one(STEPS));
  for (const f of readdirSync(plain.out)) assert.ok(readFileSync(join(plain.out, f)).equals(readFileSync(join(off.out, f))), f);
  const { noContraction, ...map } = on.map('s');
  assert.equal(noContraction, true);
  assert.deepEqual(map, off.map('s'));
  for (const id of ['go', 'place', 'paint']) {
    const bytes = readFileSync(join(on.out, `s.${id}.spv`)), count = counted(bytes), { steps, marked } = stepsOf(bytes);
    assert.ok(steps.length >= 4 && steps.every((x) => marked.includes(x)), id);
    assert.equal(new Set(marked).size, marked.length);
    assert.ok(exactSpirv(bytes).equals(bytes), 'a second time changes nothing');
    assert.ok(count[71] > counted(readFileSync(join(off.out, `s.${id}.spv`)))[71]);
    if (windows) for (const format of ['dxil', 'dxbc']) {
      assert.ok(!readFileSync(join(on.out, `s.${id}.${format}`)).equals(readFileSync(join(off.out, `s.${id}.${format}`))), format);
      assert.equal(on.text(`s.${id}.${format}.hlsl`), off.text(`s.${id}.${format}.hlsl`));
    }
    // As Khronos' own compiler understands the GLSL, no step is left that a driver may put together with another.
    const seen = khronos(on.out, id, { go: 'comp', place: 'vert', paint: 'frag' }[id]);
    assert.ok(seen.steps.length >= 4, id);
    assert.deepEqual(seen.steps.filter((x) => !seen.marked.includes(x)), [], id);
    // Mesa 26 forgets `precise` at a block's member, so no step may stand in what goes there.
    const members = on.text(`s.${id}.glsl`).split('\n').filter((l) => /^\s*(?:_group_\w+|_fs2p\w+|_vs2fs\w+)[^=]* = /.test(l));
    assert.ok(members.length, id);
    for (const l of members) assert.doesNotMatch(l.slice(l.indexOf(' = ') + 3), / [*+-] /, l);
    // Without the word and the variables between, it is the GLSL it was.
    const glsl = on.text(`s.${id}.glsl`), values = new Map();
    const lines = glsl.replaceAll('precise ', '').split('\n').filter((l) => { const m = /^\s*\S+ (bgame_exact_\d+) = (.*);$/.exec(l); if (m) values.set(m[1], m[2]); return !m; });
    let back = lines.join('\n');
    while (/bgame_exact_\d+/.test(back)) back = back.replace(/bgame_exact_\d+/g, (x) => values.get(x));
    assert.equal(back, off.text(`s.${id}.glsl`).replace(/^(\s*)(\w+ \w+;) (\w+\.old_value = )/gm, '$1$2\n$1$3'));
  }
  const glsl = on.text('s.go.glsl');
  assert.match(glsl, /float hash\(float \w+\)/);
  assert.match(glsl, /V both\(float \w+, precise inout float \w+\)/);
  assert.match(glsl, /precise float k;\n\s*precise vec4 l\[\];/);
  assert.match(glsl, /precise shared float/);
  assert.match(glsl, /precise int bgame_exact_\d+ = int\(/);
  assert.match(glsl, /precise uint bgame_exact_\d+ = uint\(/);
  assert.match(glsl, /float\[3\] three\(float/);
  assert.match(glsl, /\n +int \w+ = 0;/, 'what counts turns is left alone');
  assert.doesNotMatch(glsl, /precise readonly|readonly precise|readonly buffer \w+ \{ precise/);
});

test('noContraction writes GLSL that every compiler takes', () => {
  const HEAD = `@group(0) @binding(0) var<storage, read_write> o: array<f32>;
@group(0) @binding(1) var<storage, read> i: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> a: array<atomic<u32>>;
@group(0) @binding(3) var t: texture_2d<f32>;
@group(0) @binding(4) var s: sampler;
@group(0) @binding(5) var pic: texture_storage_2d<rgba8unorm, write>;
struct Held { n: f32, v: array<f32> }
var<private> n: i32 = 1;
@group(0) @binding(9) var<storage, read_write> held: Held;
struct packed_one { a: f32, b: f32 }
fn atomic_mix(a: f32, b: vec2u) -> f32 { return a * 2.0 + f32(b.x); }
`;
  const inside = {
    // naga numbers the second of a name, too.
    names: 'var c = v.x; { let bgame_exact = v.x; c += bgame_exact; } let bgame_exact = v.y * w.x; if (id.z > 3u) { o[u32(v.x * w.z + w.y)] = 1.0; o[u32(v.x * w.z + w.w)] = bgame_exact + c; }',
    whole: 'o[min(bitcast<u32>(v.x * w.x + w.y), 63u)] = 1.0; atomicStore(&a[id.x], max(bitcast<u32>(v.x * w.x + w.y), 5u));',
    vectors: 'o[bitcast<vec2u>(v.xy * 2.0 + w.xy).y & 63u] = 1.0; o[(bitcast<vec4u>(v * w + v) & vec4u(7u))[id.x]] = 2.0;',
    widths: 'let f = frexp(v.x * w.x + w.y); let g = frexp(v.xy * w.xy + w.zw); o[id.x] = f.fract + g.fract.y;',
    alike: 'var p = array<packed_one, 2>(packed_one(v.x * w.x + w.y, 1.0), packed_one(v.y, 2.0)); o[id.x] = p[id.y & 1u].a + atomic_mix(v.x, bitcast<vec2u>(v.xy * w.xy + w.zw));',
    chosen: 'switch u32(v.x * w.x + w.y) { default: { switch i32(id.x) { case 1: { o[id.x] = 1.0; } default: { o[id.x] = 2.0; } } } case 1u, 2u: { o[id.x] = 3.0; } }',
    parts: 'let m = mat4x3f(v.xyz, w.xyz, v.yzw, w.yzw); o[id.x] = (v * w + v).y + (v * 2.0 + w)[id.y & 3u] + (m * (v * w + 1.0)).z + normalize(v.xyz * 2.0 + 1.0).x;',
    held: 'n = i32(held.v[0] * 2.0 + 1.0) + 1; held.v[id.x] = f32(n);',
    sizes: 'for (var level = 1; level < 4; level++) { o[id.x] = f32(textureDimensions(t, level - 1).x) * v.x + 1.0; }',
    places: 'textureStore(pic, bitcast<vec2i>(v.xy), v); textureStore(pic, bitcast<vec2i>(v.xy * w.xy + v.zw), v);',
  };
  const code = `${HEAD}${Object.entries(inside).map(([n, x]) => `@compute @workgroup_size(1) fn in_${n}(@builtin(global_invocation_id) id: vec3u) { let v = i[id.x]; let w = i[id.y]; ${x} }`).join('\n')}
struct Deep { @location(0) c: vec4f, @builtin(frag_depth) d: f32 }
@fragment @early_depth_test(greater_equal) fn deep(@builtin(position) p: vec4f) -> Deep { return Deep(p * 0.1 + 0.2, p.x * 0.1 + 0.2); }
@group(0) @binding(6) var ds: texture_depth_2d_array;
@group(0) @binding(7) var dc: texture_depth_cube;
@group(0) @binding(8) var sc: sampler_comparison;
@fragment fn shaded(@location(0) p: vec2f) -> @location(0) vec4f { return vec4f(textureSampleCompareLevel(ds, sc, p * 2.0 + 1.0, i32(p.x * 3.0 + 0.5), p.y * 0.5 + 0.1), textureSampleCompareLevel(dc, sc, vec3f(p * 2.0 + 1.0, 1.0), p.y * 0.5 + 0.1), 0.0, 1.0); }
@fragment fn offset(@location(0) p: vec2f) -> @location(0) vec4f { return textureSample(t, s, p * 2.0 + 1.0, vec2i(1, -1)); }
@vertex fn same(@location(0) p: vec4f) -> @invariant @builtin(position) vec4f { return p * 2.0 + 1.0; }`;
  const on = works(listed(code, { noContraction: ['glsl'] }, '--formats', 'glsl'));
  for (const id of [...Object.keys(inside).map((n) => `in_${n}`), 'deep', 'offset', 'shaded', 'same']) {
    const seen = khronos(on.out, id, id.startsWith('in_') ? 'comp' : id === 'same' ? 'vert' : 'frag');
    assert.deepEqual(seen.steps.filter((x) => !seen.marked.includes(x)), [], id);
  }
  const names = on.text('s.in_names.glsl').match(/ (\w+) = (?=.*;$)/gm).map((x) => x.trim()).filter((x) => x.startsWith('bgame_exact'));
  assert.equal(new Set(names).size, names.length);
});

test('noContraction for some formats leaves the others alone', () => {
  const formats = ['spv', 'dxil', 'dxbc', 'glsl'], of = (x) => { const r = works(listed(STEPS, { noContraction: x })); return { r, files: Object.fromEntries(formats.map((f) => [f, readdirSync(r.out).filter((n) => n.endsWith(`.${f}`)).map((n) => readFileSync(join(r.out, n)).toString('hex'))])) }; };
  const on = of(true), off = of(false), built = formats.filter((f) => on.files[f].length);
  assert.ok(built.includes('spv') && built.includes('glsl'));
  for (const some of [['spv', 'dxil'], ['glsl'], ['dxbc']]) {
    const { r, files } = of(some);
    assert.deepEqual(r.map('s').noContraction, some);
    for (const f of built) {
      assert.deepEqual(files[f], (some.includes(f) ? on : off).files[f], `${some}: ${f}`);
      assert.notDeepEqual(on.files[f], off.files[f], f);
    }
  }
  assert.equal(of(['glsl', 'dxbc', 'dxil', 'spv']).r.map('s').noContraction, true);
});

test('what noContraction can not do is refused', () => {
  fails(listed(STEPS, { noContraction: ['spv', 'spirv'] }), /"noContraction" of s\.wgsl: there is no format "spirv", only spv, dxil, dxbc, glsl/);
  fails(listed(STEPS, { noContraction: [] }), /"noContraction" of s\.wgsl must be true, false or a list of formats/);
  fails(listed(STEPS, { noContraction: 'yes' }), /"noContraction" of s\.wgsl must be true, false or a list of formats/);
  for (const line of ['unheard.of = a * b + c;', 'a * b + c;', 'while(a * b + c < 1.0) {']) assert.throws(() => exactGlsl(`#version 460 core\nvoid main() {\n    ${line}\n}\n`), OddStep, line);
  assert.throws(() => exactGlsl('#version 460 core\nunheard {\n'), OddStep);
  assert.throws(() => exactGlsl('#version 460 core\nvoid main() {\n    float a = unheard(b * c + d);\n}\n'), /does not know: unheard\(/);
});

test('in GLSL, an array of an invocation\'s own lies in shared memory in a compute shader', () => {
  const code = `struct Node { at: vec3f, k: u32, on: bool, m: array<vec2f, 2> }
var<private> list: array<u32, 16>;
var<private> nodes: array<Node, 8>;
var<private> grid: array<array<f32, 3>, 4>;
var<private> begun: array<f32, 4> = array<f32, 4>(2.5, 2.5, 2.5, 2.5);
var<private> several: array<f32, 2> = array<f32, 2>(1.0, 2.0);
var<private> large: array<vec4f, 64>;
var<private> whole: array<f32, 4>;
var<private> known: array<f32, 4>;
var<workgroup> turns: atomic<u32>;
@group(0) @binding(0) var<storage, read_write> o: array<vec4f>;
fn sum(a: array<f32, 4>) -> f32 { return a[0] + a[3]; }
fn walk(i: u32, k: u32) -> f32 {
  list[i % 16u] = k; list[list[i % 16u] % 16u] += 2u;
  nodes[i % 8u].at = vec3f(f32(i)); nodes[i32(i) % 8].m[i % 2u].y = 3.0; grid[i % 4u][list[i % 16u] % 3u] = f32(i) * 1.5 + 0.25;
  whole[i % 4u] = 1.0; known[1] = 2.0; large[i % 64u] = vec4f(1.0);
  if (nodes[(i + 3u) % 8u].on) { return 9.0; }
  return nodes[i % 8u].at.x + grid[i % 4u][1] + begun[i % 4u] + several[i % 2u] + sum(whole) + known[1] + large[i % 7u].x + f32(list[(i + 1u) % 16u]);
}
@compute @workgroup_size(8, 4) fn go(@builtin(global_invocation_id) id: vec3u) { atomicAdd(&turns, 1u); o[id.x] = vec4f(walk(id.x, id.y)); }
@fragment fn paint(@builtin(position) p: vec4f) -> @location(0) vec4f { return vec4f(walk(u32(p.x), 1u)); }`;
  for (const noContraction of [false, true]) {
    const r = works(listed(code, { noContraction })), glsl = r.text('s.go.glsl');
    for (const line of ['shared uint list[512];', 'shared Node nodes[256];', 'shared float grid[128][3];', 'shared float begun[128];']) assert.ok(glsl.includes(`\n${noContraction ? 'precise ' : ''}${line}\n`), line);
    assert.match(glsl, /\nvoid main\(\) \{\n    for \(uint own_place = 0u; own_place < 16u; own_place\+\+\) list\[own_place \* 32u \+ gl_LocalInvocationIndex\] = 0u;\n/);
    assert.match(glsl, / begun\[own_place \* 32u \+ gl_LocalInvocationIndex\] = 2\.5;/);
    assert.match(glsl, /    several\[|= several\[\(/);
    // The places in the list that name others.
    assert.equal(many(glsl, /\blist\[(?!512\])/g), many(glsl, /\blist\[[^\]]* \* 32u \+ gl_LocalInvocationIndex\]/g));
    for (const [name, why] of [['large', `takes 32768 bytes for a group, and OpenGL promises ${SHARED} of shared memory, of which 16400 are taken`], ['several', 'begins with several values'], ['whole', 'is used as a whole']]) {
      assert.ok(r.stdout.includes(`s, go, glsl: ${name} stays an array of each invocation's own, which can be slow in OpenGL: it ${why}`), `${name}: ${r.stdout}`);
      assert.doesNotMatch(glsl, new RegExp(`shared \\w+ ${name}\\b`));
    }
    assert.doesNotMatch(glsl, /shared \w+ known/);
    assert.doesNotMatch(r.text('s.paint.glsl'), /shared|own_place/);
    assert.doesNotMatch(r.stdout, /paint|known/);
  }
  // Counted as std430 has it, with every index looked at.
  const held = works(one(`enable wgpu_f64;
struct Q { a: f32, b: f32, c: u32, d: u32 }
struct D { f: f32, d: vec3<f64> }
struct Held { list: array<u32, 32>, top: u32 }
var<private> small: array<Q, 16>;
var<private> wide: array<D, 160>;
var<private> inner: array<array<f32, 32>, 2>;
var<private> held: Held;
var<private> given: array<f32, 8>;
@group(0) @binding(0) var<storage, read_write> o: array<f32>;
fn push(q: ptr<private, array<f32, 8>>, i: u32) { (*q)[i & 7u] = 3.0; }
@compute @workgroup_size(8, 8) fn quads(@builtin(global_invocation_id) id: vec3u) { small[id.x & 15u].a = 3.0; o[id.x] = small[id.y & 15u].a; }
@compute @workgroup_size(4) fn doubles(@builtin(global_invocation_id) id: vec3u) { wide[id.x % 160u].f = 3.0; o[id.x] = wide[id.y % 160u].f; }
@compute @workgroup_size(4) fn others(@builtin(global_invocation_id) id: vec3u) { inner[1][id.x & 31u] = 1.0; held.list[id.x & 31u] = 2u; push(&given, id.x); o[id.x] = inner[1][id.y & 31u] + f32(held.list[3]) + given[2]; }`, '--formats', 'glsl'));
  assert.match(held.text('s.quads.glsl'), /\nshared Q small\[1024\];\n/);
  assert.match(held.text('s.others.glsl'), /\nshared float inner\[8\]\[32\];\n/);
  assert.match(held.text('s.others.glsl'), /inner\[1 \* 4u \+ gl_LocalInvocationIndex\]\[\(/);
  for (const line of ['doubles, glsl: wide stays an array of each invocation\'s own, which can be slow in OpenGL: it takes 40960 bytes', 'others, glsl: the array in held stays an array of each invocation\'s own, which can be slow in OpenGL: it lies in a struct', 'others, glsl: given stays an array of each invocation\'s own, which can be slow in OpenGL: it is used as a whole']) assert.ok(held.stdout.includes(line), `${line}\n${held.stdout}`);
  const plain = '#version 460 core\nlayout(local_size_x = 8, local_size_y = 1, local_size_z = 1) in;\n\nvoid main() {\n    return;\n}\n';
  assert.deepEqual(sharedGlsl(plain), { text: plain, left: [] });
});

/** A query beside loads from a texture, one of them from a mip that isn't known, and an entry point without any. */
const RAYS = `enable wgpu_ray_query;
@group(0) @binding(0) var<storage, read_write> o: array<vec4f>;
@group(1) @binding(3) var world: acceleration_structure;
@group(1) @binding(4) var picture: texture_2d<f32>;
@compute @workgroup_size(8, 8) fn look(@builtin(global_invocation_id) id: vec3u) {
  var near = 0.0;
  for (var i = 0u; i < 8u; i++) {
    var q: ray_query;
    rayQueryInitialize(&q, world, RayDesc(RAY_FLAG_NONE, 0xffu, 0.0, 9.0, vec3f(id), vec3f(0, 0, 1)));
    while (rayQueryProceed(&q)) {}
    near = near * 0.5 + rayQueryGetCommittedIntersection(&q).t;
  }
  o[id.x] = textureLoad(picture, id.xy, i32(id.x)) + textureLoad(picture, id.xy, 0) * near;
}
@compute @workgroup_size(8, 8) fn plain(@builtin(global_invocation_id) id: vec3u) { for (var i = 0u; i < id.x; i++) { o[i] = vec4f(f32(i)); } }
`, WITH_RAYS = { formats: ['spv', 'dxil'] };

test('ray queries in SPIR-V and DXIL, with their own binding, shader model and counters', () => {
  const r = works(listed(RAYS, WITH_RAYS, '--no-spirv-opt')), map = r.map('s'), [look, plain] = map.entries, world = map.bindings.find((b) => b.name === 'world');
  assert.deepEqual(world, { group: 1, binding: 3, name: 'world', kind: 'rayScene', stages: ['compute'], vulkan: { set: 1, binding: 3 }, d3d12: { register: 't', index: 3, space: 1 } });
  // It takes no slot from the others.
  assert.deepEqual(map.bindings.find((b) => b.name === 'picture').d3d11, { register: 't', slot: 0 });
  assert.deepEqual([look.capabilities, plain.capabilities], [['RayQuery'], undefined]);
  for (const e of [look, plain]) assert.deepEqual(Object.keys(e.files), windows ? ['spv', 'dxil'] : ['spv']);
  assert.ok(!readdirSync(r.out).some((f) => /glsl|dxbc/.test(f)));
  // Counters stay where there are rays, and only there. Checks of loads go in both.
  const spv = (x, id) => counted(readFileSync(join(x.out, `s.${id}.spv`))), ALL = 155, a = spv(r, 'look');
  assert.deepEqual([a[ALL], a[QUERIES.levels], a[QUERIES.sizeOfMip], spv(r, 'plain')[ALL]], [2, 1, undefined, undefined]);
  const off = works(listed(RAYS, { ...WITH_RAYS, keepLoopCounters: false }, '--no-spirv-opt'));
  assert.equal(spv(off, 'look')[ALL], undefined);
  assert.ok(spv(works(listed(RAYS, { ...WITH_RAYS, keepLoopCounters: true }, '--no-spirv-opt')), 'plain')[ALL] > 0);
  // The two settings that change the code, and the passes, go with it. `spirv-val` looks at what comes out, below.
  works(listed(RAYS, { ...WITH_RAYS, noContraction: true }));
  if (!windows) return;
  assert.match(r.text('s.look.dxil.hlsl'), /RaytracingAccelerationStructure world : register\(t3, space1\);/);
  assert.match(r.text('s.look.dxil.hlsl'), /loop_bound/);
  assert.doesNotMatch(off.text('s.look.dxil.hlsl') + r.text('s.plain.dxil.hlsl'), /loop_bound/);
  // The profile stands two words before the last "DXIL": the minor number in the low half byte, the major one above it.
  const model = (id) => { const b = readFileSync(join(r.out, `s.${id}.dxil`)), v = b.readUInt32LE(b.lastIndexOf('DXIL') - 8); return [(v >> 4) & 15, v & 15]; };
  assert.deepEqual([model('look'), model('plain')], [[6, 5], [6, 0]]);
});

test('ray queries are refused where an API has none', () => {
  fails(one(RAYS, '--formats', 'glsl'), /s\.wgsl:5: s, look, glsl: OpenGL has no ray queries\. Say "formats": \["spv","dxil"\] for this shader in the list, and it gets no glsl/);
  fails(listed(RAYS, { entries: ['plain'] }, '--formats', 'glsl'), /s\.wgsl:15: s, plain, glsl: a file that enables ray queries gives no glsl/);
  if (windows) fails(one(RAYS, '--formats', 'spv,dxbc'), /s, look, dxbc: Direct3D 11 has no ray queries/);
  if (windows) fails(listed(RAYS, { entries: ['plain'] }, '--formats', 'spv,dxbc'), /s, plain, dxbc: a file that enables ray queries gives no dxbc/);
});

test('a shader of a list can have some formats alone', () => {
  const r = works(listed(LEAVES, { formats: ['spv'] }));
  assert.deepEqual(r.map('s').entries.map((e) => Object.keys(e.files)), [['spv'], ['spv'], ['spv']]);
  assert.ok(readdirSync(r.out).every((f) => /\.(spv|json)$/.test(f)));
  // One that gets nothing has its map all the same, so that a backend finds out what it lacks.
  const none = listed(LEAVES, { formats: ['spv'] }, '--formats', 'glsl');
  assert.equal(none.status, 0, none.stderr);
  assert.deepEqual([readdirSync(none.out), none.map('s').entries[0].files], [['s.json'], {}]);
  fails(listed(LEAVES, { formats: ['spirv'] }), /"formats" of s\.wgsl: there is no format "spirv", only spv, dxil, dxbc, glsl/);
  for (const wrong of [[], 'spv', null]) fails(listed(LEAVES, { formats: wrong }), /"formats" of s\.wgsl must be a list of formats/);
});

test('spirv-val takes all SPIR-V of these tests, and it is bound as the map says', async () => {
  const files = built.flatMap((out) => readdirSync(out).filter((f) => f.endsWith('.json')).flatMap((f) => { const map = JSON.parse(readFileSync(join(out, f), 'utf8')); return map.entries.filter((e) => e.files.spv).map((e) => ({ map, e, file: join(out, e.files.spv) })); }));
  assert.ok(files.length > 10);
  await each(files, async ({ map, e, file }) => {
    await run(spirvTool('spirv-val'), ['--target-env', 'vulkan1.1', file]);
    // There are no names in it, so what goes by them is left out.
    const r = reflect(readFileSync(file), { get: () => ({}) }), told = ({ group, binding, kind, access, dimension, sample }) => ({ group, binding, kind, access, dimension, sample });
    assert.deepEqual([r.name, r.stage, r.workgroup, r.bindings.map(told)], [e.name, e.stage, e.workgroup, e.bindings.map((i) => told(map.bindings[i]))], file);
  });
});

test('a look at mip 0 of a list or a cube of depths takes the extension or does without', () => {
  const NAMES = `@group(0) @binding(0) var flat_: texture_depth_2d;
@group(0) @binding(1) var list: texture_depth_2d_array;
@group(0) @binding(2) var cube: texture_depth_cube;
@group(0) @binding(3) var cubes: texture_depth_cube_array;
@group(0) @binding(4) var less: sampler_comparison;
@group(0) @binding(5) var color: texture_2d_array<f32>;
@group(0) @binding(6) var usual: sampler;
`;
  const go = (what) => { const r = works(one(`${NAMES}fn at(maps: texture_depth_2d_array, x: vec2f) -> f32 { return textureSampleCompareLevel(maps, less, x, 1, 0.25); }
fn hue(maps: texture_2d_array<f32>, x: vec2f) -> f32 { return textureSampleGrad(maps, usual, x, 1, vec2f(0), vec2f(0)).x; }
@fragment fn draw(@location(0) x: vec4f) -> @location(0) vec4f { return vec4f(${what}); }
@compute @workgroup_size(1) fn work(@builtin(global_invocation_id) id: vec3u) { let x = vec4f(vec4u(id, 1)); _ = ${what}; }
`, '--formats', 'glsl')); return [r.text('s.draw.glsl'), r.text('s.work.glsl')]; };
  const KINDS = [
    ['textureSampleCompareLevel(list, less, x.xy, 1, x.z)', 'list', '(t, p) textureLod(t, p, 0.0)', '(t, p) textureGrad(t, p, vec2(0.0), vec2(0.0))'],
    ['at(list, x.xy)', 'list', '(t, p) textureLod(t, p, 0.0)', '(t, p) textureGrad(t, p, vec2(0.0), vec2(0.0))'],
    ['textureSampleCompareLevel(list, less, x.xy, 1, x.z, vec2i(1, 2))', 'list_offset', '(t, p, o) textureLodOffset(t, p, 0.0, o)', '(t, p, o) textureGradOffset(t, p, vec2(0.0), vec2(0.0), o)'],
    ['textureSampleCompareLevel(cube, less, x.xyz, x.w)', 'cube', '(t, p) textureLod(t, p, 0.0)', '(t, p) textureGrad(t, p, vec3(0.0), vec3(0.0))'],
    ['textureSampleCompareLevel(cubes, less, x.xyz, 1, x.w)', 'cubes', '(t, p, depth) textureLod(t, p, depth, 0.0)', '(t, p, depth) texture(t, p, depth)'],
  ];
  const checked = (text, kinds) => {
    assert.ok(!text.includes(': require'));
    const [, has, not] = /#extension GL_EXT_texture_shadow_lod : enable\n#ifdef GL_EXT_texture_shadow_lod\n([\s\S]*?)#else\n([\s\S]*?)#endif\n/.exec(text), code = text.slice(text.indexOf('#endif'));
    const lines = (at) => [...new Set(kinds.map((k) => `#define bgame_shadow_${k[1]}${k[at]}`))].sort();
    assert.deepEqual([has.trim().split('\n').sort(), not.trim().split('\n').sort()], [lines(2), lines(3)]);
    for (const k of kinds) assert.match(code, new RegExp(`bgame_shadow_${k[1]}\\(`));
    return code;
  };
  for (const k of KINDS) for (const text of go(k[0])) assert.doesNotMatch(checked(text, [k]), /texture(Lod|Grad)/);
  // With lists of cubes naga writes all of them in another way.
  for (const text of go(KINDS.map((k) => k[0]).join(' + '))) checked(text, KINDS);
  // Neither one map nor colors need it, though their calls look alike.
  for (const text of go('textureSampleCompareLevel(flat_, less, x.xy, x.z) + textureSampleCompareLevel(flat_, less, x.xy, x.z, vec2i(1, 2)) + hue(color, x.xy)')) { assert.doesNotMatch(text, /shadow_lod|bgame_shadow/); assert.match(text, /textureGrad\(maps\w*, vec3\([^)]*\), vec2\(0\.0\), vec2\(0\.0\)\)/); }
  const odd = (call) => () => shadowGlsl(`#version 460 core\nuniform sampler2DArrayShadow m;\nvoid main() {\n    float x = ${call};\n}\n`);
  assert.throws(odd('textureGrad(m, vec4(1.0), vec2(1.0), vec2(0.0))'), OddShadow);
  assert.throws(odd('textureLod(m, vec4(1.0), 2.0)'), OddShadow);
  assert.match(odd('textureGrad(m, vec4(textureGrad(m, vec4(1.0), vec2(0.0), vec2(0.0))), vec2(0.0), vec2(0.0))')(), /= bgame_shadow_list\(m, vec4\(bgame_shadow_list\(m, vec4\(1\.0\)\)\)\);/);
});

test('OpenGL takes all GLSL of these tests', (t) => {
  // Mesa's software driver, in WSL on Windows.
  const inside = (path) => (windows ? path.replaceAll('\\', '/').replace(/^([A-Z]):/i, (_, d) => `/mnt/${d.toLowerCase()}`) : path), command = [...(windows ? ['wsl'] : []), 'python3'];
  const all = join(folder, 'all-glsl');
  mkdirSync(all);
  let many = 0;
  built.forEach((out, i) => { for (const f of readdirSync(out).filter((f) => f.endsWith('.glsl'))) { copyFileSync(join(out, f), join(all, `${i}.${f}`)); many++;
    // As a driver without the extension sees it.
    const text = readFileSync(join(out, f), 'utf8'), without = text.replaceAll('GL_EXT_texture_shadow_lod', 'GL_EXT_that_nobody_has');
    if (without !== text) { writeFileSync(join(all, `${i}.without.${f}`), without); many++; }
  } });
  assert.ok(many > 10);
  const has = spawnSync(command[0], [...command.slice(1), '-c', 'import ctypes; ctypes.CDLL("libEGL.so.1")'], { encoding: 'utf8' });
  if (has.status !== 0) { t.skip(`no python3 with Mesa's libEGL${windows ? ' in WSL' : ''}`); return; }
  const r = spawnSync(command[0], [...command.slice(1), inside(join(here, 'check-gl.py')), inside(all)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`^${many} files, 0 pairs, 0 failed`, 'm'));
});
