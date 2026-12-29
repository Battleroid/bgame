// Loads from a texture as the card checks them. naga's checks of every place are left out of SPIR-V, since `robustImageAccess`
// covers columns, rows, layers and samples; a mip that doesn't exist it leaves open, so that check is put in here. What each API
// promises, and what this saves: docs/guide/shaders.md, "Loads outside a texture".

export class OddLoad extends Error {}

const OP = { capability: 17, typeBool: 20, typeInt: 21, typeFloat: 22, typeVector: 23, constant: 43, composite: 44, null: 46, function: 54, construct: 80, fetch: 95, queryLevels: 106, select: 169, less: 176 };
const IMAGE_QUERY = 50, LOD = 2, SAMPLE = 0x40;

/**
 * naga's SPIR-V with unchecked loads, and the mip looked at before each one: one that isn't there becomes the first mip, and
 * the place in it one that is outside, which is 0. Loads from mip 0 stay as they are, for every texture has it.
 * @param {Buffer} bytes of naga, before any other tool
 */
export function checkedMips(bytes) {
  const w = new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), code = [];
  for (let i = 5; i < w.length; i += w[i] >>> 16) {
    if (!(w[i] >>> 16)) throw new Error('broken SPIR-V');
    code.push({ op: w[i] & 0xffff, a: w.subarray(i + 1, i + (w[i] >>> 16)), whole: w.subarray(i, i + (w[i] >>> 16)) });
  }
  let next = w[3];
  const added = [], known = new Map(), zeros = new Set(), typeOf = new Map(), shapes = new Map();
  const words = (op, ...a) => Uint32Array.of(((a.length + 1) << 16) | op, ...a);
  /** A type or constant that is there already, or a new one behind them all. A type must not be there twice. */
  const global = (key, make) => { if (!known.has(key)) { const id = next++; known.set(key, id); added.push(make(id)); } return known.get(key); };
  const type = (op, ...a) => global(`${op} ${a}`, (id) => words(op, id, ...a));
  for (const { op, a } of code) {
    if ([OP.typeBool, OP.typeInt, OP.typeFloat, OP.typeVector].includes(op)) { known.set(`${op} ${[...a.subarray(1)]}`, a[0]); shapes.set(a[0], { op, a: [...a.subarray(1)] }); }
    else if (op === OP.constant) { typeOf.set(a[1], a[0]); if (a.length === 3) { known.set(`c ${a[0]} ${a[2]}`, a[1]); if (a[2] === 0) zeros.add(a[1]); } }
    else if (op === OP.null) { typeOf.set(a[1], a[0]); zeros.add(a[1]); }
    // Every other instruction with a result and its type, for the types of places and mips.
    else if (a.length > 1 && shapes.has(a[0])) typeOf.set(a[1], a[0]);
  }
  const constant = (of, value) => global(`c ${of} ${value}`, (id) => words(OP.constant, of, id, value));
  let found = false;
  const out = [];
  for (const { op, a, whole } of code) {
    if (op !== OP.fetch) { out.push(whole); continue; }
    const [, , image, place, mask, mip] = a;
    if (mask === SAMPLE) { out.push(whole); continue; }
    if (mask !== LOD || a.length !== 6) throw new OddLoad('naga writes a load from a texture in another way. Correct tools/shaders/loads.mjs, or keep its checks with --keep-load-checks');
    if (zeros.has(mip)) { out.push(whole); continue; }
    const mipType = typeOf.get(mip), placeType = typeOf.get(place), shape = shapes.get(placeType);
    if (shapes.get(mipType)?.op !== OP.typeInt || ![OP.typeInt, OP.typeVector].includes(shape?.op)) throw new OddLoad('the place or the mip of a load from a texture has a type that is not known. Correct tools/shaders/loads.mjs, or keep its checks with --keep-load-checks');
    found = true;
    const bool = type(OP.typeBool), parts = shape.op === OP.typeVector ? shape.a[1] : 1, one = parts > 1 ? shape.a[0] : placeType;
    const last = constant(one, 0xffffffff), outside = parts > 1 ? global(`v ${placeType}`, (id) => words(OP.composite, placeType, id, ...Array(parts).fill(last))) : last;
    const many = next++, there = next++, at = next++, level = next++;
    // As numbers without a sign, so a mip below 0 is a large one.
    out.push(words(OP.queryLevels, type(OP.typeInt, 32, 0), many, image), words(OP.less, bool, there, mip, many));
    let choice = there;
    if (parts > 1) { choice = next++; out.push(words(OP.construct, type(OP.typeVector, bool, parts), choice, ...Array(parts).fill(there))); }
    out.push(words(OP.select, placeType, at, choice, place, outside), words(OP.select, mipType, level, there, mip, constant(mipType, 0)));
    const load = whole.slice();
    load[4] = at; load[6] = level;
    out.push(load);
  }
  if (!found) return bytes;
  const is = (x) => x[0] & 0xffff, first = out.findIndex((x) => is(x) === OP.function);
  out.splice(first, 0, ...added);
  if (!code.some(({ op, a }) => op === OP.capability && a[0] === IMAGE_QUERY)) out.splice(1, 0, words(OP.capability, IMAGE_QUERY));
  const head = w.slice(0, 5);
  head[3] = next;
  return Buffer.concat([head, ...out].map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
}
