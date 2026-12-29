// In OpenGL, NVIDIA's driver is slow with an array that each invocation has for itself (`var<private>`) and that is read at a changing
// place, such as the stack of a walk through a tree. In a compute shader this puts it into shared memory, with a part for each
// invocation. Why and how much: docs/guide/shaders.md, "Arrays of an invocation's own in OpenGL".
import { closes, divided } from './types.mjs';

/** What OpenGL 4.6 promises of shared memory, in bytes. */
export const SHARED = 32768;
const HEAD = /^\w+(?:\[\w+\])* \w+\(.*\) \{$/, OWN = /^(precise )?(\w+) (\w+)(?:\[(\d+)\])?((?:\[\d+\])*) = (.*);$/, IN_SHARED = /^(?:precise )?shared (\w+) \w+((?:\[\d+\])*);$/;

const up = (n, to) => Math.ceil(n / to) * to;

/** Bytes of a type, and of what it begins at a multiple, by the rules of std430. */
function sizeOf(type, dims, structs) {
  const [, d, cols, rows] = /^(d?)(?:mat(\d)x|[iub]?vec)(\d)$/.exec(type) ?? [], one = type === 'double' || d ? 8 : 4;
  let bytes = one, multiple = one;
  if (structs.has(type)) {
    [bytes, multiple] = [0, 4];
    for (const m of structs.get(type)) { const [b, a] = sizeOf(...m, structs); bytes = up(bytes, a) + b; multiple = Math.max(multiple, a); }
    bytes = up(bytes, multiple);
  } else if (rows) {
    multiple = one * (rows === '2' ? 2 : 4);
    bytes = cols ? +cols * multiple : one * +rows;
  }
  for (const [n] of dims.matchAll(/\d+/g)) bytes = up(bytes, multiple) * +n;
  return [bytes, multiple];
}

/** GLSL of a compute shader with such arrays in shared memory, filled at the start with what they begin with. `left` says which had
 * to stay as they are, and why. */
export function sharedGlsl(text) {
  const size = /^layout\(local_size_x = (\d+), local_size_y = (\d+), local_size_z = (\d+)\) in;$/m.exec(text), left = [];
  if (!size) return { text, left };
  const group = size.slice(1).reduce((n, x) => n * +x, 1), structs = new Map(), lines = text.split('\n'), code = new Set();
  let inside = null, struct = null;
  lines.forEach((l, i) => {
    if (inside) { if (l === '}') inside = null; else code.add(i); return; }
    if (struct) { const m = /^\s+(\w+) \w+((?:\[\d+\])*);$/.exec(l); if (m) struct.push([m[1], m[2]]); else struct = null; return; }
    if (HEAD.test(l)) inside = l;
    const m = /^struct (\w+) \{$/.exec(l);
    if (m) structs.set(m[1], struct = []);
  });
  const add = (n, [bytes, multiple]) => up(up(n, Math.max(multiple, 16)) + bytes, 16);
  let taken = lines.reduce((n, l) => { const m = IN_SHARED.exec(l); return m ? add(n, sizeOf(m[1], m[2], structs)) : n; }, 0), turn = 'own_place';
  while (text.includes(turn)) turn += '_x';
  const start = lines.indexOf('void main() {'), fills = [];
  for (const [at, line] of lines.entries()) {
    const [, word = '', type, name, many, dims, first] = OWN.exec(line) ?? [];
    if (!name || type === 'const' || code.has(at)) continue;
    const use = new RegExp(`(?<![.\\w])${name}\\b`, 'g'), indices = [];
    let whole = false;
    for (const i of code) for (const m of lines[i].matchAll(use)) {
      let open = m.index + name.length, member;
      if (lines[i][open] !== '[') whole = true;
      // The index of the array, and those further in.
      while (lines[i][open] === '[' || (member = /^\.\w+/.exec(lines[i].slice(open)))) {
        const end = member ? open + member[0].length : closes(lines[i], open) + 1;
        if (!member) indices.push(lines[i].slice(open + 1, end - 1));
        [open, member] = [end, null];
      }
    }
    // A driver has no trouble with places that are written down.
    const still = indices.every((x) => /^\d+u?$/.test(x));
    if (still && !(whole && many)) continue;
    const values = divided(first.slice(first.indexOf('(') + 1, -1), ', '), size = many && sizeOf(type, `[${+many * group}]${dims}`, structs);
    const why = !many ? 'lies in a struct' : whole ? 'is used as a whole' : new Set(values).size > 1 ? 'begins with several values' : add(taken, size) > SHARED ? `takes ${size[0]} bytes for a group, and OpenGL promises ${SHARED} of shared memory, of which ${taken} are taken` : null;
    if (why) { left.push(`${many ? name : `the array in ${name}`} stays an array of each invocation's own, which can be slow in OpenGL: it ${why}`); continue; }
    taken = add(taken, size);
    const place = (index) => `${/^\w+$/.test(index) || (index[0] === '(' && closes(index, 0) === index.length - 1) ? index : `(${index})`} * ${group}u + gl_LocalInvocationIndex`;
    const moved = (l) => {
      let out = '', from = 0;
      for (const m of l.matchAll(use)) {
        // One inside the index of another is done with it.
        if (m.index < from) continue;
        const open = m.index + name.length, end = closes(l, open);
        out += `${l.slice(from, open)}[${place(moved(l.slice(open + 1, end)))}]`;
        from = end + 1;
      }
      return out + l.slice(from);
    };
    for (const i of code) lines[i] = moved(lines[i]);
    lines[at] = `${word}shared ${type} ${name}[${+many * group}]${dims};`;
    fills.push(`    for (uint ${turn} = 0u; ${turn} < ${many}u; ${turn}++) ${name}[${place(turn)}] = ${values[0]};`);
  }
  lines.splice(start + 1, 0, ...fills);
  return { text: lines.join('\n'), left };
}
