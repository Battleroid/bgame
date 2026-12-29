// Whether the maps say what the shaders do: reads the registers out of the HLSL and the bindings out of the GLSL that build.mjs wrote,
// and compares them with the JSON beside them, both ways. A map that lies would bind the wrong thing without any error.
//
// node tools/shaders/agree.mjs <folder>       of a build with --keep, which writes the HLSL
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sorted = (list) => [...list].sort().join('\n');
/** naga leaves out underscores at the end of a name, and puts one or a number there if the name is taken. */
const plain = (name) => name.replace(/_*\d*$/, '');

/** @returns {{ compared: number, wrong: string[] }} */
export function agree(folder) {
  const wrong = [];
  let compared = 0;
  const compare = (what, said, is) => { compared++; if (sorted(said) !== sorted(is)) wrong.push(`${what}\n  the map:    ${[...said].sort().join('  ')}\n  the shader: ${[...is].sort().join('  ')}`); };
  for (const file of readdirSync(folder).filter((f) => f.endsWith('.json'))) {
    const map = JSON.parse(readFileSync(join(folder, file), 'utf8'));
    for (const e of map.entries) {
      const own = e.bindings.map((i) => map.bindings[i]), at = (b) => `${b.group}.${b.binding}`, base = join(folder, `${map.name}.${e.id}`);
      for (const [format, where, extra] of [['dxil', (b) => `${b.d3d12.register}${b.d3d12.index}, space${b.d3d12.space}`, 'b0, space15'], ['dxbc', (b) => `${b.d3d11.register}${b.d3d11.slot}`, 'b13']]) {
        if (!e.files[format]) continue;
        if (!existsSync(`${base}.${format}.hlsl`)) throw new Error(`${base}.${format}.hlsl is missing: build with --keep`);
        const code = readFileSync(`${base}.${format}.hlsl`, 'utf8');
        const is = [...code.matchAll(/^(?:cbuffer (\w+)|[\w<> ]+ (\w+)) : register\(([^)]*)\)/gm)].map(([, block, name, register]) => `${plain(block ?? name)} ${register}`);
        if (is.length !== (code.match(/register\(/g) ?? []).length) wrong.push(`${base}.${format}.hlsl: a register stands where this doesn't look`);
        compare(`${map.name}.${e.id} ${format}`, [...own.map((b) => `${plain(b.name)} ${where(b)}`), ...(e.firstVertex || e.firstInstance ? [`BgameDraw ${extra}`] : [])], is);
      }
      if (!e.files.glsl) continue;
      const code = readFileSync(`${base}.glsl`, 'utf8'), units = [], rest = [];
      for (const [text, number, kind] of code.matchAll(/^layout\([^)]*\bbinding = (\d+)\) (?:(?:readonly|writeonly|coherent) )*(uniform|buffer) (?:.*;|\w+ \{\n[^}]*\} \w+;)$/gm)) {
        const [, group, binding] = /_group_(\d+)_binding_(\d+)_/.exec(text), place = `${group}.${Number(binding) % 10000}`;
        if (/ [iu]?sampler\w+ /.test(text)) units.push({ unit: Number(number), place, compares: /Shadow /.test(text) });
        else rest.push(`${kind === 'buffer' ? 'storage' : / [iu]?image\w+ /.test(text) ? 'image' : 'uniform'} ${place} ${number}`);
      }
      if (units.length + rest.length !== (code.match(/^layout\([^)]*\) .*(uniform|buffer) /gm) ?? []).length) wrong.push(`${base}.glsl: a binding stands where this doesn't look`);
      compare(`${map.name}.${e.id} glsl`, own.filter((b) => !b.gl.units).map((b) => { const [[kind, number]] = Object.entries(b.gl); return `${kind} ${at(b)} ${number}`; }), rest);
      const list = e.glUnits.map((u) => map.glUnits[u]), comparison = (u) => map.bindings.some((b) => b.kind === 'sampler' && b.comparison && at(b) === u.sampler?.join('.'));
      // One that is named and not used may be missing in GLSL. That does no harm.
      const is = new Set(units.map((u) => `${u.place} ${u.unit}`));
      compare(`${map.name}.${e.id} glsl units`, list.map((u) => `${u.texture.join('.')} ${u.unit}`).filter((u) => is.has(u) || code.includes(`_group_${u.split(' ')[0].replace('.', '_binding_')}_`)), is);
      for (const u of list) { const here = units.filter((x) => x.unit === u.unit); if (u.sampler && here.some((x) => x.compares !== comparison(u))) wrong.push(`${map.name}.${e.id} glsl: unit ${u.unit} compares in one and not in the other`); }
    }
  }
  return { compared, wrong };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { compared, wrong } = agree(process.argv[2]);
  if (wrong.length) console.error(wrong.join('\n'));
  console.log(`${compared} compared, ${wrong.length} wrong`);
  process.exitCode = wrong.length || !compared ? 1 : 0;
}
