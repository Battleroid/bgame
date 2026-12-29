// Reads what a backend must know out of the SPIR-V that naga writes for one entry point (`-g`, so that names are in it):
// bindings, vertex inputs, outputs, workgroup size, and which texture is read with which sampler.

const STAGES = { 0: 'vertex', 4: 'fragment', 5: 'compute' };
const DIMENSIONS = { 0: '1d', 1: '2d', 2: '3d', 3: 'cube' };
/** SPIR-V image formats, by their WebGPU names. */
const FORMATS = {
  1: 'rgba32float', 2: 'rgba16float', 3: 'r32float', 4: 'rgba8unorm', 5: 'rgba8snorm', 6: 'rg32float', 7: 'rg16float', 8: 'r11g11b10ufloat', 9: 'r16float', 10: 'rgba16unorm', 11: 'rgb10a2unorm', 12: 'rg16unorm', 13: 'rg8unorm', 14: 'r16unorm', 15: 'r8unorm',
  16: 'rgba16snorm', 17: 'rg16snorm', 18: 'rg8snorm', 19: 'r16snorm', 20: 'r8snorm', 21: 'rgba32sint', 22: 'rgba16sint', 23: 'rgba8sint', 24: 'r32sint', 25: 'rg32sint', 26: 'rg16sint', 27: 'rg8sint', 28: 'r16sint', 29: 'r8sint',
  30: 'rgba32uint', 31: 'rgba16uint', 32: 'rgba8uint', 33: 'r32uint', 34: 'rgb10a2uint', 35: 'rg32uint', 36: 'rg16uint', 37: 'rg8uint', 38: 'r16uint', 39: 'r8uint', 40: 'r64uint',
};
/** What a Vulkan device must be asked for before it takes the shader. The rest every device has. */
const CAPABILITIES = { 9: 'Float16', 10: 'Float64', 11: 'Int64', 22: 'Int16', 39: 'Int8', 35: 'SampleRateShading', 49: 'StorageImageExtendedFormats', 55: 'StorageImageReadWithoutFormat', 56: 'StorageImageWriteWithoutFormat', 57: 'MultiView', 61: 'GroupNonUniform' };
const ROW = { BUILTIN: 11, ARRAY_STRIDE: 6, MATRIX_STRIDE: 7, NON_WRITABLE: 24, NON_READABLE: 25, LOCATION: 30, BINDING: 33, SET: 34, OFFSET: 35 };
const up = (n, to) => Math.ceil(n / to) * to;

/** @param {Buffer} bytes one entry point, as `naga --entry-point X --compact -g` writes it */
export function reflect(bytes) {
  const w = new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  if (w[0] !== 0x07230203) throw new Error('not SPIR-V');
  const names = new Map(), types = new Map(), constants = new Map(), variables = new Map(), marks = new Map(), memberMarks = new Map(), functions = new Map();
  const capabilities = [];
  let entry = null, local = null, inside = null;
  const text = (at) => { const b = Buffer.from(w.buffer, at * 4); return b.toString('utf8', 0, b.indexOf(0)); };
  const mark = (map, key, what, value) => { if (!map.has(key)) map.set(key, {}); map.get(key)[what] = value ?? true; };

  for (let i = 5; i < w.length;) {
    const op = w[i] & 0xffff, n = w[i] >>> 16, a = w.subarray(i + 1, i + n);
    if (!n) throw new Error('broken SPIR-V');
    switch (op) {
      case 17: if (![1, 50].includes(a[0])) capabilities.push(CAPABILITIES[a[0]] ?? `spirv-${a[0]}`); break;
      case 5: names.set(a[0], text(i + 2)); break;
      case 15: if (entry) throw new Error('more than one entry point'); entry = { stage: STAGES[a[0]], id: a[1], name: text(i + 3) }; break;
      case 16: if (a[1] === 17) local = [...a.subarray(2, 5)]; break;
      case 71: mark(marks, a[0], a[1], a[2]); break;
      case 72: mark(memberMarks, `${a[0]} ${a[1]}`, a[2], a[3]); break;
      case 20: types.set(a[0], { kind: 'bool' }); break;
      case 21: types.set(a[0], { kind: a[2] ? 'i32' : 'u32', bytes: a[1] / 8 }); break;
      case 22: types.set(a[0], { kind: a[1] === 16 ? 'f16' : 'f32', bytes: a[1] / 8 }); break;
      case 23: types.set(a[0], { kind: 'vector', of: a[1], many: a[2] }); break;
      case 24: types.set(a[0], { kind: 'matrix', of: a[1], many: a[2] }); break;
      case 25: types.set(a[0], { kind: 'image', of: a[1], dimension: a[2], depth: a[3] === 1, array: a[4] === 1, multisampled: a[5] === 1, storage: a[6] === 2, format: a[7] }); break;
      case 26: types.set(a[0], { kind: 'sampler' }); break;
      case 28: types.set(a[0], { kind: 'array', of: a[1], many: a[2] }); break;
      case 29: types.set(a[0], { kind: 'array', of: a[1], many: null }); break;
      case 30: types.set(a[0], { kind: 'struct', members: [...a.subarray(1)] }); break;
      case 32: types.set(a[0], { kind: 'pointer', class: a[1], of: a[2] }); break;
      case 43: constants.set(a[1], a[2]); break;
      case 59: if (!inside) variables.set(a[1], { type: types.get(a[0]).of, class: a[2] }); break;
      case 54: inside = { params: [], ops: [] }; functions.set(a[1], inside); break;
      case 55: inside.params.push(a[1]); break;
      case 56: inside = null; break;
      default: if (inside) inside.ops.push([op, a]);
    }
    i += n;
  }

  const align = (id) => {
    const t = types.get(id);
    if (t.kind === 'vector') return types.get(t.of).bytes * (t.many === 2 ? 2 : 4);
    if (t.kind === 'matrix' || t.kind === 'array') return align(t.of);
    if (t.kind === 'struct') return Math.max(...t.members.map(align));
    return t.bytes;
  };
  /** Bytes, a list without an end counted as one. */
  const size = (id, stride) => {
    const t = types.get(id);
    if (t.kind === 'vector') return types.get(t.of).bytes * t.many;
    if (t.kind === 'matrix') return stride * t.many;
    if (t.kind === 'array') return marks.get(id)[ROW.ARRAY_STRIDE] * (t.many === null ? 1 : constants.get(t.many));
    if (t.kind === 'struct') { const last = t.members.length - 1, m = memberMarks.get(`${id} ${last}`); return up(m[ROW.OFFSET] + size(t.members[last], m[ROW.MATRIX_STRIDE]), align(id)); }
    return t.bytes;
  };
  /** Where GLSL puts things (std140 or std430) beside where WGSL has them. naga writes no offsets into GLSL, so they have to agree. Gives [align, size] or throws. */
  const laid = (id, round, path) => {
    const t = types.get(id), base = align(id);
    if (t.kind === 'matrix') { const [a] = laid(t.of, round, path), own = up(a, round); return [own, own * t.many]; }
    if (t.kind === 'array') {
      const [a, s] = laid(t.of, round, `${path}[]`), own = up(a, round), stride = up(s, own), is = marks.get(id)[ROW.ARRAY_STRIDE];
      if (stride !== is) throw new Error(`${path}: an element takes ${is} bytes in WGSL and ${stride} in GLSL`);
      return [own, stride * (t.many === null ? 1 : constants.get(t.many))];
    }
    if (t.kind !== 'struct') return [base, size(id)];
    let at = 0, own = round;
    t.members.forEach((m, i) => {
      const [a, s] = laid(m, round, `${path}.${i}`), is = memberMarks.get(`${id} ${i}`)[ROW.OFFSET];
      at = up(at, a);
      if (at !== is) throw new Error(`${path}: member ${i} is at byte ${is} in WGSL and ${at} in GLSL`);
      [at, own] = [at + s, Math.max(own, a)];
    });
    return [own, up(at, own)];
  };
  const typeName = (id) => { const t = types.get(id); return t.kind === 'vector' ? `vec${t.many}<${typeName(t.of)}>` : t.kind; };

  // 42: the number of the vertex, 43: of the instance. In Direct3D both count from 0 whatever a draw begins with.
  const counts = (what) => [...variables].some(([id, v]) => v.class === 1 && marks.get(id)?.[ROW.BUILTIN] === what);
  const bindings = [], inputs = [], outputs = [], byId = new Map();
  for (const [id, v] of variables) {
    const m = marks.get(id) ?? {}, t = types.get(v.type), name = names.get(id) ?? '';
    if (m[ROW.LOCATION] !== undefined && (v.class === 1 || v.class === 3)) (v.class === 1 ? inputs : outputs).push({ location: m[ROW.LOCATION], name, type: typeName(v.type) });
    if (m[ROW.SET] === undefined) continue;
    const b = { group: m[ROW.SET], binding: m[ROW.BINDING], name };
    byId.set(id, b);
    bindings.push(b);
    if (t.kind === 'sampler') Object.assign(b, { kind: 'sampler', comparison: false });
    else if (t.kind === 'image') {
      const dimension = `${DIMENSIONS[t.dimension]}${t.array ? '-array' : ''}`;
      if (t.storage) Object.assign(b, { kind: 'storageTexture', access: m[ROW.NON_READABLE] ? 'write' : m[ROW.NON_WRITABLE] ? 'read' : 'read_write', dimension, format: FORMATS[t.format] ?? `spirv-${t.format}` });
      else Object.assign(b, { kind: 'texture', dimension, sample: t.depth ? 'depth' : { f32: 'float', i32: 'sint', u32: 'uint' }[types.get(t.of).kind], ...(t.multisampled && { multisampled: true }), filtered: false });
    } else {
      // naga puts what isn't a struct with a list at its end into a struct of its own, so the list may be deeper.
      const uniform = v.class === 2, endOf = (id) => (types.get(id).kind === 'struct' ? endOf(types.get(id).members.at(-1)) : id), end = endOf(v.type), endless = types.get(end).kind === 'array' && types.get(end).many === null;
      Object.assign(b, { kind: uniform ? 'uniform' : 'storage', ...(!uniform && { access: m[ROW.NON_WRITABLE] ? 'read' : 'read_write' }), size: size(v.type), ...(endless && { stride: marks.get(end)[ROW.ARRAY_STRIDE] }) });
      try { laid(v.type, uniform ? 16 : 1, name); } catch (e) { b.glsl = e.message; }
    }
  }

  // Which texture goes with which sampler. Both may come in as parameters, so a function tells its callers in terms of its own.
  const told = new Map();
  const pairsOf = (id) => {
    if (told.has(id)) return told.get(id);
    const { params, ops } = functions.get(id), from = new Map(params.map((p, i) => [p, i])), joined = new Map(), out = [];
    told.set(id, out);
    const origin = (x) => from.get(x) ?? byId.get(x) ?? null;
    for (const [op, a] of ops) {
      if (op === 61 || op === 83) { const o = origin(a[2]); if (o !== null) from.set(a[1], o); }
      else if (op === 86) joined.set(a[1], [origin(a[2]), origin(a[3])]);
      else if (op >= 87 && op <= 94) out.push([...joined.get(a[2]), op === 89 || op === 90 || op === 93 || op === 94]);
      else if (op === 96 || op === 97) out.push([...joined.get(a[2]), op === 97]);
      else if (op === 95 || (op >= 103 && op <= 107)) { const image = origin(a[2]); if (image !== null) out.push([image, null, false]); }
      else if (op === 57) { const args = [...a.subarray(3)].map(origin), at = (x) => (typeof x === 'number' ? args[x] : x); for (const [image, sampler, compare] of pairsOf(a[2])) out.push([at(image), at(sampler), compare]); }
    }
    return out;
  };
  const pairs = new Map();
  for (const [image, sampler, compare] of pairsOf(entry.id)) {
    if (image?.kind !== 'texture') continue;
    if (sampler) image.filtered = true;
    if (compare) sampler.comparison = true;
    pairs.set(`${image.group} ${image.binding} ${sampler?.group ?? -1} ${sampler?.binding ?? -1}`, { texture: image, sampler });
  }
  const order = (a, b) => a.group - b.group || a.binding - b.binding || (a.name < b.name ? -1 : 1);
  return {
    stage: entry.stage, name: entry.name, ...(local && { workgroup: local }), capabilities: capabilities.sort(),
    bindings: bindings.sort(order), pairs: [...pairs.values()],
    firstVertex: counts(42), firstInstance: counts(43),
    inputs: inputs.sort((a, b) => a.location - b.location), outputs: outputs.sort((a, b) => a.location - b.location),
  };
}
