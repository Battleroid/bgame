// node pkg/bgame/src/assets/fixtures/make.mjs [--glb FOLDER]
// Writes `pkg/bgame/src/assets/fixtures_tests.blood`: small GLB files, and what has to come out of them. The results are worked out
// here in double precision and in another way than bgame does it (matrices put together one by one, rotations by turning
// the axes, pictures by the area each pixel covers), so that a mistake in bgame isn't repeated on both sides.
// `--glb` also writes the files themselves, to look at in a viewer.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const F32 = 5126, U32 = 5125, U16 = 5123, I16 = 5122, U8 = 5121, I8 = 5120;
const KIND = { [F32]: [4, 'writeFloatLE', 'readFloatLE'], [U32]: [4, 'writeUInt32LE', 'readUInt32LE'], [U16]: [2, 'writeUInt16LE', 'readUInt16LE'],
  [I16]: [2, 'writeInt16LE', 'readInt16LE'], [U8]: [1, 'writeUInt8', 'readUInt8'], [I8]: [1, 'writeInt8', 'readInt8'] };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const f32 = Math.fround;

// --- GLB ---------------------------------------------------------------------------------------------------------------

class Glb {
  constructor() { this.bin = Buffer.alloc(0); this.json = { asset: { version: '2.0', generator: 'bgame fixtures' }, buffers: [{ byteLength: 0 }], bufferViews: [], accessors: [] }; }
  view(bytes, more = {}) {
    while (this.bin.length % 4) this.bin = Buffer.concat([this.bin, Buffer.alloc(1)]);
    this.json.bufferViews.push({ buffer: 0, byteOffset: this.bin.length, byteLength: bytes.length, ...more });
    this.bin = Buffer.concat([this.bin, bytes]);
    return this.json.bufferViews.length - 1;
  }
  accessor(a) { this.json.accessors.push(a); return this.json.accessors.length - 1; }
  list(type, componentType, xs, more = {}) {
    return this.accessor({ bufferView: this.view(pack(componentType, xs)), componentType, count: xs.length / WIDTH[type], type, ...more });
  }
  /** Several attributes in turn in one view. `parts`: [type, componentType, numbers, more]. Gives the accessors. */
  interleaved(count, stride, parts) {
    const bytes = Buffer.alloc(count * stride);
    let at = 0;
    const offsets = parts.map(([type, ct, xs]) => {
      const w = WIDTH[type], [size, write] = KIND[ct];
      for (let i = 0; i < count; i++) for (let k = 0; k < w; k++) bytes[write](xs[i * w + k], i * stride + at + k * size);
      const here = at; at += Math.ceil(w * size / 4) * 4; return here;
    });
    const bufferView = this.view(bytes, { byteStride: stride });
    return parts.map(([type, componentType, , more], i) => this.accessor({ bufferView, byteOffset: offsets[i], componentType, count, type, ...more }));
  }
  bytes() {
    this.json.buffers[0].byteLength = this.bin.length;
    let json = Buffer.from(JSON.stringify(this.json));
    json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
    const bin = Buffer.concat([this.bin, Buffer.alloc((4 - this.bin.length % 4) % 4)]);
    const head = (kind, len) => { const h = Buffer.alloc(8); h.writeUInt32LE(len, 0); h.write(kind, 4, 'latin1'); return h; };
    const top = Buffer.alloc(12); top.write('glTF', 0, 'latin1'); top.writeUInt32LE(2, 4); top.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
    return Buffer.concat([top, head('JSON', json.length), json, head('BIN\0', bin.length), bin]);
  }
}
function pack(ct, xs) { const [size, write] = KIND[ct]; const b = Buffer.alloc(xs.length * size); xs.forEach((x, i) => b[write](x, i * size)); return b; }

// --- PNG ---------------------------------------------------------------------------------------------------------------

function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; }
function png(w, h, rgba) {
  const chunk = (kind, data) => { const body = Buffer.concat([Buffer.from(kind, 'latin1'), data]); const n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(body)); return Buffer.concat([n, body, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.concat([...Array(h).keys()].map((y) => Buffer.concat([Buffer.from([0]), Buffer.from(rgba.slice(y * w * 4, (y + 1) * w * 4))])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const toLight = (b) => { const s = b / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const toByte = (x) => Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
/** How much of new pixel `i` each old one covers: overlap of [i, i + 1] * long / short with [k, k + 1]. */
function cover(i, long, short) {
  const from = i * long / short, to = (i + 1) * long / short;
  return [...Array(long).keys()].map((k) => [k, Math.max(0, Math.min(to, k + 1) - Math.max(from, k)) / (to - from)]).filter(([, s]) => s > 0);
}
/** All sizes after the first, as bytes. */
function mips(w, h, rgba, kind) {
  let px = [];
  for (let i = 0; i < w * h; i++) {
    const c = rgba.slice(i * 4, i * 4 + 4);
    px.push(kind === 'color' ? [toLight(c[0]), toLight(c[1]), toLight(c[2]), c[3] / 255] : kind === 'normal' ? [c[0] / 127.5 - 1, c[1] / 127.5 - 1, c[2] / 127.5 - 1, c[3] / 255] : c.map((x) => x / 255));
  }
  const out = [];
  while (w > 1 || h > 1) {
    const [nw, nh] = [Math.max(1, w >> 1), Math.max(1, h >> 1)], next = [];
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let plain = [0, 0, 0, 0], solid = [0, 0, 0];
      for (const [j, sy] of cover(y, h, nh)) for (const [i, sx] of cover(x, w, nw)) {
        const c = px[j * w + i];
        plain = plain.map((p, k) => p + c[k] * sx * sy); solid = solid.map((p, k) => p + c[k] * c[3] * sx * sy);
      }
      if (kind === 'color' && plain[3] > 0) plain = [...solid.map((s) => s / plain[3]), plain[3]];
      if (kind === 'normal') { const l = Math.hypot(plain[0], plain[1], plain[2]); plain = [plain[0] / l, plain[1] / l, plain[2] / l, plain[3]]; }
      next.push(plain);
      const b = (x) => Math.round(x * 255);
      out.push(...(kind === 'color' ? plain.slice(0, 3).map(toByte) : kind === 'normal' ? plain.slice(0, 3).map((x) => b(x / 2 + 0.5)) : plain.slice(0, 3).map(b)), b(plain[3]));
    }
    px = next; w = nw; h = nh;
  }
  return out;
}

/** The same with plain means, each size from the bytes of the one before, and a middle to the even byte. */
function plainMips(w, h, bytes, color) {
  const even = (x) => { const r = Math.round(x * 1e8) / 1e8, d = Math.floor(r); return r - d === 0.5 ? d + d % 2 : Math.round(r); };
  const shade = (x) => 255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055), out = [];
  while (w > 1 || h > 1) {
    const [nw, nh] = [Math.max(1, w >> 1), Math.max(1, h >> 1)], next = [];
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let n = 0; n < 4; n++) {
      let sum = 0;
      for (const [j, sy] of cover(y, h, nh)) for (const [i, sx] of cover(x, w, nw)) { const b = bytes[(j * w + i) * 4 + n]; sum += sy * sx * (color && n < 3 ? toLight(b) : b); }
      next.push(even(color && n < 3 ? shade(sum) : sum));
    }
    out.push(...next); bytes = next; w = nw; h = nh;
  }
  return out;
}

// --- Mathematics, in doubles ------------------------------------------------------------------------------------------------

const unit = (q) => { const l = Math.hypot(...q); return q.map((x) => x / l); };
const qmul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
const turn = (q, v) => { const [x, y, z] = qmul(qmul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]); return [x, y, z]; };
const about = (axis, deg) => { const a = deg * Math.PI / 360, u = unit(axis); return [...u.map((x) => x * Math.sin(a)), Math.cos(a)]; };
const mul = (a, b) => { const o = Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const matrix = ({ t, r, s }) => {
  const move = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...t, 1];
  const rot = [...turn(r, [1, 0, 0]), 0, ...turn(r, [0, 1, 0]), 0, ...turn(r, [0, 0, 1]), 0, 0, 0, 0, 1];
  const size = [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1];
  return mul(mul(move, rot), size);
};
const lerp = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const slerp = (a, b, t) => { let d = dot(a, b); if (d < 0) { b = b.map((x) => -x); d = -d; } if (d > 1 - 1e-12) return unit(lerp(a, b, t)); const w = Math.acos(d); return a.map((x, i) => (x * Math.sin((1 - t) * w) + b[i] * Math.sin(t * w)) / Math.sin(w)); };
const nlerp = (a, b, t) => unit(lerp(a, dot(a, b) < 0 ? b.map((x) => -x) : b, t));
/** The inverse of a matrix whose last row is 0, 0, 0, 1, by Gauss and Jordan. */
function inverse(m) {
  const a = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => m[c * 4 + r]).concat([0, 1, 2, 3].map((c) => +(c === r))));
  for (let c = 0; c < 4; c++) {
    const p = [c, c + 1, c + 2, c + 3].filter((r) => r < 4).reduce((x, y) => (Math.abs(a[y][c]) > Math.abs(a[x][c]) ? y : x));
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c]; a[c] = a[c].map((x) => x / d);
    for (let r = 0; r < 4; r++) if (r !== c) { const k = a[r][c]; a[r] = a[r].map((x, i) => x - k * a[c][i]); }
  }
  return [0, 1, 2, 3].flatMap((c) => [0, 1, 2, 3].map((r) => a[r][c + 4]));
}

// --- Models as this script knows them ---------------------------------------------------------------------------------------

const rest = (n) => ({ t: (n.translation ?? [0, 0, 0]).map(f32), r: unit((n.rotation ?? [0, 0, 0, 1]).map(f32)), s: (n.scale ?? [1, 1, 1]).map(f32) });
const parents = (nodes) => { const p = nodes.map(() => -1); nodes.forEach((n, i) => (n.children ?? []).forEach((c) => { p[c] = i; })); return p; };
function worlds(nodes, pose) {
  const p = parents(nodes), at = (i) => (p[i] < 0 ? matrix(pose[i]) : mul(at(p[i]), matrix(pose[i])));
  return nodes.map((_, i) => at(i));
}
/** A clip on a pose. `clips`: [{ node, path, mode, times, values }], values as the file holds them after rounding. */
function sample(clip, seconds, pose) {
  const time = f32(seconds);
  const out = pose.map((n) => ({ ...n }));
  for (const { node, path, mode, times, values } of clip) {
    const w = path === 'r' ? 4 : 3, last = times.length - 1;
    const key = (i, part = 1) => { const each = mode === 'CUBICSPLINE' ? 3 : 1, at = (i * each + (each === 3 ? part : 0)) * w; return values.slice(at, at + w); };
    const whole = (i) => (path === 'r' ? unit(key(i)) : key(i));
    let v;
    if (time <= times[0]) v = whole(0);
    else if (time >= times[last]) v = whole(last);
    else {
      const i = times.findLastIndex((t) => t <= time), dt = times[i + 1] - times[i], u = (time - times[i]) / dt;
      if (mode === 'STEP') v = whole(i);
      else if (mode === 'LINEAR') v = path === 'r' ? slerp(whole(i), whole(i + 1), u) : lerp(whole(i), whole(i + 1), u);
      else {
        const [a, da, b, db] = [whole(i), key(i, 2), whole(i + 1), key(i + 1, 0)];
        v = a.map((x, k) => (2 * u ** 3 - 3 * u ** 2 + 1) * x + dt * (u ** 3 - 2 * u ** 2 + u) * da[k] + (3 * u ** 2 - 2 * u ** 3) * b[k] + dt * (u ** 3 - u ** 2) * db[k]);
        if (path === 'r') v = unit(v);
      }
    }
    out[node][path] = v;
  }
  return out;
}
const blend = (a, b, t) => a.map((n, i) => ({ t: lerp(n.t, b[i].t, t), r: nlerp(n.r, b[i].r, t), s: lerp(n.s, b[i].s, t) }));

const PATH = { t: ['translation', 'VEC3'], r: ['rotation', 'VEC4'], s: ['scale', 'VEC3'] };
/** Adds an animation and gives it back as `sample` wants it. `ct` I16 stores rotations as normalized whole numbers. */
function animate(g, name, channels) {
  const samplers = [], shared = new Map(), out = [], json = [];
  for (const { node, path, mode = 'LINEAR', times, values, ct = F32 } of channels) {
    const key = times.join();
    if (!shared.has(key)) shared.set(key, g.list('SCALAR', F32, times));
    const stored = ct === I16 ? values.map((x) => Math.round(x * 32767)) : values;
    samplers.push({ input: shared.get(key), output: g.list(PATH[path][1], ct, stored, ct === I16 ? { normalized: true } : {}), interpolation: mode });
    json.push({ sampler: samplers.length - 1, target: { node, path: PATH[path][0] } });
    out.push({ node, path, mode, times: times.map(f32), values: ct === I16 ? stored.map((x) => Math.max(x / 32767, -1)) : values.map(f32) });
  }
  (g.json.animations ??= []).push({ name, channels: json, samplers });
  return out;
}

// --- The files ------------------------------------------------------------------------------------------------------------

const out = [], files = {};
const text = (name, value) => out.push(`priv const ${name}: str = "${value}"`);
const numbers = (name, xs) => out.push(`priv const ${name}: [f32; ${xs.length}] = [${xs.map((x) => { const s = String(+x.toFixed(7) || 0); return /[.e]/.test(s) ? s : `${s}.0`; }).join(', ')}]`);
const bytes = (name, xs) => out.push(`priv const ${name}: [u8; ${xs.length}] = [${xs.join(', ')}]`);
const file = (name, g) => { const b = g.bytes(); files[name.toLowerCase()] = b; text(name, b.toString('base64')); return b; };

// A figure with a skin and three clips. The nodes are in a jumble on purpose: children before parents.
const colorPicture = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 255, 255], [10, 20, 30, 0], [200, 100, 50, 128], [128, 128, 128, 255], [0, 0, 0, 255],
  [255, 255, 0, 64], [90, 90, 90, 255], [255, 0, 255, 0], [0, 255, 255, 0], [12, 200, 99, 255], [77, 7, 177, 255], [250, 128, 3, 200]].flat();
const normalPicture = [...Array(16).keys()].flatMap((i) => { const n = unit([Math.sin(i), Math.cos(i * 2) * 0.7, 1.2]); return [...n.map((x) => Math.round((x / 2 + 0.5) * 255)), 255]; });
{
  const g = new Glb();
  const nodes = [
    { name: 'Hand', children: [4], translation: [0, 0.5, 0], rotation: about([1, 0, 0], 20) },
    { name: 'Arm', children: [0], translation: [0.2, 0.6, 0.1], rotation: about([0, 0, 1], -35), scale: [1, 1.25, 1] },
    { name: 'Hips', children: [1], translation: [0, 1, 0] },
    { name: 'Body', mesh: 0, skin: 0, translation: [9, 9, 9] },
    { name: 'Grip', translation: [0.05, 0.1, -0.02], rotation: about([0, 1, 0], 90), extras: { mount: 'tool', reach: 0.35, both: true } },
    { name: 'Frame', children: [2, 3], translation: [0.5, 0, -0.25], rotation: about([0, 1, 0], 30), scale: [1.5, 1.5, 1.5] },
    { name: 'Spare', translation: [3, 0, 0] },
  ];
  const restPose = nodes.map(rest), restWorld = worlds(nodes, restPose), joints = [2, 1, 0];
  const binds = joints.map((j) => inverse(restWorld[j]).map((x, i) => (i % 4 === 3 ? +(i === 15) : f32(x))));
  const [position, normal, skinJoints, weights] = g.interleaved(4, 32, [
    ['VEC3', F32, [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0.5]], ['VEC3', F32, [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]],
    ['VEC4', U8, [0, 1, 2, 0, 1, 2, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0]], ['VEC4', U8, [128, 64, 63, 0, 200, 55, 0, 0, 255, 0, 0, 0, 100, 0, 0, 0], { normalized: true }]]);
  const uv = g.list('VEC2', U16, [0, 0, 65535, 0, 65535, 65535, 0, 13107], { normalized: true });
  const uv2 = g.list('VEC2', F32, [0.25, 0.5, 0.75, 0.5, 0.75, 1, 0.25, 1]);
  const tangent = g.list('VEC4', F32, [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, -1, 1, 0, 0, -1]);
  const color = g.interleaved(4, 4, [['VEC3', U8, [255, 0, 51, 0, 255, 102, 255, 255, 255, 0, 0, 0], { normalized: true }]])[0];
  const attributes = { POSITION: position, NORMAL: normal, TANGENT: tangent, TEXCOORD_0: uv, TEXCOORD_1: uv2, COLOR_0: color, JOINTS_0: skinJoints, WEIGHTS_0: weights };
  g.json.meshes = [{ name: 'Skinned', primitives: [
    { attributes, indices: g.list('SCALAR', U8, [0, 1, 2, 0, 2, 3]), material: 0 },
    { attributes: { POSITION: position, JOINTS_0: skinJoints, WEIGHTS_0: weights }, indices: g.list('SCALAR', U16, [0, 1, 2, 3]), mode: 6, material: 1 }] }];
  const image = (name, b) => ({ name, mimeType: 'image/png', bufferView: g.view(b) });
  g.json.images = [image('Paint', png(5, 3, colorPicture)), image('Bumps', png(4, 4, normalPicture)), image('Unused', png(1, 1, [1, 2, 3, 4]))];
  g.json.samplers = [{ magFilter: 9728, minFilter: 9985, wrapS: 33071, wrapT: 33648 }];
  g.json.textures = [{ source: 0, sampler: 0 }, { source: 1 }];
  g.json.materials = [
    { name: 'Cloth', pbrMetallicRoughness: { baseColorFactor: [0.5, 0.25, 1, 0.75], baseColorTexture: { index: 0 }, metallicFactor: 0.1, roughnessFactor: 0.9, metallicRoughnessTexture: { index: 0, texCoord: 1 } },
      normalTexture: { index: 1, scale: 0.5 }, occlusionTexture: { index: 0, strength: 0.75 }, emissiveFactor: [0, 0.5, 1], emissiveTexture: { index: 0 }, alphaMode: 'MASK', alphaCutoff: 0.25, doubleSided: true,
      extensions: { KHR_materials_emissive_strength: { emissiveStrength: 4 } }, extras: { sound: 'cloth "soft"', wear: 0.5 } },
    { name: 'Glass', alphaMode: 'BLEND' }];
  g.json.extensionsUsed = ['KHR_materials_emissive_strength'];
  g.json.skins = [{ name: 'Rig', joints, inverseBindMatrices: g.list('MAT4', F32, binds.flat()) }];
  g.json.nodes = nodes; g.json.scenes = [{ nodes: [5] }]; g.json.scene = 0;
  g.json.extras = { author: 'nobody' };
  const wave = animate(g, 'Wave', [
    { node: 1, path: 'r', times: [0, 0.5, 1.25], values: [about([0, 0, 1], -35), about([1, 0.5, 0], 110), about([0, 1, 0], -100).map((x) => -x)].flat() },
    { node: 0, path: 'r', times: [0, 0.5, 1.25], values: [about([1, 0, 0], 20), about([1, 0, 0], 20.5), about([1, 1, 0], 60)].flat() },
    { node: 2, path: 't', times: [0.25, 1], values: [0, 1, 0, 0.3, 1.2, -0.4] }]);
  const hop = animate(g, 'Hop', [
    { node: 2, path: 't', mode: 'STEP', times: [0, 0.4, 0.8], values: [0, 1, 0, 0, 1.5, 0, 0, 1.1, 0.2] },
    { node: 1, path: 'r', times: [0, 0.8], values: [about([0, 0, 1], -35), about([0, 0, 1], 80)].flat(), ct: I16 }]);
  const slope = [0.4, -0.2, 0.3, 0.1];
  const sway = animate(g, 'Sway', [
    { node: 2, path: 't', mode: 'CUBICSPLINE', times: [0, 1, 1.5], values: [0, 0, 0, 0, 1, 0, 0.5, 1, 0, 0.2, 0, 1, 0.2, 1.4, 0.1, -1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0] },
    { node: 1, path: 'r', mode: 'CUBICSPLINE', times: [0, 1, 1.5], values: [0, 0, 0, 0, ...about([0, 0, 1], -35), ...slope, ...slope, ...about([1, 0, 1], 45), 0, 0, 0, 0, 0, 0, 0, 0, ...about([0, 0, 1], -35), 0, 0, 0, 0] },
    { node: 4, path: 's', mode: 'CUBICSPLINE', times: [0, 1.5], values: [0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 2, 1, 0.5, 0, 0, 0] }]);
  file('FIGURE', g);

  const flat = (m) => m.flat();
  numbers('FIGURE_REST_WORLD', flat(restWorld));
  numbers('FIGURE_POSITIONS', [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0.5]);
  numbers('FIGURE_UVS', [0, 0, 1, 0, 1, 1, 0, 0.2]);
  numbers('FIGURE_COLORS', [1, 0, 0.2, 1, 0, 1, 0.4, 1, 1, 1, 1, 1, 0, 0, 0, 1]);
  numbers('FIGURE_WEIGHTS', [[128, 64, 63, 0], [200, 55, 0, 0], [255, 0, 0, 0], [100, 0, 0, 0]].flatMap((w) => w.map((x) => x / dot(w, [1, 1, 1, 1]))));
  bytes('FIGURE_PIXELS', colorPicture); bytes('FIGURE_COLOR_MIPS', mips(5, 3, colorPicture, 'color')); bytes('FIGURE_DATA_MIPS', mips(5, 3, colorPicture, 'data')); bytes('FIGURE_NORMAL_MIPS', mips(4, 4, normalPicture, 'normal'));
  // 16 x 12 and 7 x 5, bright, dark and very dark, where the middle between two bytes comes up often.
  const noise = [...Array(16 * 12 * 4).keys()].map((i) => ((Math.imul(i + 1, 0x9E3779B1) >>> 0) * 0x5851F42D % 4294967296 >>> 8) % [256, 40, 11][(i >> 4) % 3]);
  bytes('NOISE_PIXELS', noise);
  for (const [name, w, h] of [['EVEN', 16, 12], ['ODD', 7, 5]]) { bytes(`${name}_COLOR_PLAIN`, plainMips(w, h, noise, true)); bytes(`${name}_DATA_PLAIN`, plainMips(w, h, noise, false)); }

  // Each moment: where each node is in the model, in the order of the file.
  const moments = [[wave, -1], [wave, 0.1], [wave, 0.3], [wave, 0.5], [wave, 0.7], [wave, 1.1], [wave, 9], [hop, 0.39], [hop, 0.4], [hop, 0.6], [sway, 0.2], [sway, 0.75], [sway, 1.3]];
  numbers('FIGURE_MOMENTS', moments.map(([, t]) => t));
  bytes('FIGURE_MOMENT_CLIPS', moments.map(([c]) => [wave, hop, sway].indexOf(c)));
  numbers('FIGURE_MOMENT_WORLDS', moments.flatMap(([c, t]) => flat(worlds(nodes, sample(c, t, restPose)))));
  // Two poses mixed, then the hand bent, and what the GPU gets of it.
  const bent = blend(sample(wave, 0.7, restPose), sample(sway, 0.4, restPose), 0.3);
  bent[0].r = qmul(bent[0].r, about([0, 1, 0], 40));
  numbers('FIGURE_BENT_WORLD', flat(worlds(nodes, bent)));
  numbers('FIGURE_BENT_JOINTS', flat(joints.map((j, i) => mul(worlds(nodes, bent)[j], binds[i]))));

  // A cousin: the same names in another order, longer bones, one node more. The clip's movements are stretched to fit.
  const h = new Glb();
  const cousin = [
    { name: 'Frame', children: [1], translation: [0, 0, 0] },
    { name: 'Hips', children: [2, 4], translation: [0, 1.8, 0] },
    { name: 'Arm', children: [3], translation: [0.3, 1, 0.1], rotation: about([0, 0, 1], -35) },
    { name: 'Hand', translation: [0, 0.8, 0], rotation: about([1, 0, 0], 20) },
    { name: 'Tail', translation: [0, 0, 0.4] }];
  h.json.nodes = cousin; h.json.scenes = [{ nodes: [0] }]; h.json.scene = 0;
  h.view(Buffer.from([0, 0, 0, 0]));
  file('COUSIN', h);
  const cousinRest = cousin.map(rest), to = (n) => cousin.findIndex((c) => c.name === nodes[n].name);
  const moved = wave.map((c) => {
    const target = to(c.node); if (c.path !== 't') return { ...c, node: target };
    const a = restPose[c.node].t, b = cousinRest[target].t, k = Math.hypot(...b) / Math.hypot(...a);
    return { ...c, node: target, values: c.values.map((x, i) => b[i % 3] + (x - a[i % 3]) * k) };
  });
  numbers('COUSIN_WAVE_WORLD', flat(worlds(cousin, sample(moved, 0.7, cousinRest))));
}

// One mesh for each way to store numbers.
{
  const g = new Glb(), want = [];
  const plain = [0, 1, -2, 3, -4, 5, 60, 70, -80, 9, 10, 11], whole = plain.map(Math.abs);
  const mesh = (name, attributes, more = {}) => (g.json.meshes ??= []).push({ name, primitives: [{ attributes, ...more }] });
  const add = (name, ct, xs, scale) => {
    // 16 bytes for each vertex, whatever its size: the gap has to be stepped over.
    mesh(name, { POSITION: g.interleaved(4, 16, [['VEC3', ct, xs, scale ? { normalized: true } : {}]])[0] }, { indices: g.list('SCALAR', U32, [0, 1, 2, 2, 3, 0]) });
    want.push(...xs.map((x) => (scale ? Math.max(x / scale, -1) : x)));
  };
  add('i8', I8, plain); add('u8', U8, whole); add('i16', I16, plain); add('u16', U16, whole); add('u32', U32, whole); add('f32', F32, plain.map((x) => x / 4));
  want.splice(-12, 12, ...plain.map((x) => x / 4));
  add('i8n', I8, plain.map((x) => (x === -80 ? -128 : x)), 127); add('u8n', U8, whole.map((x) => x * 3), 255); add('i16n', I16, plain.map((x) => (x === -80 ? -32768 : x * 300)), 32767); add('u16n', U16, whole.map((x) => x * 700), 65535);
  // Sparse: some of a list replaced, and a list that is all 0 but for one.
  const sparse = (places, ct, values) => ({ count: places.length, indices: { bufferView: g.view(pack(ct, places)), componentType: ct }, values: { bufferView: g.view(pack(F32, values)) } });
  mesh('sparse', { POSITION: g.accessor({ bufferView: g.view(pack(F32, plain)), componentType: F32, count: 4, type: 'VEC3', sparse: sparse([1, 3], U16, [7, 7.5, 8, 9, 9.5, 10]) }) }, { mode: 5 });
  want.push(...plain.slice(0, 3), 7, 7.5, 8, ...plain.slice(6, 9), 9, 9.5, 10);
  mesh('zeros', { POSITION: g.accessor({ componentType: F32, count: 4, type: 'VEC3', sparse: sparse([2], U8, [1, 2, 3]) }) }, { mode: 6 });
  want.push(0, 0, 0, 0, 0, 0, 1, 2, 3, 0, 0, 0);
  // Nodes placed by a matrix, one of them mirrored.
  const placed = [{ t: [1, 2, 3], r: about([1, 2, 3], 170), s: [2, 0.5, 3] }, { t: [0, -1, 0], r: about([0, 1, 1], 95), s: [-1, 1, 2] }, { t: [0, 0, 0], r: about([0, 1, 0], 180), s: [1, 1, 1] }, { t: [0, 0, 0], r: about([1, 0, 0.1], 179), s: [1, 1, 1] }].map(matrix);
  g.json.nodes = placed.map((matrix, i) => ({ name: `M${i}`, matrix, mesh: i }));
  file('NUMBERS', g);
  numbers('NUMBERS_POSITIONS', want); numbers('NUMBERS_MATRICES', placed.flat());
}

writeFileSync(fileURLToPath(new URL('../fixtures_tests.blood', import.meta.url)), `/// Made by \`node pkg/bgame/src/assets/fixtures/make.mjs\`: don't edit. Small GLB files as Base64, and what has to come out of them.
namespace bgame

${out.join('\n')}
`);
const folder = process.argv.indexOf('--glb');
if (folder > 0) { mkdirSync(process.argv[folder + 1], { recursive: true }); for (const [name, b] of Object.entries(files)) writeFileSync(join(process.argv[folder + 1], `${name}.glb`), b); }
console.log(Object.entries(files).map(([n, b]) => `${n}: ${b.length} bytes`).join(', '));
