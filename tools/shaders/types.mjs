// The types of expressions in the GLSL that naga writes, for `exact.mjs`.

import { SHADOWS } from './shadow.mjs';

/** naga wrote something that `exact.mjs` doesn't know. */
export class OddStep extends Error {}

/** Where the bracket closes that opens at `from`. */
export function closes(text, from) {
  for (let i = from, deep = 0; i < text.length; i++) if ('([{'.includes(text[i])) deep++; else if (')]}'.includes(text[i]) && --deep === 0) return i;
  throw new OddStep(`a bracket in naga's GLSL doesn't close: ${text}`);
}
/** The parts between which `by` stands outside of all brackets. */
export function divided(text, by) {
  const parts = [];
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if ('([{'.includes(text[i])) i = closes(text, i);
    else if (text.startsWith(by, i)) { parts.push(text.slice(from, i)); from = i + by.length; i = from - 1; }
  }
  return [...parts, text.slice(from)];
}

const ONE = { i: 'int', u: 'uint', b: 'bool', d: 'double', '': 'float' };
const KIND = Object.fromEntries(Object.entries(ONE).map(([k, v]) => [v, k]));
const NUMBER = /^(?:float|int|uint|bool|double|[iubd]?vec[234]|d?mat[234]x[234])$/;
/** The functions of GLSL that naga 31.0.1 calls. These give the type they take; of `step(1.0, v)` that is the vector. */
const SAME = new Set(`abs acos acosh asin asinh atan atanh bitfieldExtract bitfieldInsert bitfieldReverse ceil clamp cos cosh cross dFdx dFdxCoarse dFdxFine
  dFdy dFdyCoarse dFdyFine degrees exp exp2 faceforward floor fma fract frexp fwidth fwidthCoarse fwidthFine inverse inversesqrt ldexp log log2 max min mix
  modf normalize pow radians reflect refract roundEven sign sin sinh smoothstep sqrt step tan tanh trunc
  atomicAdd atomicAnd atomicCompSwap atomicExchange atomicMax atomicMin atomicOr atomicXor`.split(/\s+/));
const TRUTHS = new Set(['lessThan', 'lessThanEqual', 'greaterThan', 'greaterThanEqual', 'equal', 'notEqual', 'not', 'isnan', 'isinf']);
const PACKS = new Set(['packSnorm4x8', 'packUnorm4x8', 'packSnorm2x16', 'packUnorm2x16', 'packHalf2x16']);
const FETCHES = new Set(['texture', 'textureOffset', 'textureLod', 'textureLodOffset', 'textureGrad', 'textureGradOffset', 'textureGather', 'textureGatherOffset', 'texelFetch', 'texelFetchOffset', 'imageLoad', ...SHADOWS]);
const IMAGES = new Set(['Add', 'And', 'CompSwap', 'Exchange', 'Max', 'Min', 'Or', 'Xor'].map((x) => `imageAtomic${x}`));
/** What gives a whole number or a truth, whatever goes in. */
export const TURNS = new Set(['any', 'all', ...TRUTHS, 'floatBitsToInt', 'floatBitsToUint', ...PACKS]);
const OTHERS = new Set(['bitCount', 'findLSB', 'findMSB', 'intBitsToFloat', 'uintBitsToFloat', 'unpackSnorm4x8', 'unpackUnorm4x8', 'unpackSnorm2x16', 'unpackUnorm2x16', 'unpackHalf2x16',
  'dot', 'length', 'distance', 'determinant', 'transpose', 'outerProduct', 'textureSize', 'textureSamples', 'textureQueryLevels', 'imageSize', 'imageSamples', 'imageStore']);
const GIVEN = {
  gl_FragCoord: 'vec4', gl_FrontFacing: 'bool', gl_VertexID: 'int', gl_InstanceID: 'int', gl_SampleID: 'int', gl_LocalInvocationIndex: 'uint',
  gl_GlobalInvocationID: 'uvec3', gl_LocalInvocationID: 'uvec3', gl_WorkGroupID: 'uvec3', gl_NumWorkGroups: 'uvec3',
};
/** `uvec3` as `u` and 3, and `uint` as `u` and 1. */
const taken = (type) => (type in KIND ? [KIND[type], 1] : (/^([iubd]?)vec(\d)$/.exec(type) ?? []).slice(1).map((x, i) => (i ? +x : x)));
const made = (kind, many) => (many === undefined ? undefined : many === 1 ? ONE[kind] : `${kind}vec${many}`);
/** The same width, of another kind. */
const like = (type, kind) => made(kind, taken(type ?? '')[1]);

/** What GLSL makes of two numbers, or of a number and a vector or matrix. */
function together(a, b, product) {
  if (!a || !b) return undefined;
  const [, d = '', c, r] = /^(d?)mat(\d)x(\d)$/.exec(a) ?? [], [, , c2, r2] = /^(d?)mat(\d)x(\d)$/.exec(b) ?? [];
  if (product && c && c2) return `${d}mat${c2}x${r}`;
  if (product && c && /vec/.test(b)) return `${d}vec${r}`;
  if (product && c2 && /vec/.test(a)) return a.replace(/\d$/, c2);
  return a in KIND ? b : a;
}

/** The type of each name (`names`), and of each part in each struct or block (`parts`). `calls` has for each function of the shader its
 * versions, as `{ result, wants }`. */
export class Types {
  names = new Map(Object.entries(GIVEN));
  parts = new Map();
  calls = new Map();

  /** Remembers `float name[3]`, or `float[3] name`, whatever stands before it. */
  know(declared, into = this.names) {
    const m = /(\w+)((?:\[\w*\])*) (\w+)((?:\[\w*\])*);?$/.exec(declared.trim());
    if (m) into.set(m[3], m[1] + m[4] + m[2]);
    return m?.[3];
  }

  /** Whether this is a type, a function of the shader, or one of GLSL that naga is known to call. */
  knows(name) {
    return NUMBER.test(name) || name.endsWith(']') || this.parts.has(name) || this.calls.has(name) || [SAME, TURNS, FETCHES, IMAGES, OTHERS].some((x) => x.has(name));
  }

  /** The version of a function of the shader that takes `args`. */
  version(name, args) {
    const all = this.calls.get(name);
    if (!all || all.length === 1) return all?.[0];
    const given = args.map((a) => this.of(a));
    return all.find((v) => v.wants.length === given.length && v.wants.every((w, i) => w.type === given[i]));
  }

  /** The type of an expression, or `undefined` if it can't be told. */
  of(text) {
    const e = text.trim();
    const [, ...chosen] = divided(e, ' ? ');
    if (chosen.length) return this.of(divided(chosen.join(' ? '), ' : ')[0]);
    if ([' || ', ' ^^ ', ' && ', ' == ', ' != ', ' < ', ' > ', ' <= ', ' >= '].some((op) => divided(e, op).length > 1)) return 'bool';
    for (const ops of [[' | '], [' ^ '], [' & '], [' << ', ' >> '], [' + ', ' - '], [' * ', ' / ', ' % ']]) for (const op of ops) {
      const all = divided(e, op);
      if (all.length < 2) continue;
      const types = all.map((x) => this.of(x));
      return ops[0] === ' << ' ? types[0] : types.reduce((a, b) => together(a, b, op === ' * '));
    }
    if (/^[-+!~]/.test(e)) return this.of(e.slice(1));
    let m;
    if ((m = /^(?:\d|\.\d)[\w.]*(?:(?<=e)[+-]\d+\w*)?$/.exec(e))) return /^\d+$/.test(e) || /^0x[\da-f]+$/i.test(e) ? 'int' : /^\w+u$/i.test(e) ? 'uint' : /lf$/i.test(e) ? 'double' : 'float';
    if (e[0] === '(') { const end = closes(e, 0); return this.#part(this.of(e.slice(1, end)), e.slice(end + 1)); }
    if ((m = /^(\w+(?:\[\w*\])*)\(/.exec(e))) { const at = m[0].length - 1, end = closes(e, at); return this.#part(this.#call(m[1], divided(e.slice(at + 1, end), ', ')), e.slice(end + 1)); }
    if ((m = /^\w+/.exec(e))) return this.#part(this.names.get(m[0]), e.slice(m[0].length));
    return undefined;
  }

  /** The type of what `rest`, such as `[i].at.xy`, takes from a `type`. */
  #part(type, rest) {
    while (type && rest) {
      const base = /^\w+/.exec(type)[0], dims = type.slice(base.length), [, d, rows] = /^(d?)mat\dx(\d)$/.exec(base) ?? [];
      if (rest[0] === '[') {
        rest = rest.slice(closes(rest, 0) + 1);
        // The first of several is the outer one.
        type = dims ? base + dims.slice(closes(dims, 0) + 1) : rows ? `${d}vec${rows}` : made(taken(base)[0], 1);
        continue;
      }
      const [all, part] = /^\.(\w+)/.exec(rest) ?? [];
      if (!all || dims) return undefined;
      rest = rest.slice(all.length);
      type = this.parts.has(base) ? this.parts.get(base).get(part) : /vec/.test(base) ? made(taken(base)[0], part.length) : undefined;
    }
    return type;
  }

  #call(name, args) {
    if (NUMBER.test(name) || this.parts.has(name) || name.endsWith(']')) return name;
    if (this.calls.has(name)) return this.version(name, args)?.result;
    const first = () => this.of(args[0]);
    if (name === 'any' || name === 'all') return 'bool';
    if (TRUTHS.has(name)) return like(first(), 'b');
    if (name === 'floatBitsToUint') return like(first(), 'u');
    if (/^(?:floatBitsToInt|bitCount|findLSB|findMSB)$/.test(name)) return like(first(), 'i');
    if (/^u?intBitsToFloat$/.test(name)) return like(first(), '');
    if (PACKS.has(name)) return 'uint';
    if (/^unpack[SU]norm4x8$/.test(name)) return 'vec4';
    if (/^unpack(?:[SU]norm|Half)2x16$/.test(name)) return 'vec2';
    if (/^(?:dot|length|distance)$/.test(name)) return ONE[taken(first() ?? '')[0]];
    if (name === 'determinant') return first()?.startsWith('d') ? 'double' : 'float';
    if (name === 'transpose') return first()?.replace(/(\d)x(\d)/, '$2x$1');
    if (FETCHES.has(name) || IMAGES.has(name)) {
      const [, kind, what] = /^([iu]?)(sampler\w+|image\w+)$/.exec(first() ?? '') ?? [];
      return !what ? undefined : /Shadow$/.test(what) && !/Gather/.test(name) ? 'float' : IMAGES.has(name) ? ONE[kind] : `${kind}vec4`;
    }
    if (name === 'textureSize' || name === 'imageSize') return /3D|Array/.test(first() ?? '') ? 'ivec3' : /2D|Cube/.test(first() ?? '') ? 'ivec2' : undefined;
    if (!SAME.has(name)) return undefined;
    const all = args.map((a) => this.of(a));
    return all.find((t) => /^[iud]?vec/.test(t ?? '')) ?? all[0];
  }
}
