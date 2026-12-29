// Forbids a driver to make one step, rounded once, of `a * b + c`: "contraction". For HLSL that is a switch of the compilers. For
// SPIR-V and GLSL it has to be said in the code. When one needs it: docs/guide/shaders.md, "Every step rounded".

export class OddStep extends Error {}

const OP = { import: 11, extended: 12, vector: 23, matrix: 24, float: 22, decorate: 71 };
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
    if (op >= 19 && op <= 39) types ||= i;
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
/** Whether something is worked out there, and not only fetched or compared. */
const works = (text) => /\w\(|\]\(|[*/+-]/.test(text);
/** Statements with nothing to round. */
const PLAIN = /^(?:|[{}]|\} else \{|break;|continue;|discard;|return;|default: \{|case -?\d+u?:(?: \{)?|while\(true\) \{|do \{|\} while\(false\);|(?:memoryBarrier\w*|barrier|groupMemoryBarrier)\(\);)$/;
const HEAD = /^(\w+(?:\[\w+\])*) (\w+)\((.*)\) \{$/, PARAMETER = /^((?:inout|out|in) )?(\w+) (\w+)((?:\[\w+\])*)$/, VARIABLE = /^(\w+(?:\[\w+\])*) (\w+)(?:\[\w+\])*$/;

/** Where the bracket closes that opens at `from`. */
function closes(text, from) {
  for (let i = from, deep = 0; i < text.length; i++) if ('([{'.includes(text[i])) deep++; else if (')]}'.includes(text[i]) && --deep === 0) return i;
  throw new OddStep(`a bracket in naga's GLSL doesn't close: ${text}`);
}
/** The parts between which `by` stands outside of all brackets. */
function divided(text, by) {
  const parts = [];
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if ('([{'.includes(text[i])) i = closes(text, i);
    else if (text.startsWith(by, i)) { parts.push(text.slice(from, i)); from = i + by.length; i = from - 1; }
  }
  return [...parts, text.slice(from)];
}

/** The type of `place` in GLSL, such as `list[i].at.xy`, where `types` has that of each name and `parts` those in each struct. */
function typeOf(place, types, parts) {
  let [, name, rest] = /^\(*(\w+)(.*)$/.exec(place) ?? [], type = types.get(name);
  while (type && (rest = rest.replace(/^\)+/, ''))) {
    const [base, dims] = [/^\w+/.exec(type)[0], type.replace(/^\w+/, '')], [, kind, many] = /^([iub]?)(?:vec|mat\dx?)(\d)$/.exec(base) ?? [];
    const one = { i: 'int', u: 'uint', b: 'bool', '': 'float' }[kind];
    if (rest[0] === '[') {
      rest = rest.slice(closes(rest, 0) + 1);
      // The first of several is the outer one.
      type = dims ? base + dims.slice(closes(dims, 0) + 1) : base.startsWith('mat') ? `vec${many}` : one;
    } else {
      const [all, part] = /^\.(\w+)/.exec(rest) ?? [];
      if (!all || dims) return undefined;
      rest = rest.slice(all.length);
      type = parts.has(base) ? parts.get(base).get(part) : one && !base.startsWith('mat') ? (part.length === 1 ? one : `${kind}vec${part.length}`) : undefined;
    }
  }
  return type;
}

/** naga's GLSL in which every step with floats ends in something `precise`. That word holds for what goes into a variable. It isn't
 * sure to reach an index, a condition, a result, or what a function gets, so those go through variables of their own. A line that
 * this doesn't know is refused.
 *
 * Mesa 26 forgets the word at a block's member, so what goes there goes through a variable as well. That isn't asked of a block alone,
 * but of all that is declared outside of functions. */
export function exactGlsl(text) {
  // Two statements can stand in one line.
  const lines = text.split('\n').flatMap((l) => { const pad = /^\s*/.exec(l)[0], parts = /;.*;$/.test(l) && !/\{/.test(l) ? divided(l.trim(), '; ') : []; return parts.length > 1 ? parts.map((x, i) => `${pad}${x}${i < parts.length - 1 ? ';' : ''}`) : [l]; });
  const images = new Map([...text.matchAll(/\b([iu]?)image\w+ (\w+)(?=[;,)])/g)].map(([, kind, name]) => [name, `${kind}vec4`]));
  const functions = new Map(lines.map((l) => HEAD.exec(l)).filter(Boolean).map(([, , name, all]) => [name, divided(all, ', ').map((p) => PARAMETER.exec(p) ?? [])]));
  // Whole numbers come out of floats by a call, and truths by a comparison with a step in it.
  const ends = new Set();
  for (const l of lines.filter((x) => / = .*;$/.test(x))) {
    const [to, ...value] = divided(l.trim(), ' = '), name = VARIABLE.exec(to)?.[2] ?? /^\w+/.exec(to)?.[0];
    if (value.length && works(value.join()) && (/\w\(/.test(value.join()) || /[<>=]/.test(value.join()))) ends.add(name);
  }
  const globals = new Set(), types = new Map(), parts = new Map();
  /** Remembers `float name[3]`, for a struct, or outside of functions. */
  const known = (into, declared) => { const m = /(\w+)((?:\[\w*\])*) (\w+)((?:\[\w*\])*);?$/.exec(declared.trim()); if (m) into.set(m[3], m[1] + m[4] + m[2]); };
  let own = null, result = '', inside = '', block = '', many = 0;
  const odd = (line) => { throw new OddStep(`naga writes something in GLSL that tools/shaders/exact.mjs does not know: ${line.trim()}`); };

  /** `value`, in which all that `precise` wouldn't reach is a variable from `put`. `scalar`: it is one number, as in an index.
   * `top`: what is around all of it is `precise`. */
  function lift(value, put, scalar = false, top = false) {
    let out = '';
    for (let i = 0; i < value.length; i++) {
      if (value[i] !== '(' && value[i] !== '[') { out += value[i]; continue; }
      const end = closes(value, i), inner = value.slice(i + 1, end), all = top && end === value.length - 1;
      if (value[i] === '[') out += `[${lift(inner, put, true)}]`;
      else {
        const name = /(?:\w|\]$)*$/.exec(out)[0], call = name !== '', whole = all && out === name, atomic = /^(?:image)?[aA]tomic/.test(name);
        if (!call) out += `(${lift(inner, put, scalar, all && out === '')})`;
        else {
          const wants = functions.get(name), args = divided(inner, ', ').map((a, n) => {
            const got = lift(a, put, atomic && n > 0), [, how, type, , many_] = wants?.[n] ?? [];
            return type && !/out/.test(how ?? '') && !OTHER.test(type) && works(got) ? put(`${type}${many_}`, got) : got;
          }), text_ = `${name}(${args.join(', ')})`;
          const type = WHOLE.test(name) ? name : /^(?:any|all)$/.test(name) ? 'bool' : /^pack/.test(name) || (scalar && name === 'floatBitsToUint') ? 'uint' : scalar && name === 'floatBitsToInt' ? 'int' : null;
          out = out.slice(0, out.length - name.length) + (type && !whole && works(args.join()) ? put(type, text_) : text_);
        }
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
      if (inside instanceof Map && !line.startsWith('}')) { known(inside, line); return line; }
      if (line.startsWith('}')) { const name = /^\} (\w+)/.exec(line)?.[1]; if (inside === 'buffer') { if (name) { globals.add(name); types.set(name, block); } } inside = ''; return line; }
      if (inside !== 'buffer') return line;
      globals.add(/ (\w+)(?:\[\w*\])*;$/.exec(line)?.[1]);
      known(types, line);
      known(parts.get(block), line);
      return line.replace(/^\s*/, (pad) => `${pad}precise `);
    }
    if ((m = HEAD.exec(line))) {
      [own, result] = [new Set(), m[1]];
      const all = divided(m[3], ', ').map((p) => { const [, how = '', type, name] = PARAMETER.exec(p) ?? (p ? odd(line) : []); if (!type || OTHER.test(type)) return p; own.add(name); return /out/.test(how) ? `precise ${p}` : p; });
      return `${m[1]} ${m[2]}(${all.join(', ')}) {`;
    }
    if ((m = /^struct (\w+) \{$/.exec(line))) { parts.set(m[1], inside = new Map()); return line; }
    if ((m = /^(?:layout\([^)]*\) )?((?:(?:readonly|writeonly|coherent) )*)(buffer|uniform) (\w+) \{(.*)$/.exec(line))) {
      const written = m[2] === 'buffer' && !m[1].includes('readonly');
      parts.set(block = m[3], new Map());
      if (!m[4]) { inside = written ? 'buffer' : 'uniform'; return line; }
      if (!written) return line;
      const name = / (\w+)(?:\[\w*\])*; \}(?: (\w+))?;$/.exec(m[4]) ?? odd(line), held = m[4].slice(0, m[4].lastIndexOf('}'));
      known(types, held);
      known(parts.get(block), held);
      if (name[2]) types.set(name[2], block);
      globals.add(name[2] ?? name[1]);
      return line.replace(' { ', ' { precise ');
    }
    if ((m = /^layout\([^)]*\) (?:(?:smooth|flat|noperspective|centroid|sample) )*out \w+ (\w+);$/.exec(line))) { globals.add(m[1]); known(types, line); return line.replace(/\bout /, 'precise out '); }
    // Directives, constants, and what is only read.
    if (/^(?:|#.*|const .*;|precision .*;|(?:layout\([^)]*\) )?(?:(?:readonly|writeonly|coherent|smooth|flat|noperspective|centroid|sample) )*(?:uniform|in) [^{]*;|layout\([^)]*\) in;|out gl_PerVertex .*|(?:in|out) .*gl_\w+.*;)$/.test(line)) return line;
    if ((m = /^(?:shared )?(\w+) (\w+)(?:\[\w*\])*(?: = .*)?;$/.exec(line))) { globals.add(m[2]); known(types, line.split(' = ')[0]); return `precise ${line}`; }
    return odd(line);
  };
  return lines.map((line, at) => {
    if (own === null) return outside(line);
    if (line === '}') { own = null; return line; }
    const pad = /^\s*/.exec(line)[0], code = line.slice(pad.length), before = [];
    if (PLAIN.test(code)) return line;
    const put = (type, value) => { const name = `bgame_exact_${many++}`; before.push(`${pad}precise ${type} ${name} = ${value};\n`); return name; };
    /** All of it in something `precise`, if anything is worked out in it. */
    const through = (type, value) => { const got = lift(value, put, false, true); return works(got) ? put(type, got) : got; };
    const done = (text_) => `${before.join('')}${pad}${text_}`;
    let m;
    if ((m = /^return (.+);$/.exec(code))) return done(`return ${through(result, m[1])};`);
    if ((m = /^if \((.*)\) \{$/.exec(code))) return done(`if (${through('bool', m[1])}) {`);
    if ((m = /^switch\((.*)\) \{$/.exec(code))) {
      // The cases say whether it is signed.
      const first = lines.slice(at + 1).map((l) => /^\s*case -?\d+(u?):/.exec(l)).find(Boolean);
      return first ? done(`switch(${through(first[1] ? 'uint' : 'int', m[1])}) {`) : line;
    }
    if (!code.endsWith(';')) return odd(line);
    const [to, ...value] = divided(code.slice(0, -1), ' = '), from = value.join(' = ');
    if (!value.length && (m = /^(\w+)\(.*\)$/.exec(to))) {
      if (m[1] !== 'imageStore') return done(`${lift(to, put)};`);
      const args = divided(to.slice(11, -1), ', '), type = images.get(args[0]) ?? odd(line), last = args.pop(), places = args.map((a) => lift(a, put));
      if (places.some((x) => /floatBits/.test(x))) return odd(line);
      return done(`imageStore(${[...places, through(type, last)].join(', ')});`);
    }
    if ((m = /^(gl_\w+)/.exec(to))) return done(`${lift(to, put)} = ${m[1] === 'gl_Position' ? through('vec4', from) : m[1] === 'gl_FragDepth' ? through('float', from) : lift(from, put)};`);
    if (/^const /.test(to)) return line;
    if ((m = VARIABLE.exec(to)) && !OTHER.test(m[1])) { own.add(m[2]); return done(`${WHOLE.test(m[1]) && !ends.has(m[2]) ? '' : 'precise '}${to}${value.length ? ` = ${lift(from, put, false, true)}` : ''};`); }
    // Into something that is `precise` already, though not every compiler minds the word outside of functions.
    if (value.length && (m = /^\(*(\w+)/.exec(to)) && (own.has(m[1]) || globals.has(m[1]))) return done(`${lift(to, put)} = ${own.has(m[1]) ? lift(from, put, false, true) : through(typeOf(to, types, parts) ?? odd(line), from)};`);
    return odd(line);
  }).join('\n');
}
