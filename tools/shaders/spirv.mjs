// Reads what a backend must know out of the SPIR-V that naga writes for one entry point (`-g`, so that names are in it):
// bindings, vertex inputs, outputs, workgroup size, and which texture is read with which sampler.

const STAGES = { 0: 'vertex', 4: 'fragment', 5: 'compute' };
const DIMENSIONS = { 0: '1d', 1: '2d', 2: '3d', 3: 'cube' };
/** Those that naga writes and every Vulkan device has, with nothing to ask for ("SPIR-V Capabilities" in Vulkan's specification says `VK_VERSION_1_0`): Shader, Sampled1D, Image1D, ImageQuery, DerivativeControl. */
const ALWAYS = [1, 43, 44, 50, 51];
/** Names of others. A Vulkan device must be asked for these before it takes the shader. For StorageImageExtendedFormats it is the format that must be asked for. */
const CAPABILITIES = { 9: 'Float16', 10: 'Float64', 11: 'Int64', 22: 'Int16', 39: 'Int8', 35: 'SampleRateShading', 49: 'StorageImageExtendedFormats', 55: 'StorageImageReadWithoutFormat', 56: 'StorageImageWriteWithoutFormat', 57: 'MultiView', 61: 'GroupNonUniform', 32: 'ClipDistance', 45: 'SampledCubeArray', 6018: 'DotProductInput4x8BitPacked', 6019: 'DotProduct', 4472: 'RayQuery' };
const ROW = { BUILTIN: 11, NON_WRITABLE: 24, NON_READABLE: 25, LOCATION: 30, INDEX: 32, BINDING: 33, SET: 34 };

/** @param {Buffer} bytes one entry point, as `naga --entry-point X --compact -g` writes it
 * @param globals of module.mjs: sizes and formats, which SPIR-V has not or not as WGSL has them */
export function reflect(bytes, globals) {
  const w = new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  if (w[0] !== 0x07230203) throw new Error('not SPIR-V');
  const names = new Map(), types = new Map(), variables = new Map(), marks = new Map(), functions = new Map();
  const capabilities = [];
  let entry = null, local = null, inside = null;
  const text = (at) => { const b = Buffer.from(w.buffer, at * 4); return b.toString('utf8', 0, b.indexOf(0)); };

  for (let i = 5; i < w.length;) {
    const op = w[i] & 0xffff, n = w[i] >>> 16, a = w.subarray(i + 1, i + n);
    if (!n) throw new Error('broken SPIR-V');
    switch (op) {
      case 17: if (!ALWAYS.includes(a[0])) capabilities.push(CAPABILITIES[a[0]] ?? `spirv-${a[0]}`); break;
      case 5: names.set(a[0], text(i + 2)); break;
      case 15: if (entry) throw new Error('more than one entry point'); entry = { stage: STAGES[a[0]], id: a[1], name: text(i + 3) }; break;
      case 16: if (a[1] === 17) local = [...a.subarray(2, 5)]; break;
      case 71: if (!marks.has(a[0])) marks.set(a[0], {}); marks.get(a[0])[a[1]] = a[2] ?? true; break;
      case 20: types.set(a[0], { kind: 'bool' }); break;
      case 21: types.set(a[0], { kind: a[2] ? 'i32' : 'u32', bytes: a[1] / 8 }); break;
      case 22: types.set(a[0], { kind: a[1] === 16 ? 'f16' : 'f32', bytes: a[1] / 8 }); break;
      case 23: types.set(a[0], { kind: 'vector', of: a[1], many: a[2] }); break;
      case 24: types.set(a[0], { kind: 'matrix', of: a[1], many: a[2] }); break;
      case 25: types.set(a[0], { kind: 'image', of: a[1], dimension: a[2], depth: a[3] === 1, array: a[4] === 1, multisampled: a[5] === 1, storage: a[6] === 2 }); break;
      case 26: types.set(a[0], { kind: 'sampler' }); break;
      case 5341: types.set(a[0], { kind: 'rayScene' }); break;
      case 28: types.set(a[0], { kind: 'array', of: a[1], many: a[2] }); break;
      case 29: types.set(a[0], { kind: 'array', of: a[1], many: null }); break;
      case 30: types.set(a[0], { kind: 'struct', members: [...a.subarray(1)] }); break;
      case 32: types.set(a[0], { kind: 'pointer', class: a[1], of: a[2] }); break;
      case 59: if (!inside) variables.set(a[1], { type: types.get(a[0]).of, class: a[2] }); break;
      case 54: inside = { params: [], ops: [] }; functions.set(a[1], inside); break;
      case 55: inside.params.push(a[1]); break;
      case 56: inside = null; break;
      default: if (inside) inside.ops.push([op, a]);
    }
    i += n;
  }

  const typeName = (id) => { const t = types.get(id); return t.kind === 'vector' ? `vec${t.many}<${typeName(t.of)}>` : t.kind; };

  // 42: the number of the vertex, 43: of the instance. In Direct3D both count from 0 whatever a draw begins with.
  // 24: how many workgroups there are, which it doesn't tell at all.
  const counts = (what) => [...variables].some(([id, v]) => v.class === 1 && marks.get(id)?.[ROW.BUILTIN] === what);
  const bindings = [], inputs = [], outputs = [], byId = new Map();
  for (const [id, v] of variables) {
    const m = marks.get(id) ?? {}, t = types.get(v.type), name = names.get(id) ?? '';
    if (m[ROW.LOCATION] !== undefined && (v.class === 1 || v.class === 3)) (v.class === 1 ? inputs : outputs).push({ location: m[ROW.LOCATION], name, type: typeName(v.type), ...(m[ROW.INDEX] !== undefined && { blendSource: m[ROW.INDEX] }) });
    if (m[ROW.SET] === undefined) continue;
    const b = { group: m[ROW.SET], binding: m[ROW.BINDING], name };
    byId.set(id, b);
    bindings.push(b);
    if (t.kind === 'sampler') Object.assign(b, { kind: 'sampler', comparison: globals.get(name).comparison });
    else if (t.kind === 'rayScene') b.kind = 'rayScene';
    else if (t.kind === 'image') {
      const dimension = `${DIMENSIONS[t.dimension]}${t.array ? '-array' : ''}`;
      if (t.storage) Object.assign(b, { kind: 'storageTexture', access: m[ROW.NON_READABLE] ? 'write' : m[ROW.NON_WRITABLE] ? 'read' : 'read_write', dimension, format: globals.get(name).format });
      else Object.assign(b, { kind: 'texture', dimension, sample: t.depth ? 'depth' : { f32: 'float', i32: 'sint', u32: 'uint' }[types.get(t.of).kind], ...(t.multisampled && { multisampled: true }), filtered: false });
    } else {
      const { size, stride, glsl } = globals.get(name), uniform = v.class === 2;
      Object.assign(b, { kind: uniform ? 'uniform' : 'storage', ...(!uniform && { access: m[ROW.NON_WRITABLE] ? 'read' : 'read_write' }), size, ...(stride && { stride }), ...(glsl && { glsl }) });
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
  const pairs = new Map(), put = (texture, sampler, compare) => pairs.set(`${texture.group} ${texture.binding} ${sampler?.group ?? -1} ${sampler?.binding ?? -1}`, { texture, sampler, compare });
  for (const [image, sampler, compare] of pairsOf(entry.id)) {
    if (image?.kind !== 'texture') continue;
    if (sampler) image.filtered = true;
    put(image, sampler, compare);
  }
  for (const b of bindings) if (b.kind === 'texture') {
    const own = [...pairs].filter(([, p]) => p.texture === b);
    // In OpenGL one that is sampled is loaded from on the same unit. One that is only named has a unit, too.
    if (own.some(([, p]) => p.sampler && !p.compare)) { for (const [key, p] of own) if (!p.sampler) pairs.delete(key); } else if (!own.length) put(b, null, false);
  }
  const order = (a, b) => a.group - b.group || a.binding - b.binding || (a.name < b.name ? -1 : 1);
  return {
    stage: entry.stage, name: entry.name, ...(local && { workgroup: local }), capabilities: capabilities.sort(),
    bindings: bindings.sort(order), pairs: [...pairs.values()],
    firstVertex: counts(42), firstInstance: counts(43), countsGroups: counts(24),
    inputs: inputs.sort((a, b) => a.location - b.location), outputs: outputs.sort((a, b) => a.location - b.location || (a.blendSource ?? 0) - (b.blendSource ?? 0)),
  };
}
