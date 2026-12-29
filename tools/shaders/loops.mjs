// Loops as compilers and drivers can see through them. naga ends every loop after 2^64 turns with a counter, which is taken out
// here, and in GLSL it writes them with a flag. Both are known exactly as naga 31.0.1 writes them. Everything else is refused. Why: docs/guide/shaders.md, "Loops".

export class OddLoop extends Error {}
const odd = (many, all) => new OddLoop(`naga's counter was found in ${many} of ${all} loops, so this naga writes it in another way. Correct tools/shaders/loops.mjs, or keep the counters with --keep-loop-counters`);

const OP = { constant: 43, composite: 44, function: 54, variable: 59, load: 61, store: 62, extract: 81, construct: 80, sub: 130, all: 155, select: 169, equal: 170, phi: 245, loopMerge: 246, selectionMerge: 247, label: 248, branch: 249, branchIf: 250 };
/** From a loop's header to its body. The test for the end comes first, then the step down of the two halves. */
const SHAPE = [OP.loopMerge, OP.branch, OP.label, OP.load, OP.equal, OP.all, OP.selectionMerge, OP.branchIf, OP.label, OP.extract, OP.equal, OP.select, OP.construct, OP.sub, OP.store, OP.branch, OP.label];

/** SPIR-V without the counters. @param {Buffer} bytes of naga, before any other tool */
export function uncountedSpirv(bytes) {
  const w = new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), code = [];
  for (let i = 5; i < w.length; i += w[i] >>> 16) {
    if (!(w[i] >>> 16)) throw new Error('broken SPIR-V');
    code.push({ op: w[i] & 0xffff, a: w.subarray(i + 1, i + (w[i] >>> 16)), whole: w.subarray(i, i + (w[i] >>> 16)) });
  }
  const numbers = new Map(), pairs = new Map(), counters = new Map(), gone = new Set();
  let loops = 0, inside = false;
  const pair = (id, value) => pairs.get(id)?.length === 2 && pairs.get(id).every((x) => numbers.get(x) === value);
  code.forEach(({ op, a }, at) => {
    if (op === OP.constant) numbers.set(a[1], a[2]);
    else if (op === OP.composite) pairs.set(a[1], [...a.subarray(2)]);
    else if (op === OP.function) inside = true;
    else if (op === OP.variable && inside && a.length === 4 && pair(a[3], 0xffffffff)) counters.set(a[1], at);
    if (op !== OP.loopMerge) return;
    loops++;
    const part = code.slice(at, at + SHAPE.length + 1);
    if (!SHAPE.every((s, i) => part[i]?.op === s) || part[SHAPE.length]?.op === OP.phi) return;
    const [merge, into, first, load, ended, all, choice, leave, second, low, empty, borrow, step, less, store, on, body] = part.map((p) => p.a), counter = load[2];
    const fits = into[0] === first[0] && counters.has(counter) && pair(ended[2], 0) && ended[3] === load[1] && all[2] === ended[1]
      && choice[0] === second[0] && leave[0] === all[1] && leave[1] === merge[0] && leave[2] === second[0]
      && low[2] === load[1] && low[3] === 1 && empty[2] === low[1] && numbers.get(empty[3]) === 0
      && borrow[2] === empty[1] && numbers.get(borrow[3]) === 1 && numbers.get(borrow[4]) === 0 && step[2] === borrow[1] && numbers.get(step[3]) === 1
      && less[2] === load[1] && less[3] === step[1] && store[0] === counter && store[1] === less[1] && on[0] === body[0];
    if (!fits) return;
    // What is left is a block that goes on to the body.
    for (let i = 3; i < 15; i++) gone.add(at + i);
    gone.add(counters.get(counter));
    counters.delete(counter);
  });
  // Twelve instructions of each loop, and its variable.
  if (gone.size !== loops * 13) throw odd(gone.size / 13, loops);
  return Buffer.concat([w.subarray(0, 5), ...code.filter((_, i) => !gone.has(i)).map((c) => c.whole)].map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
}

/** naga's HLSL without the counters. */
export function uncountedHlsl(text) {
  let many = 0;
  const loops = text.match(/^ *while\(true\) \{\r?$/gm)?.length ?? 0;
  const out = text.replace(/^ *uint2 (loop_bound(?:_\d+)?) = uint2\(4294967295u, 4294967295u\);\r?\n((?: *bool loop_init(?:_\d+)? = true;\r?\n)?)( *while\(true\) \{\r?\n) *if \(all\(\1 == uint2\(0u, 0u\)\)\) \{ break; \}\r?\n *\1 -= uint2\(\1\.y == 0u, 1u\);\r?\n/gm, (_, name, first, loop) => { many++; return first + loop; });
  if (many !== loops) throw odd(many, loops);
  return out;
}

const LOOP = /^\s*while\(true\) \{$/, JUMP = /^\s*continue;$/, STOP = /^\s*break;$/;
/** The line on which the block ends that begins on line `from`. */
function blockEnd(lines, from) {
  for (let i = from, deep = 0; i < lines.length; i++) {
    for (const c of lines[i]) if (c === '{') deep++; else if (c === '}' && --deep === 0) return i;
  }
  throw new Error('a block of naga\'s GLSL has no end');
}

/** naga's GLSL has no counters. But what a loop does between two turns stands at its beginning, behind a flag that is only
 * false the first time, and NVIDIA's driver doesn't unroll that. This puts it at the end, and before every `continue`. */
export function plainGlsl(text) {
  if (/ -= uvec2\(/.test(text)) throw new OddLoop('naga writes counters into the loops of GLSL, which naga 31.0.1 does not. Correct tools/shaders/loops.mjs');
  const lines = text.split('\n');
  // From the last to the first, so that what is inside a loop is done before it.
  for (let at = lines.length - 1; at > 0; at--) {
    const flag = LOOP.test(lines[at]) && /^\s*if \(!(loop_init(?:_\d+)?)\) \{$/.exec(lines[at + 1])?.[1];
    if (!flag) continue;
    const end = blockEnd(lines, at), close = blockEnd(lines, at + 1);
    if (lines[at - 1].trim() !== `bool ${flag} = true;` || lines[close + 1].trim() !== `${flag} = false;`) throw new OddLoop('naga writes the end of a turn in GLSL in another way. Correct tools/shaders/loops.mjs');
    const between = lines.slice(at + 2, close), pad = /^\s*/.exec(lines[at + 1])[0], body = [];
    let leaves = false;
    for (let i = close + 2; i < end; i++) {
      if (LOOP.test(lines[i])) { const over = blockEnd(lines, i); body.push(...lines.slice(i, over + 1)); i = over; }
      else if (JUMP.test(lines[i])) { body.push(`${pad}{`, ...between, `${pad}}`, lines[i]); leaves = true; }
      else body.push(lines[i]);
    }
    // There a `break` would only leave the `switch`.
    if (leaves && between.some((l) => STOP.test(l)) && body.some((l) => /^\s*(switch\(|do \{)/.test(l))) continue;
    lines.splice(at - 1, end - at + 1, lines[at], ...body, `${pad}{`, ...between, `${pad}}`);
  }
  return lines.join('\n');
}
