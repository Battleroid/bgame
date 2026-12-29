// `textureSampleCompareLevel` in GLSL. Core GLSL has no `textureLod` for lists and cubes of depths, so naga writes
// `textureGrad` with gradients of 0, which is slow on NVIDIA, and for lists of cubes it demands GL_EXT_texture_shadow_lod.
// Here each such call takes the extension where the driver has it, and does without elsewhere. The driver's compiler chooses.

export class OddShadow extends Error {}
const EXTENSION = 'GL_EXT_texture_shadow_lod';
/** For each type of sampler: naga's call with the extension and without, what stands behind the arguments there, and how many come before.
 * `offset`: one more argument comes last. */
const KINDS = [
  { type: 'sampler2DArrayShadow', name: 'bgame_shadow_list', args: ['t', 'p'], lod: 'textureLod', other: 'textureGrad', zeros: ['vec2(0.0)', 'vec2(0.0)'] },
  { type: 'sampler2DArrayShadow', name: 'bgame_shadow_list_offset', args: ['t', 'p'], offset: true, lod: 'textureLodOffset', other: 'textureGradOffset', zeros: ['vec2(0.0)', 'vec2(0.0)'] },
  { type: 'samplerCubeShadow', name: 'bgame_shadow_cube', args: ['t', 'p'], lod: 'textureLod', other: 'textureGrad', zeros: ['vec3(0.0)', 'vec3(0.0)'] },
  // Without the extension there is no way to name the mip.
  { type: 'samplerCubeArrayShadow', name: 'bgame_shadow_cubes', args: ['t', 'p', 'depth'], lod: 'textureLod', other: 'texture', zeros: [] },
];
/** The macros that `shadowGlsl` calls. */
export const SHADOWS = KINDS.map((x) => x.name);
const TYPES = [...new Set(KINDS.map((k) => k.type))].join('|');

/** The arguments of a call whose bracket opens at `open`, and where it closes. */
function argumentsAt(text, open) {
  const args = [];
  for (let i = open, deep = 0, from = open + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') deep++;
    else if ((c === ')' || c === ']') && --deep === 0) { args.push(text.slice(from, i).trim()); return { args, end: i + 1 }; }
    else if (c === ',' && deep === 1) { args.push(text.slice(from, i).trim()); from = i + 1; }
  }
  throw new OddShadow('a call in naga\'s GLSL has no end');
}

/** naga's GLSL, with every look at mip 0 of a list or a cube of depths behind a macro. */
export function shadowGlsl(text) {
  const samplers = (from) => [...from.matchAll(new RegExp(`\\b(${TYPES}|\\w*sampler\\w+) (\\w+)`, 'g'))].map(([, type, name]) => [name, type]);
  const globals = new Map(text.split('\n').filter((l) => /^(layout\([^)]*\) )?uniform /.test(l)).flatMap(samplers)), used = new Set();
  let own = new Map();
  const change = (line) => {
    let out = '', from = 0;
    for (const m of line.matchAll(/\b(textureLod|textureGrad)(Offset)?\((?=(\w+),)/g)) {
      // One inside the arguments of another is done with them.
      if (m.index < from) continue;
      const type = own.get(m[3]) ?? globals.get(m[3]), kind = KINDS.find((k) => k.type === type && !!k.offset === !!m[2]);
      if (!kind) continue;
      const { args, end } = argumentsAt(line, m.index + m[0].length - 1), before = args.slice(0, kind.args.length), rest = args.slice(kind.args.length), offset = kind.offset ? rest.pop() : null;
      if (rest.join() !== (m[1] === 'textureLod' ? ['0.0'] : kind.zeros).join() || (m[1] === 'textureGrad' && !kind.zeros.length)) throw new OddShadow(`naga looks at a depth texture in a way that tools/shaders/shadow.mjs does not know: ${line.trim()}`);
      used.add(kind);
      out += `${line.slice(from, m.index)}${kind.name}(${[...before, ...(kind.offset ? [offset] : [])].map(change).join(', ')})`;
      from = end;
    }
    return out + line.slice(from);
  };
  const lines = text.split('\n').filter((l) => l !== `#extension ${EXTENSION} : require`).map((line) => {
    const head = /^\w+ \w+\((.*)\) \{$/.exec(line);
    if (head) own = new Map(samplers(head[1]));
    return change(line);
  });
  if (!used.size) return lines.join('\n');
  const define = (has) => KINDS.filter((k) => used.has(k)).map((k) => { const o = k.offset ? ['o'] : []; return `#define ${k.name}(${[...k.args, ...o].join(', ')}) ${has ? k.lod : k.other}(${[...k.args, ...(has ? ['0.0'] : k.zeros), ...o].join(', ')})`; });
  const at = lines.findLastIndex((l) => /^#(version|extension) /.test(l)) + 1;
  lines.splice(at, 0, `#extension ${EXTENSION} : enable`, `#ifdef ${EXTENSION}`, ...define(true), '#else', ...define(false), '#endif');
  return lines.join('\n');
}
