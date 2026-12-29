// Forbids a driver to make one step, rounded once, of `a * b + c`: "contraction". For HLSL that is a switch of the compilers. For
// SPIR-V and GLSL it has to be said in the code. When one needs it: docs/guide/shaders.md, "Every step rounded".

import { OddStep, TURNS, Types, closes, divided } from './types.mjs';

export { OddStep };

const OP = { import: 11, extended: 12, vector: 23, matrix: 24, float: 22, decorate: 71, rayQuery: 4472, rayScene: 5341 };
/** OpFNegate, OpFAdd, OpFSub, OpFMul, OpFDiv, OpFRem, OpFMod, and the products of vectors and matrices up to OpDot. */
const STEPS = new Set([127, 129, 131, 133, 136, 140, 141, 142, 143, 144, 145, 146, 147, 148]);
const NO_CONTRACTION = 42;

/** SPIR-V in which every step with floats has `NoContraction`, those of GLSL.std.450 as well. What has it already stays as it is. */
export function exactSpirv(bytes) {
  const w = new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), floats = new Set(), has = new Set(), steps = [];
  let types = 0;
  for (let i = 5; i < w.length; i += w[i] >>> 16) {
    const op = w[i] & 0xffff, n = w[i] >>> 16;
    if (!n) throw new Error('broken SPIR-V');
    if (op === OP.decorate && w[i + 2] === NO_CONTRACTION) has.add(w[i + 1]);
    // Types begin where decorations end.
    if ((op >= 19 && op <= 39) || op === OP.rayScene || op === OP.rayQuery) types ||= i;
    if (op === OP.float || ((op === OP.vector || op === OP.matrix) && floats.has(w[i + 2]))) floats.add(w[i + 1]);
    if (STEPS.has(op) || (op === OP.extended && floats.has(w[i + 1]))) steps.push(w[i + 2]);
  }
  const more = steps.filter((id) => !has.has(id)).flatMap((id) => [3 << 16 | OP.decorate, id, NO_CONTRACTION]);
  return Buffer.from(Uint32Array.from([...w.subarray(0, types), ...more, ...w.subarray(types)]).buffer);
}

/** What is no number, or can't be `precise`. */
const OTHER = /^(?:void|[iu]?sampler\w+|[iu]?image\w+|const)$/;
/** Types without a fraction. Such a variable takes part only where steps with floats end in it: a turn's counter that is `precise` costs time. */
const WHOLE = /^(?:int|uint|bool|[iub]vec[234])$/;
/** Whether something is worked out there, and not only fetched, compared or written down. */
const works = (text) => /\w\(|\]\(|[*/+-]/.test(text) && text.replace(/\b(?:float|u?int|bool|double|[iubd]?vec\d|d?mat\dx\d)\b(?=\()|\b\d[\w.]*/g, '').search(/[a-z_]/i) >= 0;
/** Statements with nothing to round. */
const PLAIN = /^(?:|[{}]|\} else \{|break;|continue;|discard;|return;|default: \{|case -?\d+u?:(?: \{)?|while\(true\) \{|do \{|\} while\(false\);|(?:memoryBarrier\w*|barrier|groupMemoryBarrier)\(\);)$/;
const HEAD = /^(\w+(?:\[\w+\])*) (\w+)\((.*)\) \{$/, PARAMETER = /^((?:inout|out|in) )?(\w+) (\w+)((?:\[\w+\])*)$/, VARIABLE = /^(\w+(?:\[\w+\])*) (\w+)(?:\[\w+\])*$/;

/** naga's GLSL in which every step with floats ends in something `precise`. That word holds for what goes into a variable. It isn't
 * sure to reach an index, a condition, a result, what a function gets, or `(a * b).x`, so those go through variables of their own. A line that
 * this doesn't know is refused.
 *
 * Mesa 26 forgets the word at a block's member, so what goes there goes through a variable as well. That isn't asked of a block alone,
 * but of all that is declared outside of functions. */
export function exactGlsl(text) {
  // Two statements can stand in one line.
  const lines = text.split('\n').flatMap((l) => { const pad = /^\s*/.exec(l)[0], parts = /;.*;$/.test(l) && !/\{/.test(l) ? divided(l.trim(), '; ') : []; return parts.length > 1 ? parts.map((x, i) => `${pad}${x}${i < parts.length - 1 ? ';' : ''}`) : [l]; });
  const images = new Map([...text.matchAll(/\b([iu]?)image\w+ (\w+)(?=[;,)])/g)].map(([, kind, name]) => [name, `${kind}vec4`]));
  const types = new Types();
  for (const [, result, name, all] of lines.map((l) => HEAD.exec(l)).filter(Boolean)) {
    const wants = divided(all, ', ').filter(Boolean).map((p) => { const [, how = '', type, , many] = PARAMETER.exec(p) ?? []; return { how, type: type && type + many }; });
    types.calls.set(name, [...types.calls.get(name) ?? [], { result, wants }]);
  }
  let prefix = 'bgame_exact';
  while (text.includes(prefix)) prefix += '_x';
  // Whole numbers come out of floats by a call, and truths by a comparison with a step in it.
  const ends = new Set();
  for (const l of lines.filter((x) => / = .*;$/.test(x))) {
    const [to, ...value] = divided(l.trim(), ' = '), name = VARIABLE.exec(to)?.[2] ?? /^\w+/.exec(to)?.[0];
    if (value.length && works(value.join()) && (/\w\(/.test(value.join()) || /[<>=]/.test(value.join()))) ends.add(name);
  }
  const globals = new Set();
  let own = null, result = '', inside = '', block = '', many = 0;
  const odd = (line) => { throw new OddStep(`naga writes something in GLSL that tools/shaders/exact.mjs does not know: ${line.trim()}`); };

  /** `value`, in which all that `precise` wouldn't reach is a variable from `put`. `top`: what is around all of it is `precise`. */
  function lift(value, put, top = false) {
    let out = '';
    for (let i = 0; i < value.length; i++) {
      if (value[i] !== '(' && value[i] !== '[') { out += value[i]; continue; }
      const end = closes(value, i), inner = value.slice(i + 1, end), all = top && end === value.length - 1;
      if (value[i] === '[') out += `[${lift(inner, put)}]`;
      else {
        const name = /(?:\w+(?:\[\w*\])*)?$/.exec(out)[0], alone = out === name, args = divided(inner, ', '), wants = types.version(name, args)?.wants;
        if ((name && !types.knows(name)) || (types.calls.has(name) && !wants)) return odd(value);
        let got = name ? `${name}(${args.map((a, n) => {
          const arg = lift(a, put), { how, type } = wants?.[n] ?? {};
          return type && !/out/.test(how) && !OTHER.test(type) && works(arg) ? put(type, arg) : arg;
        }).join(', ')})` : `(${lift(inner, put, all && alone)})`;
        // A part taken straight from what is worked out loses the word, too.
        const taken = /[.[]/.test(value[end + 1] ?? '') && / [*/+-] /.test(got);
        if (taken || (name && !(all && alone) && (WHOLE.test(name) || TURNS.has(name)) && works(got))) got = put(types.of(got) ?? odd(value), got);
        out = out.slice(0, out.length - name.length) + got;
      }
      i = end;
    }
    // What chooses between two is no part of what comes out.
    const [choice, ...rest] = divided(out, ' ? ');
    return rest.length && works(choice) ? [put('bool', choice), ...rest].join(' ? ') : out;
  }

  const outside = (line) => {
    let m;
    if (inside) {
      if (inside instanceof Map && !line.startsWith('}')) { types.know(line, inside); return line; }
      if (line.startsWith('}')) { const name = /^\} (\w+)/.exec(line)?.[1]; if (name) types.names.set(name, block); else if (!(inside instanceof Map)) for (const [n, type] of types.parts.get(block)) types.names.set(n, type); if (inside === 'buffer' && name) globals.add(name); inside = ''; return line; }
      // Such a name is one of the whole shader only if the block has none itself, which its last line says.
      const name = types.know(line, types.parts.get(block));
      if (inside !== 'buffer') return line;
      globals.add(name);
      return line.replace(/^\s*/, (pad) => `${pad}precise `);
    }
    if ((m = HEAD.exec(line))) {
      [own, result] = [new Set(), m[1]];
      const all = divided(m[3], ', ').map((p) => { const [, how = '', type, name] = PARAMETER.exec(p) ?? (p ? odd(line) : []); if (type) types.know(p); if (!type || OTHER.test(type)) return p; own.add(name); return /out/.test(how) ? `precise ${p}` : p; });
      return `${m[1]} ${m[2]}(${all.join(', ')}) {`;
    }
    if ((m = /^struct (\w+) \{$/.exec(line))) { types.parts.set(m[1], inside = new Map()); return line; }
    if ((m = /^(?:layout\([^)]*\) )?((?:(?:readonly|writeonly|coherent) )*)(buffer|uniform) (\w+) \{(.*)$/.exec(line))) {
      const written = m[2] === 'buffer' && !m[1].includes('readonly');
      types.parts.set(block = m[3], new Map());
      if (!m[4]) { inside = written ? 'buffer' : 'uniform'; return line; }
      const name = / (\w+)(?:\[\w*\])*; \}(?: (\w+))?;$/.exec(m[4]) ?? odd(line), held = m[4].slice(0, m[4].lastIndexOf('}'));
      types.know(held, types.parts.get(block));
      if (name[2]) types.names.set(name[2], block); else types.know(held);
      if (!written) return line;
      globals.add(name[2] ?? name[1]);
      return line.replace(' { ', ' { precise ');
    }
    if ((m = /^layout\([^)]*\) (?:(?:smooth|flat|noperspective|centroid|sample) )*out \w+ (\w+);$/.exec(line))) { globals.add(m[1]); types.know(line); return line.replace(/\bout /, 'precise out '); }
    // Directives, constants, and what is only read.
    if (/^(?:|#.*|const .*;|precision .*;|(?:layout\([^)]*\) )?(?:(?:readonly|writeonly|coherent|smooth|flat|noperspective|centroid|sample) )*(?:uniform|in) [^{]*;|layout\([^)]*\) in;|invariant gl_Position;|layout \(depth_\w+\) out float gl_FragDepth;|out gl_PerVertex .*|(?:in|out) .*gl_\w+.*;)$/.test(line)) { types.know(/^const /.test(line) ? line.split(' = ')[0] : line); return line; }
    if ((m = /^(?:shared )?(\w+) (\w+)(?:\[\w*\])*(?: = .*)?;$/.exec(line))) { globals.add(m[2]); types.know(line.split(' = ')[0]); return `precise ${line}`; }
    return odd(line);
  };
  return lines.map((line) => {
    if (own === null) return outside(line);
    if (line === '}') { own = null; return line; }
    const pad = /^\s*/.exec(line)[0], code = line.slice(pad.length), before = [];
    if (PLAIN.test(code)) return line;
    const put = (type, value) => { const name = `${prefix}_${many++}`; types.names.set(name, type); before.push(`${pad}precise ${type} ${name} = ${value};\n`); return name; };
    /** All of it in something `precise`, if anything is worked out in it. */
    const through = (type, value) => { const got = lift(value, put, true); return works(got) ? put(type, got) : got; };
    const done = (text_) => `${before.join('')}${pad}${text_}`;
    let m;
    if ((m = /^return (.+);$/.exec(code))) return done(`return ${through(result, m[1])};`);
    if ((m = /^if \((.*)\) \{$/.exec(code))) return done(`if (${through('bool', m[1])}) {`);
    if ((m = /^switch\((.*)\) \{$/.exec(code))) {
      const type = types.of(m[1]) ?? odd(line);
      return done(`switch(${through(type, m[1])}) {`);
    }
    if (!code.endsWith(';')) return odd(line);
    const [to, ...value] = divided(code.slice(0, -1), ' = '), from = value.join(' = ');
    if (!value.length && (m = /^(\w+)\(.*\)$/.exec(to))) {
      if (m[1] !== 'imageStore') return done(`${lift(to, put)};`);
      const args = divided(to.slice(11, -1), ', '), type = images.get(args[0]) ?? odd(line), last = args.pop(), places = args.map((a) => lift(a, put));
      return done(`imageStore(${[...places, through(type, last)].join(', ')});`);
    }
    if ((m = /^(gl_\w+)/.exec(to))) return done(`${lift(to, put)} = ${m[1] === 'gl_Position' ? through('vec4', from) : /^gl_(?:FragDepth|ClipDistance|CullDistance)$/.test(m[1]) ? through('float', from) : lift(from, put)};`);
    if (/^const /.test(to)) { types.know(to); return line; }
    if ((m = VARIABLE.exec(to)) && !OTHER.test(m[1])) { own.add(m[2]); types.know(to); return done(`${WHOLE.test(m[1]) && !ends.has(m[2]) ? '' : 'precise '}${to}${value.length ? ` = ${lift(from, put, true)}` : ''};`); }
    // Into something that is `precise` already, though not every compiler minds the word outside of functions.
    if (value.length && (m = /^\(*(\w+)/.exec(to)) && (own.has(m[1]) || globals.has(m[1]))) return done(`${lift(to, put)} = ${own.has(m[1]) ? lift(from, put, true) : through(types.of(to) ?? odd(line), from)};`);
    return odd(line);
  }).join('\n');
}
