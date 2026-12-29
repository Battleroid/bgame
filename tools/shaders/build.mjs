// WGSL to what the four backends load, offline: SPIR-V (Vulkan), DXIL (D3D12), DXBC (D3D11), GLSL 4.60 (OpenGL), and a JSON for
// each shader that says where everything is bound. How to use it, and the binding map: docs/guide/shaders.md.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { OddStep, exactGlsl, exactSpirv } from './exact.mjs';
import { globalsOf } from './module.mjs';
import { OddLoad, checkedMips } from './loads.mjs';
import { OddLoop, plainGlsl, uncountedHlsl, uncountedSpirv } from './loops.mjs';
import { passesFor, spirvTool } from './optimize.mjs';
import { sharedGlsl } from './own.mjs';
import { OddShadow, shadowGlsl } from './shadow.mjs';
import { reflect } from './spirv.mjs';

/** What is done to naga's code goes by how exactly this version writes them. */
const NAGA = '31.0.1';
const FORMATS = ['spv', 'dxil', 'dxbc', 'glsl'];
const PROFILES = { vertex: 'vs', fragment: 'ps', compute: 'cs' };
const EXTENSIONS = { vertex: 'vert', fragment: 'frag', compute: 'comp' };
const KITS = 'C:/Program Files (x86)/Windows Kits/10/bin';
/** Where first vertex and first instance are for D3D: a register space far from any group, and the last slot of D3D11. */
const DRAW_SPACE = 15, DRAW_SLOT = 13;
/** What has ray queries. Direct3D 11 and OpenGL have nothing like them. */
const WITH_RAYS = ['spv', 'dxil'];
/** Direct3D 11.0 has so many of each for one stage. The last constant buffer is ours. */
const D3D11 = { b: 13, t: 128, s: 16, u: 8 };
/** A depth texture that is not only compared with has a second name in GLSL, at this binding and up. WebGPU allows none so high. */
const LOADED = 10000;

class Trouble extends Error {}

const HELP = `node tools/shaders/build.mjs --out <folder> [options] <shaders.json | file.wgsl ...>

  --out <folder>       where the results go
  --include <folder>   where else included files are looked for (repeatable)
  --formats <list>     of ${FORMATS.join(',')}; all by default
  --only <list>        only shaders of these names
  --jobs <n>           so many compilers at once; as many as there are cores by default
  --timeout <s>        how long one compiler may take; 900, as fxc needs minutes for the largest
  --dxc, --fxc, --naga <file>   another compiler than the one that is found
  --spirv-opt <file>   another spirv-opt than that of the Vulkan SDK or in PATH
  --no-spirv-opt       leave naga's SPIR-V as it is, which can be slower on the card
  --keep-loop-counters leave naga's counters in, which end every loop after 2^64 turns and make it slower
  --keep-load-checks   leave naga's checks in, which ask a texture for its size before every load, in SPIR-V and GLSL
  --cache <folder>     what dxc, fxc and spirv-opt gave for the same before; in the system's temporary folder by default
  --no-cache           compile all anew
  --keep               write the HLSL beside its results, too
  --report <file>      what each step gave and how long it took, as JSON`;

// --- WGSL ---------------------------------------------------------------------------------------------------------------

/** A file with what it includes, and where each piece came from. `instead` puts other files in the place of some; those it did are put into `took`. */
function assemble(file, folders, instead, took, parents = []) {
  const path = folders.map((f) => resolve(f, file)).find(existsSync);
  if (!path) throw new Trouble(`${parents.at(-1) ?? 'shaders'}: cannot find ${file} (looked in ${folders.join(', ')})`);
  if (parents.includes(path)) throw new Trouble(`${parents.at(-1)}: ${file} includes itself`);
  const pieces = [];
  let line = 1;
  readFileSync(path, 'utf8').split(/^\/\/ include: (\S+)\r?$/m).forEach((part, i) => {
    if (i % 2) {
      if (Object.hasOwn(instead, part)) took.add(part);
      pieces.push(...assemble(instead[part] ?? part, [dirname(path), ...folders], instead, took, [...parents, path]));
    }
    else { pieces.push({ text: part, path, line }); line += part.split('\n').length - 1; }
  });
  return pieces;
}
/** The same text, all comments blank. */
function uncommented(code) {
  let out = '';
  for (let i = 0, deep = 0; i < code.length;) {
    const two = code.slice(i, i + 2);
    if (!deep && two === '//') { const end = code.indexOf('\n', i), to = end < 0 ? code.length : end; out += ' '.repeat(to - i); i = to; }
    else if (two === '/*' || (deep && two === '*/')) { deep += two === '/*' ? 1 : -1; out += '  '; i += 2; }
    else { out += deep && code[i] !== '\n' ? ' ' : code[i]; i++; }
  }
  return out;
}
/** Which file and line each line of the whole is. */
function linesOf(pieces) {
  const lines = [];
  let fresh = true;
  for (const { text, path, line } of pieces) text.split('\n').forEach((part, i, all) => {
    if (fresh && (part || i < all.length - 1)) { lines.push(`${path}:${line + i}`); fresh = false; }
    if (i < all.length - 1) fresh = true;
  });
  return lines;
}

/** Where the bracket that opens at `from` closes, and what is in it, cut at its commas. */
function inside(code, from) {
  const parts = [];
  let deep = 0, begin = from + 1;
  for (let i = from; ; i++) {
    if ('([{'.includes(code[i])) deep++;
    else if (')]}'.includes(code[i]) && !--deep) { parts.push(code.slice(begin, i).trim()); return { parts, end: i + 1 }; }
    else if (code[i] === ',' && deep === 1) { parts.push(code.slice(begin, i).trim()); begin = i + 1; }
    else if (code[i] === undefined) throw new Trouble('a bracket does not close');
  }
}
/**
 * GLSL can do nothing with a depth texture but compare. So whatever loads, measures or samples one without comparing gets a second
 * name for it, as a texture of plain numbers, and only comparing keeps the first. In OpenGL both are the same texture, on two units.
 */
function plainDepth(code) {
  const calls = { textureLoad: '.x', textureSample: '.x', textureSampleLevel: '.x', textureGather: '', textureDimensions: '', textureNumLayers: '', textureNumLevels: '' };
  for (const [, group, binding, name, kind] of code.matchAll(/@group\((\d+)\)\s*@binding\((\d+)\)\s*var (\w+): texture_depth_(2d|2d_array|cube|cube_array);/g)) {
    let used = false;
    for (const [call, value] of Object.entries(calls)) {
      const start = new RegExp(`\\b${call}\\(\\s*${name}\\b`, 'g');
      for (let m; (m = start.exec(code));) {
        const { parts, end } = inside(code, m.index + call.length);
        parts[0] = `${name}_loaded`;
        if (call === 'textureGather') parts.unshift('0');
        // The level is a whole number for depths, and a broken one for all else.
        if (call === 'textureSampleLevel') { const at = kind.endsWith('array') ? 4 : 3; parts[at] = `f32(${parts[at]})`; }
        code = `${code.slice(0, m.index)}${call}(${parts.join(', ')})${value}${code.slice(end)}`;
        used = true;
      }
    }
    if (used) code += `\n@group(${group}) @binding(${LOADED + Number(binding)}) var ${name}_loaded: texture_${kind}<f32>;\n`;
  }
  for (const m of code.matchAll(/\bfn \w+\(([^{]*)\{/g)) {
    const body = code.slice(m.index, code.indexOf('\n}', m.index));
    for (const [, own] of m[1].matchAll(/(\w+): texture_depth_\w+/g)) if (Object.keys(calls).some((call) => new RegExp(`\\b${call}\\(\\s*${own}\\b`).test(body))) throw new Trouble(`${own}: OpenGL can only compare with a depth texture that is a parameter of a function. Name the global in its place`);
  }
  return code;
}

// --- Where things are bound -------------------------------------------------------------------------------------------

const place = (b) => `${b.group} ${b.binding}`;
const LETTER = { uniform: 'b', sampler: 's', texture: 't', rayScene: 't', storageTexture: 'u' };
const letterOf = (b) => LETTER[b.kind] ?? (b.access === 'read' ? 't' : 'u');

/** One map for all entry points of a shader. Vulkan and D3D12 keep group and binding; D3D11 and OpenGL count from 0, in order of group and binding. */
function bindingMap(entries) {
  const all = new Map(), units = new Map(), counts = {}, slots = new Map();
  /** Two globals at one binding, for different entry points, share a slot: what is bound there goes to either. */
  const next = (what, b) => { const key = `${what} ${place(b)}`; if (!slots.has(key)) slots.set(key, counts[what] = (counts[what] ?? -1) + 1); return slots.get(key); };
  for (const { seen } of entries) {
    for (const b of seen.bindings) {
      const key = `${place(b)} ${b.name}`, known = all.get(key);
      if (!known) all.set(key, { ...b, stages: [seen.stage] });
      else { known.filtered ||= b.filtered; if (!known.stages.includes(seen.stage)) known.stages.push(seen.stage); }
    }
    for (const { texture, sampler } of seen.pairs) units.set(`${place(texture)} ${sampler ? place(sampler) : '-'}`, { texture: [texture.group, texture.binding], sampler: sampler ? [sampler.group, sampler.binding] : null });
  }
  const from = (a, b) => a[0] - b[0] || a[1] - b[1];
  const glUnits = [...units.values()].sort((a, b) => from(a.texture, b.texture) || from(a.sampler ?? [-1, 0], b.sampler ?? [-1, 0])).map((u, unit) => ({ unit, ...u }));
  const bindings = [...all.values()].sort((a, b) => a.group - b.group || a.binding - b.binding || (a.name < b.name ? -1 : 1)).map(({ filtered, comparison, glsl, stages, ...b }) => {
    const letter = letterOf(b), kind = { uniform: 'uniform', storage: 'storage', storageTexture: 'image' }[b.kind];
    return {
      ...b, ...(b.kind === 'texture' && { filtered }), ...(b.kind === 'sampler' && { comparison }), stages: Object.values(PROFILES).map((p) => Object.keys(PROFILES).find((s) => PROFILES[s] === p)).filter((s) => stages.includes(s)),
      vulkan: { set: b.group, binding: b.binding }, d3d12: { register: letter, index: b.binding, space: b.group },
      ...(b.kind !== 'rayScene' && { d3d11: { register: letter, slot: next(letter, b) },
        gl: kind ? { [kind]: next(kind, b) } : { units: glUnits.filter((u) => String(b.kind === 'sampler' ? u.sampler : u.texture) === String([b.group, b.binding])).map((u) => u.unit) } }),
    };
  });
  return { bindings, glUnits, counts };
}

// --- What naga leaves open --------------------------------------------------------------------------------------------

/**
 * naga's HLSL for registers of our own. It reaches samplers through a heap and a list of numbers for each group, as wgpu needs it; here
 * each is a register like all else. And D3D counts vertices and instances from 0 whatever a draw begins with, unlike WGSL.
 */
function hlsl(code, { bindings }, stage, eleven) {
  const at = (letter, group, binding) => {
    const b = bindings.find((x) => letterOf(x) === letter && x.group === group && x.binding === binding);
    if (!b) throw new Trouble(`naga wrote a register that no binding has: ${letter}${binding}, space${group}`);
    return eleven ? `register(${letter}${b.d3d11.slot})` : `register(${letter}${binding}, space${group})`;
  };
  code = code.replace(/^Sampler(Comparison)?State naga\w*SamplerHeap\[2048\].*\n/gm, '').replace(/^StructuredBuffer<uint> nagaGroup\d+SamplerIndexArray.*\n/gm, '')
    .replace(/^static const (Sampler(?:Comparison)?State) (\w+) = naga\w*SamplerHeap\[nagaGroup(\d+)SamplerIndexArray\[(\d+)\]\];/gm, (_, type, own, group, binding) => `${type} ${own} : ${at('s', Number(group), Number(binding))};`)
    .replace(/register\(([bt]|u)(\d+)(?:, space(\d+))?\)/g, (_, letter, binding, group) => at(letter, Number(group ?? 0), Number(binding)));
  // naga gives a struct to what is to write a column of a matrix with two rows in it, and forgets to say `inout`: the write would be lost.
  code = code.replace(/^(void SetMat(?:Vec|Scalar)?\w+On\w+\()(\w+ obj,)/gm, '$1inout $2');
  if (/nagaGroup\d+SamplerIndexArray|SamplerHeap/.test(code)) throw new Trouble('naga wrote a sampler in a way that this tool does not know');
  // The entry point is the last function. Its name may not be the one it had: `turn_` becomes `turn`.
  const head = [...code.matchAll(/^\w+ (\w+)\((.*)\)[^\n;]*\n\{\n/gm)].at(-1), main = head[1];
  if (stage === 'vertex') {
    const counted = [...code.matchAll(/(\w+) : SV_(VertexID|InstanceID)/g)];
    let more = '', sign = head[0];
    for (const [text, own, what] of counted) {
      if (!head[2].includes(text)) throw new Trouble(`@builtin(${what === 'VertexID' ? 'vertex_index' : 'instance_index'}) must be a parameter of its own, not a member of a struct`);
      const first = what === 'VertexID' ? 'first_vertex' : 'first_instance';
      sign = sign.replace(text, `counted_${text}`);
      more += `    uint ${own} = counted_${own} + bgame_${first};\n`;
    }
    if (more) code = code.replace(head[0], () => `cbuffer BgameDraw : register(b${eleven ? DRAW_SLOT : `0, space${DRAW_SPACE}`}) { uint bgame_first_vertex; uint bgame_first_instance; };\n\n${sign}${more}`);
  }
  return { code: eleven ? partsWritten(code) : code, main };
}

/**
 * fxc can't write to a place in a vector or a matrix that it doesn't know beforehand, `v[axis] = x` (error X3500), and dxc can. So for
 * fxc all of it is written, each part with a choice. Lists stay as they are: those it can do, unless they are in a struct.
 */
function partsWritten(code) {
  const used = new Set();
  const members = new Map([...code.matchAll(/^struct (\w+) \{\n([\s\S]*?)^\};/gm)].map(([, own, body]) => [own, new Map([...body.matchAll(/(\w+) (\w+)((?:\[\d+\])*)(?: : \w+)?;/g)].map(([, type, name, lists]) => [name, { type, lists: lists.split('[').length - 1 }]))]));
  const shape = (type) => /^(float|int|uint|bool)([234])(?:x([234]))?$/.exec(type);
  const put = (type, target, at, value) => { used.add(type); return `bgame_put(${target}, ${at}, ${value})`; };
  const known = (at) => /^\d+u?$/.test(at);
  const parts = code.split(/^(?=[^\s}/#].*\)[^;\n]*\n?\{\n)/m).map((part) => part.replace(/(^\s+|\{ )([a-z_]\w*)([[.][^\n]*?) = ([^\n;]*);/gim, (all, before, name, rest, value) => {
    const declared = new RegExp(`\\b(\\w+) ${name}((?:\\[\\d+\\])*)(?= =|;|,|\\))`).exec(part);
    if (!declared) return all;
    let type = declared[1], lists = declared[2].split('[').length - 1, target = name;
    const steps = [];
    while (rest) {
      if (rest[0] === '[') { const { parts: [at], end } = inside(rest, 0); steps.push({ at, text: rest.slice(0, end) }); rest = rest.slice(end); }
      else { const m = /^\.(\w+)/.exec(rest); if (!m) return all; steps.push({ member: m[1], text: m[0] }); rest = rest.slice(m[0].length); }
    }
    for (let i = 0; i < steps.length; i++) {
      const { at, member, text } = steps[i], next = steps[i + 1], s = shape(type);
      if (lists) { if (at === undefined) return all; lists--; }
      else if (!s) { const m = members.get(type)?.get(member); if (!m) return all; ({ type, lists } = m); }
      else if (at === undefined) return all;
      else if (s[3]) {
        const row = `${s[1]}${s[3]}`, inner = next?.member ? (next.member.length === 1 ? 'xyzw'.indexOf(next.member) : -1) : next?.at;
        if (known(at)) { type = row; target += text; continue; }
        if (inner === -1) return all;
        return `${before}${target} = ${put(type, target, at, next ? put(row, `${target}[${at}]`, inner, value) : value)};`;
      } else return known(at) ? all : `${before}${target} = ${put(type, target, at, value)};`;
      target += text;
    }
    return all;
  }));
  const puts = [...used].sort().map((type) => {
    const [, one, many, rows] = shape(type), at = (i) => (rows ? `v[${i}]` : `v.${'xyzw'[i]}`);
    return `${type} bgame_put(${type} v, uint at, ${rows ? one + rows : one} x) { return ${type}(${Array.from({ length: Number(many) }, (_, i) => `at == ${i}u ? x : ${at(i)}`).join(', ')}); }\n`;
  }).join('');
  return puts + parts.join('');
}

/** naga's GLSL, with its bindings written into it, and the first instance from OpenGL itself. */
function glsl(code, { bindings, glUnits }, seen) {
  code = code.replace(/^uniform uint naga_vs_first_instance;\n/m, '').replace(/\bnaga_vs_first_instance\b/g, 'uint(gl_BaseInstance)').replace(/^#extension GL_ARB_\w+ : require\n/gm, '');
  const find = (group, binding) => bindings.find((b) => b.group === group && b.binding === binding && seen.bindings.some((s) => s.name === b.name));
  code = code.replace(/^(?:layout\(([^)]*)\) )?((?:(?:readonly|writeonly|coherent) )*)(uniform|buffer) ((?:.*|\w+ \{\n[^}]*\} )_group_(\d+)_binding_(\d+)_(?:vs|fs|cs)\b.*;)$/gm, (_, had, access, what, rest, g, n) => {
    const [group, number] = [Number(g), Number(n)], loaded = number >= LOADED, b = find(group, loaded ? number - LOADED : number);
    if (!b) throw new Trouble(`naga wrote a binding that this shader does not have: group ${group}, binding ${number}`);
    let to = b.gl.uniform ?? b.gl.storage ?? b.gl.image;
    if (to === undefined) {
      // The one that belongs to this entry point: a depth texture's first name with the sampler that compares, its second with the other or none.
      const mine = seen.pairs.filter(({ texture }) => texture.group === group && texture.binding === b.binding), pair = (b.sample === 'depth' && !loaded ? mine.find((p) => p.compare) : mine.find((p) => !p.compare)) ?? mine[0];
      to = glUnits.find((u) => String(u.texture) === String([group, b.binding]) && String(u.sampler) === String(pair?.sampler ? [pair.sampler.group, pair.sampler.binding] : null))?.unit;
      if (to === undefined) throw new Trouble(`no texture unit for ${b.name}`);
    }
    return `layout(${had ? `${had}, ` : ''}binding = ${to}) ${access}${what} ${rest}`;
  });
  const left = code.match(/^(?!.*binding = )(?:layout\([^)]*\) )?(?:(?:readonly|writeonly|coherent) )*(?:uniform|buffer) .*$/m);
  if (left) throw new Trouble(`naga wrote a binding in a way that this tool does not know: ${left[0]}`);
  return code;
}

// --- Compilers --------------------------------------------------------------------------------------------------------

/** So many at once, first come first served. */
function gate(many) {
  const waiting = [];
  return async (work) => {
    if (many > 0) many--; else await new Promise((go) => waiting.push(go));
    try { return await work(); } finally { const go = waiting.shift(); if (go) go(); else many++; }
  };
}
const run = (file, args, cwd, seconds) => new Promise((done) => {
  const from = performance.now();
  execFile(file, args, { cwd, timeout: seconds * 1000, maxBuffer: 1 << 28, windowsHide: true }, (error, out, err) => done({ ok: !error, text: `${error?.killed ? `took longer than ${seconds} s\n` : ''}${err}${out}`.trim() || error?.message || '', seconds: (performance.now() - from) / 1000 }));
});
const kit = (tool) => (existsSync(KITS) ? readdirSync(KITS).filter((v) => /^10\./.test(v)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).reverse().map((v) => join(KITS, v, 'x64', tool)).find(existsSync) : undefined);

async function main() {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, include: { type: 'string', multiple: true, default: [] }, formats: { type: 'string', default: FORMATS.join() }, only: { type: 'string' }, jobs: { type: 'string' }, timeout: { type: 'string', default: '900' }, dxc: { type: 'string' }, fxc: { type: 'string' }, naga: { type: 'string', default: 'naga' }, 'spirv-opt': { type: 'string' }, 'no-spirv-opt': { type: 'boolean' }, 'keep-loop-counters': { type: 'boolean' }, 'keep-load-checks': { type: 'boolean' }, keep: { type: 'boolean' }, cache: { type: 'string', default: join(tmpdir(), 'bgame-shader-cache') }, 'no-cache': { type: 'boolean' }, report: { type: 'string' }, help: { type: 'boolean' } } });
  if (o.help || !o.out || !positionals.length) { console.log(HELP); return o.help ? 0 : 2; }
  const asked = [...new Set(o.formats.split(','))], wrong = asked.find((f) => !FORMATS.includes(f)), out = resolve(o.out), jobs = Number(o.jobs ?? availableParallelism()), limit = Number(o.timeout);
  if (wrong !== undefined) throw new Trouble(`--formats: there is no "${wrong}", only ${FORMATS.join(', ')}`);
  if (!(jobs >= 1) || !(limit > 0)) throw new Trouble('--jobs and --timeout must be numbers above 0');
  const tools = { naga: o.naga, dxc: o.dxc ?? kit('dxc.exe'), fxc: o.fxc ?? kit('fxc.exe'), opt: o['no-spirv-opt'] ? undefined : o['spirv-opt'] ?? spirvTool('spirv-opt') }, version = await run(tools.naga, ['--version'], '.', 20);
  if (!version.ok) throw new Trouble(`naga does not run: ${version.text}\nInstall it with: cargo install naga-cli --version ${NAGA} --locked`);
  if (version.text !== NAGA) throw new Trouble(`this needs naga ${NAGA}, and here is ${version.text}. Install it with: cargo install naga-cli --version ${NAGA} --locked`);
  for (const [format, tool] of [['dxil', 'dxc'], ['dxbc', 'fxc']]) if (asked.includes(format) && !existsSync(tools[tool] ?? '')) throw new Trouble(`${tool}.exe was not found for ${format}. Give it with --${tool}, or leave ${format} out of --formats`);
  if (o['spirv-opt'] && o['no-spirv-opt']) throw new Trouble('--spirv-opt and --no-spirv-opt contradict each other');
  /** Which spirv-opt it is, for the map. `null` when naga's SPIR-V stays as it is. */
  let optimizer = null;
  if (asked.includes('spv') && !o['no-spirv-opt']) {
    if (!existsSync(tools.opt ?? '')) throw new Trouble(`spirv-opt was not found${tools.opt ? ` at ${tools.opt}` : ''}, and naga's SPIR-V can be slower without it. It is part of the Vulkan SDK (https://vulkan.lunarg.com/sdk/home), and of the package spirv-tools on Linux. Install one, or give the program with --spirv-opt. To do without: --no-spirv-opt`);
    const r = await run(tools.opt, ['--version'], '.', 20);
    optimizer = r.ok ? /^SPIRV-Tools (\S+)/.exec(r.text)?.[1] : undefined;
    if (!optimizer) throw new Trouble(`${tools.opt} is no spirv-opt that runs: ${r.text}`);
  }

  /** A compiler by place, size and date of all that it is: the work is done in its libraries, and those can change without it. */
  const marks = Object.fromEntries(Object.entries({ dxc: ['dxcompiler.dll', 'dxil.dll'], fxc: ['d3dcompiler_47.dll'], opt: [] }).filter(([tool]) => tools[tool] && existsSync(tools[tool])).map(([tool, libraries]) => {
    // Windows looks beside the program first, then in its own folder.
    const files = [tools[tool], ...libraries.map((l) => [join(dirname(tools[tool]), l), join(process.env.SystemRoot ?? 'C:/Windows', 'System32', l)].find(existsSync)).filter(Boolean)];
    return [tools[tool], files.map((f) => { const { size, mtimeMs } = statSync(f); return `${f} ${size} ${mtimeMs}`; }).join('\n')];
  }));
  if (!o['no-cache']) mkdirSync(o.cache, { recursive: true });
  /** Compiles `from` to `to` in `own`, or takes what came of the same input before. `into` is the compiler's word for the result. */
  async function compiled(tool, args, from, into, to, own) {
    const kept = join(o.cache, createHash('sha256').update(`${[marks[tool], ...args].join('\n')}\n`).update(readFileSync(join(own, from))).digest('hex'));
    if (!o['no-cache'] && existsSync(kept)) { writeFileSync(join(own, to), readFileSync(kept)); return { ok: true, seconds: 0, text: '' }; }
    const r = await at(() => run(tool, [...args, into, to, from], own, limit));
    // Written whole and then named, so that nobody finds half of it.
    if (r.ok && !o['no-cache']) { const half = `${kept}.${process.pid}`; writeFileSync(half, readFileSync(join(own, to))); renameSync(half, kept); }
    return r;
  }

  // What to build: a list, or files as they are.
  const wanted = [];
  for (const p of positionals) {
    const folder = dirname(resolve(p));
    if (!p.endsWith('.json')) { wanted.push({ file: basename(p), folders: [folder, ...o.include] }); continue; }
    let list;
    try { list = JSON.parse(readFileSync(p, 'utf8')); } catch (e) { throw new Trouble(`${p}: ${e.message}`); }
    if (!Array.isArray(list.shaders)) throw new Trouble(`${p}: has no list "shaders"`);
    for (const s of list.shaders) {
      const odd = Object.keys(s).find((k) => !['file', 'name', 'instead', 'entries', 'constants', 'formats', 'keepLoopCounters', 'keepLoadChecks', 'mergeReturn', 'noContraction'].includes(k));
      if (!s.file || odd) throw new Trouble(`${p}: ${s.file ? `${s.file} has "${odd}", which means nothing` : 'a shader without "file"'}`);
      for (const k of ['keepLoopCounters', 'keepLoadChecks', 'mergeReturn']) if (![undefined, true, false].includes(s[k])) throw new Trouble(`${p}: "${k}" of ${s.file} must be true or false`);
      if (s.formats !== undefined && !(Array.isArray(s.formats) && s.formats.length)) throw new Trouble(`${p}: "formats" of ${s.file} must be a list of formats`);
      const exact = s.noContraction;
      if (![undefined, true, false].includes(exact) && !(Array.isArray(exact) && exact.length)) throw new Trouble(`${p}: "noContraction" of ${s.file} must be true, false or a list of formats`);
      for (const [k, some] of [['formats', s.formats], ['noContraction', exact]]) {
        const unknown = Array.isArray(some) ? some.find((f) => !FORMATS.includes(f)) : undefined;
        if (unknown !== undefined) throw new Trouble(`${p}: "${k}" of ${s.file}: there is no format ${JSON.stringify(unknown)}, only ${FORMATS.join(', ')}`);
      }
      wanted.push({ ...s, folders: [folder, ...(list.include ?? []).map((i) => resolve(folder, i)), ...o.include] });
    }
  }
  for (const s of wanted) s.name ??= basename(s.file, '.wgsl');
  const twice = wanted.find((s, i) => wanted.findIndex((t) => t.name === s.name) !== i), only = o.only?.split(',') ?? wanted.map((s) => s.name), missing = only.find((n) => !wanted.some((s) => s.name === n));
  if (twice) throw new Trouble(`two shaders are called ${twice.name}`);
  if (missing) throw new Trouble(`--only: there is no shader ${missing}`);

  mkdirSync(out, { recursive: true });
  const scratch = mkdtempSync(join(tmpdir(), 'bgame-shaders-')), at = gate(jobs), errors = [], notes = [], report = [];
  const tell = (row, r) => { report.push({ ...row, ok: r.ok, seconds: Number((r.seconds ?? 0).toFixed(2)), ...(!r.ok && { error: r.text }) }); };

  async function build(shader) {
    const { name, folders, instead = {}, constants = [{}] } = shader, formats = asked.filter((f) => !shader.formats || shader.formats.includes(f)), guarded = o['keep-load-checks'] || shader.keepLoadChecks, exact = FORMATS.filter((f) => shader.noContraction === true || (shader.noContraction || []).includes(f)), own = join(scratch, name);
    mkdirSync(own);
    const took = new Set(), pieces = assemble(shader.file, folders, instead, took), code = pieces.map((p) => p.text).join(''), lines = linesOf(pieces), wgsl = `${name}.wgsl`;
    const idle = Object.keys(instead).find((k) => !took.has(k));
    if (idle) throw new Trouble(`${pieces[0].path}: ${name} wants another file instead of ${idle}, which nothing here includes`);
    writeFileSync(join(own, wgsl), code);
    /** naga's lines in the assembled text are lines of the files it came from. */
    const placed = (text) => text.replaceAll(/([\w.-]+\.wgsl):(\d+):(\d+)/g, (all, file, line, column) => (file === wgsl && lines[line - 1] ? `${lines[line - 1]}:${column}` : all));
    const naga = (from, to, ...more) => at(() => run(tools.naga, [from, ...(to ? [to] : []), '--keep-coordinate-space', ...more], own, limit));
    const checked = await naga(wgsl);
    if (!checked.ok) { tell({ shader: name, step: 'wgsl' }, checked); errors.push(`${name}: ${placed(checked.text)}`); return; }

    const bare = uncommented(code), found = [...bare.matchAll(/@(vertex|fragment|compute)\b[^{};]*?\bfn\s+(\w+)/g)].map(([, stage, entry]) => ({ stage, entry })), names = shader.entries ?? found.map((f) => f.entry), lost = names.find((n) => !found.some((f) => f.entry === n));
    if (lost || !names.length) throw new Trouble(`${pieces[0].path}: ${lost ? `has no entry point ${lost}` : 'has no entry points'}`);
    if (!Array.isArray(constants) || !constants.length) throw new Trouble(`${pieces[0].path}: "constants" of ${name} must be a list with at least one set of values. Leave it out if there are none`);
    for (const [k, v] of constants.flatMap(Object.entries)) {
      if (typeof v !== 'boolean' && !Number.isFinite(v)) throw new Trouble(`${pieces[0].path}: ${k} of ${name} must be a number or true or false, not ${JSON.stringify(v)}`);
      if (!new RegExp(`\\boverride\\s+${k}\\b|@id\\(\\s*${k}\\s*\\)`).test(bare)) throw new Trouble(`${pieces[0].path}: ${name} has no override ${k}`);
    }
    const entries = names.flatMap((entry) => constants.map((given) => {
      const id = [entry, ...Object.entries(given).map(([k, v]) => `${k}${Number(v)}`)].join('.'), line = bare.slice(0, bare.search(new RegExp(`\\bfn\\s+${entry}\\b`))).split('\n').length;
      return { entry, constants: given, id, stage: found.find((f) => f.entry === entry).stage, from: lines[line - 1], args: ['--entry-point', entry, '--compact', ...Object.entries(given).flatMap(([k, v]) => ['--override', `${k}=${Number(v)}`])] };
    }));
    const same = entries.find((e, i) => entries.findIndex((x) => x.id === e.id) !== i);
    if (same) throw new Trouble(`${pieces[0].path}: ${name} would have ${same.id} twice`);
    let failed = false;
    const fails = (e, format, r) => { failed = true; tell({ shader: name, entry: e.id, stage: e.stage, step: format }, r); errors.push(`${e.from}: ${name}, ${e.id}, ${format}: ${placed(r.text).trim()}`); };
    if (shader.mergeReturn && !entries.some((e) => e.stage === 'compute')) throw new Trouble(`${pieces[0].path}: "mergeReturn" of ${name} is for compute shaders, and here is none. Fragment shaders have it in any case`);
    // Loads outside a texture give 0, as WebGPU has it. Direct3D and OpenGL's robust contexts do that by themselves, Vulkan but for the mip. For several
    // samples to a texel OpenGL doesn't promise it.
    const loads = (checked) => ['--image-load-bounds-check-policy', checked ? 'ReadZeroSkipWrite' : 'Unchecked'];
    // Array indices stay inside.
    const safe = ['--index-bounds-check-policy', 'Restrict', '--buffer-bounds-check-policy', 'Unchecked', ...loads(guarded)];
    const picture = await naga(wgsl, 'picture.txt');
    if (!picture.ok) { fails(entries[0], 'reflection', picture); return; }
    const globals = globalsOf(readFileSync(join(own, 'picture.txt'), 'utf8'));
    await Promise.all(entries.map(async (e) => {
      const r = await naga(wgsl, `${e.id}.g.spv`, ...e.args, '-g', '--spirv-version', '1.3');
      if (r.ok) e.seen = reflect(readFileSync(join(own, `${e.id}.g.spv`)), globals); else fails(e, 'reflection', r);
    }));
    if (failed) return;
    for (const e of entries) {
      e.rays = e.seen.capabilities.includes('RayQuery') || e.seen.bindings.some((b) => b.kind === 'rayScene');
      // The driver may unroll a loop of ray queries that has no counter, and carry all of them at once: 1.8 times slower where it was measured.
      e.counted = o['keep-loop-counters'] || (shader.keepLoopCounters ?? e.rays);
      for (const f of formats) if (e.rays && !WITH_RAYS.includes(f)) fails(e, f, { text: `${f === 'dxbc' ? 'Direct3D 11' : 'OpenGL'} has no ray queries. Say "formats": ${JSON.stringify(WITH_RAYS)} for this shader in the list, and it gets no ${f}` });
    }
    // For such a file naga writes no GLSL, and puts types into the HLSL that fxc doesn't know, whatever the entry point does.
    const lacks = /\benable\s[^;]*\bwgpu_ray_query\b/.test(bare) ? formats.find((f) => !WITH_RAYS.includes(f)) : undefined;
    if (!failed && lacks) fails(entries[0], lacks, { text: `a file that enables ray queries gives no ${lacks}, not even for an entry point without them. Put that one into a file of its own` });
    if (failed) return;
    const map = bindingMap(entries), deep = formats.includes('glsl') && /texture_depth_/.test(code);
    if (deep) {
      const r = await naga(wgsl, 'plain.wgsl');
      if (!r.ok) { fails(entries[0], 'glsl', r); return; }
      try { 
        const plain = plainDepth(readFileSync(join(own, 'plain.wgsl'), 'utf8')), called = [...plain.matchAll(/@(?:vertex|fragment|compute)[^{};]*?\bfn\s+(\w+)/g)].map((m) => m[1]);
        // naga gives an entry point another name here if it is that of a function of WGSL: `all` becomes `all_`.
        const stem = (n) => n.replace(/_+\d*$/, ''), alike = found.find((a, i) => found.findIndex((b) => stem(b.entry) === stem(a.entry)) !== i);
        if (alike) throw new Trouble(`the entry points ${found.filter((x) => stem(x.entry) === stem(alike.entry)).map((x) => x.entry).join(' and ')} differ only at the end, and naga may swap them here. Rename one`);
        for (const e of entries) e.plain = called.find((n) => stem(n) === stem(e.entry));
        writeFileSync(join(own, 'glsl.wgsl'), plain);
      } catch (x) { if (!(x instanceof Trouble)) throw x; fails(entries[0], 'glsl', { text: x.message }); return; }
    }
    const put = (e, format, bytes) => { writeFileSync(join(out, `${name}.${e.id}.${format}`), bytes); (e.files ??= {})[format] = `${name}.${e.id}.${format}`; };
    const direct = async (e, format) => {
      if (e.seen.countsGroups) throw new Trouble('@builtin(num_workgroups) has no counterpart in Direct3D. Pass the number in a uniform');
      const eleven = format === 'dxbc', model = eleven ? '50' : e.rays ? '65' : '60', to = `${e.id}.${model}.hlsl`, r = await naga(wgsl, to, ...e.args, '--shader-model', model);
      if (!r.ok) return r;
      if (eleven) {
        const over = Object.entries(D3D11).find(([letter, many]) => map.counts[letter] + 1 > many);
        if (over) throw new Trouble(`Direct3D 11 has ${over[1]} ${over[0]} registers, and this shader needs ${map.counts[over[0]] + 1}. List fewer entry points together`);
        if (e.stage === 'fragment' && e.seen.bindings.some((b) => letterOf(b) === 'u')) throw new Trouble('Direct3D 11 counts what a fragment shader writes together with its targets. Write in a compute shader');
      }
      const written = readFileSync(join(own, to), 'utf8'), { code: text, main } = hlsl(e.counted ? written : uncountedHlsl(written), map, e.stage, eleven);
      writeFileSync(join(own, to), text);
      const file = `${e.id}.${format}`, profile = `${PROFILES[e.stage]}_${[...model].join('_')}`;
      const strict = exact.includes(format) ? ['-Gis'] : [];
      const c = await (eleven ? compiled(tools.fxc, ['-nologo', '-T', profile, '-E', main, ...strict, '-Qstrip_debug'], to, '-Fo', file, own) : compiled(tools.dxc, ['-HV', '2018', '-no-warnings', '-T', profile, '-E', main, ...strict, '-Qstrip_debug'], to, '-Fo', file, own));
      if (c.ok) { put(e, format, readFileSync(join(own, file))); if (o.keep) put(e, eleven ? 'dxbc.hlsl' : 'dxil.hlsl', text); }
      else c.text = `${c.text}\n(the HLSL: ${join(own, to)})`;
      return c;
    };
    const steps = {
      async spv(e) {
        const passes = optimizer && passesFor(e.stage, shader.mergeReturn), from = `${e.id}.naga.spv`, to = passes ? `${e.id}.spv` : from;
        let r = await naga(wgsl, from, ...e.args, ...safe, '--spirv-version', '1.3');
        if (r.ok && !e.counted) writeFileSync(join(own, from), uncountedSpirv(readFileSync(join(own, from))));
        if (r.ok && !guarded) writeFileSync(join(own, from), checkedMips(readFileSync(join(own, from))));
        // Before `spirv-opt`, so that it puts no steps together either, and behind it for what it made anew.
        if (r.ok && exact.includes('spv')) writeFileSync(join(own, from), exactSpirv(readFileSync(join(own, from))));
        if (r.ok && passes) { r = await compiled(tools.opt, passes, from, '-o', to, own); if (!r.ok) r.text = `spirv-opt: ${r.text}\n(the SPIR-V it got: ${join(own, from)})`; }
        if (r.ok) put(e, 'spv', exact.includes('spv') ? exactSpirv(readFileSync(join(own, to))) : readFileSync(join(own, to)));
        return r;
      },
      dxil: (e) => direct(e, 'dxil'), dxbc: (e) => direct(e, 'dxbc'),
      async glsl(e) {
        const bent = e.seen.bindings.find((b) => b.glsl);
        if (bent) throw new Trouble(`${bent.name} would lie differently in memory: ${bent.glsl}. Leave out @align and @size and pad with members, and in uniforms write matrices with two rows as vectors`);
        const file = `${e.id}.${EXTENSIONS[e.stage]}`, r = await naga(deep ? 'glsl.wgsl' : wgsl, file, ...e.args.map((a, i) => (i === 1 && deep ? e.plain : a)), '--profile', 'core460', '--index-bounds-check-policy', 'Unchecked', ...loads(guarded || e.seen.bindings.some((b) => b.multisampled)));
        if (r.ok) { const text = glsl(shadowGlsl(plainGlsl(readFileSync(join(own, file), 'utf8'))), map, e.seen); const { text: whole, left } = sharedGlsl(exact.includes('glsl') ? exactGlsl(text) : text); notes.push(...left.map((x) => `${name}, ${e.id}, glsl: ${x}`)); put(e, 'glsl', whole); }
        return r;
      },
    };
    await Promise.all(entries.flatMap((e) => formats.map(async (format) => {
      let r;
      try { r = await steps[format](e); } catch (x) { if (!(x instanceof Trouble || x instanceof OddLoop || x instanceof OddLoad || x instanceof OddShadow || x instanceof OddStep)) throw x; r = { ok: false, text: x.message }; }
      if (r.ok) tell({ shader: name, entry: e.id, stage: e.stage, step: format }, r); else fails(e, format, r);
    })));
    if (failed) return;
    const { bindings, glUnits } = map;
    writeFileSync(join(out, `${name}.json`), `${JSON.stringify({
      version: 1, name, naga: NAGA, ...(formats.includes('spv') && { spirvOpt: optimizer }), ...(exact.length && { noContraction: exact.length === FORMATS.length || exact }),
      entries: entries.map(({ entry, id, stage, constants: given, seen, files }) => ({
        name: entry, id, stage, ...(Object.keys(given).length && { constants: given }), ...(seen.workgroup && { workgroup: seen.workgroup }), ...(seen.capabilities.length && { capabilities: seen.capabilities }), files: Object.fromEntries(formats.map((f) => [f, files[f]])),
        bindings: seen.bindings.map((b) => bindings.findIndex((x) => x.name === b.name && place(x) === place(b))), glUnits: glUnits.filter((u) => seen.pairs.some(({ texture: t, sampler: s }) => String(u.texture) === String([t.group, t.binding]) && String(u.sampler) === String(s ? [s.group, s.binding] : null))).map((u) => u.unit),
        ...(stage === 'vertex' && { inputs: seen.inputs, firstVertex: seen.firstVertex, firstInstance: seen.firstInstance }), ...(stage === 'fragment' && { outputs: seen.outputs.map(({ location, type, blendSource }) => ({ location, type, ...(blendSource !== undefined && { blendSource }) })) }),
      })),
      bindings, glUnits,
    }, null, 2)}\n`);
  }

  await Promise.all(wanted.filter((s) => only.includes(s.name)).map((s) => build(s).catch((x) => { if (!(x instanceof Trouble)) throw x; tell({ shader: s.name, step: 'wgsl' }, { ok: false, text: x.message }); errors.push(x.message); })));
  const order = (r) => `${r.shader} ${r.entry} ${r.step}`;
  if (o.report) writeFileSync(o.report, JSON.stringify(report.sort((a, b) => (order(a) < order(b) ? -1 : 1)), null, 1));
  // What failed stays, to be looked at.
  if (notes.length) console.log(notes.sort().join('\n'));
  if (errors.length) { console.error(errors.sort().join('\n\n')); console.error(`\n${errors.length} failed. What the compilers got is in ${scratch}`); return 1; }
  rmSync(scratch, { recursive: true, force: true });
  console.log(`${report.length} files and ${only.length} maps in ${out}`);
  return 0;
}

main().then((code) => { process.exitCode = code; }, (x) => { console.error(x instanceof Trouble ? x.message : x); process.exitCode = 1; });
