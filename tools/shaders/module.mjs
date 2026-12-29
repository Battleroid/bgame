// Reads the types and globals of a WGSL module out of naga's own picture of it (`naga x.wgsl x.txt`). SPIR-V doesn't have all of that:
// what @size and @align add at an end, or a matrix as it was before naga took it apart for a uniform buffer.

/** What Rust's `{:#?}` writes: numbers and words as they are, `Name { a: 1 }` as { is: 'Name', a: 1 }, `Name(x)` as { is: 'Name', of: [x] }, `{ [0]: x }` and `[x]` as lists. */
function parse(text) {
  const words = text.match(/"(?:[^"\\]|\\.)*"|[\w.-]+|[{}()[\]:,]/g);
  let i = 0;
  const all = (end) => { const out = []; while (words[i] !== end) { out.push(value()); if (words[i] === ',') i++; } i++; return out; };
  function value() {
    const w = words[i++];
    if (w === '[') { const first = all(']'); if (words[i] !== ':') return first; i++; return value(); }
    if (w === '{') return all('}');
    if (w[0] === '"') return JSON.parse(w);
    if (words[i] === '(') { i++; return { is: w, of: all(')') }; }
    if (words[i] === '{') {
      i++;
      const out = { is: w };
      while (words[i] !== '}') { const key = words[i]; i += 2; out[key] = value(); if (words[i] === ',') i++; }
      i++;
      return out;
    }
    return /^-?\d/.test(w) ? Number(w) : w;
  }
  return value();
}
const part = (text, name) => { const from = text.indexOf(`\n    ${name}: {`), to = text.indexOf('\n    }', from); return from < 0 || text.startsWith(`\n    ${name}: {}`, from) ? [] : parse(text.slice(from + name.length + 7, to + 6)); };
const some = (x) => (x?.is === 'Some' ? x.of[0] : null);
const up = (n, to) => Math.ceil(n / to) * to;

/** @returns {Map<string, { size?: number, stride?: number, format?: string, glsl?: string }>} what each global of `@group` is, by its name. `glsl` says why GLSL can't have it. */
export function globalsOf(text) {
  const types = part(text, 'types').map(({ inner }) => inner), at = ([i]) => types[i], MANY = { Bi: 2, Tri: 3, Quad: 4 };
  const size = (t) => {
    if (t.is === 'Scalar') return t.of[0].width;
    if (t.is === 'Atomic') return t.of[0].width;
    if (t.is === 'Vector') return t.scalar.width * MANY[t.size];
    if (t.is === 'Matrix') return MANY[t.columns] * columnOf(t);
    if (t.is === 'Array') return t.stride * (t.size === 'Dynamic' ? 1 : t.size.of[0]);
    if (t.is === 'Struct') return t.span;
    throw new Error(`no size of ${t.is}`);
  };
  const columnOf = (t) => t.scalar.width * (t.rows === 'Bi' ? 2 : 4);
  const strideOf = (t) => (t.is === 'Struct' ? strideOf(at(t.members.at(-1).ty)) : t.is === 'Array' && t.size === 'Dynamic' ? t.stride : undefined);
  /** Where GLSL puts things, std140 with `round` 16 and std430 with 1: naga writes no offsets into GLSL, so they have to be those of WGSL. Gives [align, size], or throws. */
  const laid = (t, round, path) => {
    if (t.is === 'Scalar' || t.is === 'Atomic') return [size(t), size(t)];
    if (t.is === 'Vector') return [t.scalar.width * (t.size === 'Bi' ? 2 : 4), size(t)];
    const differ = (what, is, gl) => { if (is !== gl) throw new Error(`${path}: ${what} ${is} in WGSL and ${gl} in GLSL`); };
    if (t.is === 'Matrix') { const own = up(columnOf(t), round); differ('bytes from column to column are', columnOf(t), own); return [own, own * MANY[t.columns]]; }
    if (t.is === 'Array') { const [a, s] = laid(at(t.base), round, `${path}[]`), own = up(a, round), stride = up(s, own); differ('bytes from element to element are', t.stride, stride); return [own, size(t)]; }
    if (t.is !== 'Struct') throw new Error(`${path}: GLSL has no ${t.is} in a buffer`);
    let end = 0, own = round;
    for (const m of t.members) {
      const name = `${path}.${some(m.name) ?? '?'}`, [a, s] = laid(at(m.ty), round, name);
      end = up(end, a);
      if (end !== m.offset) throw new Error(`${name}: is at byte ${m.offset} in WGSL and at ${end} in GLSL`);
      [end, own] = [end + s, Math.max(own, a)];
    }
    return [own, up(end, own)];
  };
  const out = new Map();
  for (const g of part(text, 'global_variables')) {
    const name = some(g.name), t = at(g.ty);
    if (!some(g.binding)) continue;
    if (t.is === 'Image') { out.set(name, t.class.is === 'Storage' ? { format: t.class.format.toLowerCase() } : {}); continue; }
    if (t.is === 'AccelerationStructure') { out.set(name, {}); continue; }
    if (t.is === 'Sampler') { out.set(name, { comparison: t.comparison === 'true' }); continue; }
    const known = { size: size(t), stride: strideOf(t) };
    try { laid(t, g.space === 'Uniform' ? 16 : 1, name); } catch (e) { known.glsl = e.message; }
    out.set(name, known);
  }
  return out;
}
