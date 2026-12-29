// A first start, with nothing in the driver's cache: node examples/start/cold.mjs [rounds] [vulkan,d3d12,d3d11,opengl]
//
// Writes 31 shaders into build/start, two of them many times as long as the others, and new ones each time, since a driver
// may know a shader by its code. Then it runs copies of the program with names that no driver has seen, and prints the
// middle of all rounds. BLOOD names the compiler if it isn't the one of tools/blood-version.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const rounds = Number(process.argv[2] ?? 5);
const apis = (process.argv[3] ?? 'vulkan,d3d12,d3d11,opengl').split(',');
const work = join(root, 'build/start');
const blood = process.env.BLOOD ?? join(homedir(), `.local/blood-${readFileSync(join(root, 'tools/blood-version'), 'utf8').trim()}/bin/blood.exe`);

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
execFileSync(blood, ['build', 'start.main', '-o', join(work, 'start.exe')], { cwd: root, stdio: 'inherit' });

/** So many steps that a compiler can't fold, each with a branch. */
function steps(count, salt) {
  let code = '';
  for (let i = 0; i < count; i++) {
    const [a, b] = [(((i * 7919 + salt) % 9973) / 997).toFixed(5), (((i * 104729 + salt) % 9967) / 991).toFixed(5)];
    code += `  v = vec4f(sin(v.y * ${a} + v.w), cos(v.x + ${b}), fract(v.z * ${b} + v.x), v.w * 0.5 + sqrt(abs(v.y)));\n`;
    if (i % 4 === 0) code += `  if (v.x > ${(i % 10) / 10}) { v = v.wzyx + ${a}; } else { v = v * ${b}; }\n`;
  }
  return code;
}
const lengths = [900, 800];
const long = (i) => lengths[i] ?? 60 + (i * 37) % 60;

const rows = [];
for (let round = 0; round < rounds; round++) {
  for (const api of apis) for (const how of round % 2 ? ['once', 'turns'] : ['turns', 'once']) {
    const name = `start-${process.pid}-${round}-${api}-${how}`;
    const folder = join(work, name), salt = Math.floor(Math.random() * 9000);
    mkdirSync(folder);
    const files = [];
    const put = (file, code) => { files.push(join(folder, `${file}.wgsl`)); writeFileSync(files.at(-1), code); };
    for (let i = 0; i < 11; i++) put(`work${i}`, `@group(0) @binding(0) var<storage, read_write> out: array<vec4f>;
@compute @workgroup_size(8) fn work(@builtin(global_invocation_id) id: vec3u) {\n  var v = vec4f(vec3f(id), 1.0);\n${steps(long(i), salt + i)}  out[id.x] = v;\n}\n`);
    for (let i = 0; i < 20; i++) put(`draw${i}`, `@vertex fn cover(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0); }
@fragment fn paint(@builtin(position) at: vec4f) -> @location(0) vec4f {\n  var v = at;\n${steps(long(i + 11), salt + 100 + i)}  return v;\n}\n`);
    const format = { vulkan: 'spv', d3d12: 'dxil', d3d11: 'dxbc', opengl: 'glsl' }[api];
    execFileSync('node', [join(root, 'tools/shaders/build.mjs'), '--out', folder, '--formats', format, '--no-cache', ...files], { stdio: ['ignore', 'ignore', 'inherit'] });
    copyFileSync(join(work, 'start.exe'), join(work, `${name}.exe`));
    const r = spawnSync(join(work, `${name}.exe`), [api, how, folder], { encoding: 'utf8' });
    if (r.status !== 0) { console.error(`${api} ${how}: ${r.stderr}`); process.exit(1); }
    rows.push({ api, how, ...JSON.parse(r.stdout) });
  }
}
const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1];
console.log('| | one after another, ms | at once, ms | longest without a picture, ms | pictures | first use of all, ms |\n|---|---|---|---|---|---|');
for (const api of apis) {
  const of = (how, what) => middle(rows.filter((r) => r.api === api && r.how === how).map((r) => r[what]));
  console.log(`| ${api} | ${of('turns', 'ms').toFixed(0)} | ${of('once', 'ms').toFixed(0)} | ${of('once', 'still').toFixed(0)} | ${of('once', 'pictures')} | ${of('once', 'first').toFixed(0)} |`);
}
