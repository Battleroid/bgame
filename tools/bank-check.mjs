// node tools/bank-check.mjs [--github] [--newest] [PACKAGE ...]
// Does to every library in this repository what Blood Bank (https://bloodbank.console.so) does once a day: makes a new
// project, adds the package, runs `blood check`. "Works" there means that this passes. The site checks on Linux only, so
// on Windows this runs in WSL.
//
// It looks at the last commit, never at uncommitted files. `--github` takes that commit from GitHub, as the site does, so
// it has to be pushed; the newest version tag comes first there. `--newest` uses the Blood that BLOOD names, whatever its
// version. Ends with 0 if every library works, 1 if one doesn't, 2 if the network or a time limit left it open,
// 3 if the script itself failed.
//
// It follows `indexer/` of github.com/consolelabs/bloodbank (MIT, Copyright (c) 2026 Console Labs) as of 3fd91c8: which
// packages are listed is `listed` in rules.mjs and manifest.mjs, how one is checked is `attempt` in check.mjs. The
// patterns that decide are copied from there word for word. What differs on purpose is in docs/guide/bank.md.
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const REPOSITORY = 'Battleroid/bgame';
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const value = (flag) => args.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1);
const only = args.filter((a) => !a.startsWith('--'));
const WORD = { works: 'Works', uninstallable: "Won't install", broken: 'Fails check', open: 'No answer' };

if (process.platform === 'win32') {
  // Git in WSL can't read a Windows worktree, so it gets a bare copy, and this script beside it.
  const work = await mkdtemp(join(tmpdir(), 'bank-check-'));
  try {
    execFileSync('git', ['clone', '--quiet', '--bare', '--no-local', ROOT, join(work, 'bgame.git')]);
    const sha = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    for (const file of ['bank-check.mjs', 'blood-version']) await writeFile(join(work, file), readFileSync(join(ROOT, 'tools', file)));
    const there = `/mnt/${work[0].toLowerCase()}${work.slice(2).replaceAll('\\', '/')}`;
    // BLOOD may name the compiler for Windows, so only a path in WSL goes along.
    const env = process.env.BLOOD?.startsWith('/') ? { ...process.env, WSLENV: 'BLOOD' } : process.env;
    const done = spawnSync('wsl', ['--exec', 'node', `${there}/bank-check.mjs`, `--repo=${there}/bgame.git`, `--sha=${sha}`, ...args], { stdio: 'inherit', env });
    process.exitCode = done.status ?? 3;
  } finally { await rm(work, { recursive: true, force: true }); }
} else {
  await check().catch((e) => { console.error(e); process.exitCode = 3; });
}

async function check() {
  const repo = value('--repo') ?? ROOT;
  const git = (...a) => execFileSync('git', ['-c', 'safe.directory=*', '-C', repo, ...a], { encoding: 'utf8', maxBuffer: 64 << 20 });
  const sha = value('--sha') ?? git('rev-parse', 'HEAD').trim();
  const wanted = readFileSync(new URL('./blood-version', import.meta.url), 'utf8').trim();
  const blood = process.env.BLOOD ?? [join(homedir(), `.local/blood-${wanted}/blood`), join(homedir(), `.local/blood-${wanted}/bin/blood`), join(homedir(), '.blood/default/blood')].find(existsSync);
  if (!blood) throw new Error(`Blood ${wanted} is missing. See docs/guide/build-and-test.md.`);
  const version = execFileSync(blood, ['--version'], { encoding: 'utf8' }).split(/\s+/)[1];
  if (version !== wanted && !has('--newest')) throw new Error(`${blood} is ${version}, but tools/blood-version asks for ${wanted}.`);

  const paths = git('ls-tree', '-r', '-z', '--name-only', sha).split('\0').filter((f) => /(^|\/)package\.blood$/.test(f));
  const { libs, unlisted } = listed(paths.map((f) => ({ path: f.replace(/\/?package\.blood$/, ''), text: git('show', `${sha}:${f}`) })), officialNames(blood));
  for (const u of unlisted) console.log(`Not listed     ${u.name}  ${u.why}`);
  const missing = only.filter((name) => !libs.some((p) => p.name === name));
  if (missing.length) throw new Error(`No library called ${missing.join(', ')} that the site would list.`);
  const todo = libs.filter((p) => !only.length || only.includes(p.name));
  if (!todo.length) throw new Error('No library to check.');
  const tag = has('--github') ? newestTag(execFileSync('git', ['ls-remote', '--tags', '--refs', `https://github.com/${REPOSITORY}`], { cwd: tmpdir(), encoding: 'utf8' })) : null;

  const base = await realpath(await mkdtemp(join(tmpdir(), 'bank-')));
  try {
    console.log(`${todo.length} libraries at ${sha.slice(0, 7)} on Blood ${version}, ${process.platform} ${process.arch}`);
    const results = await Promise.all(todo.map(async (p) => {
      const at = (ref) => patiently(() => attempt(p, ref, { repo, blood, base }));
      // The site shows the newest version tag if that works, and only otherwise the newest commit.
      const first = tag ? await at(tag) : null;
      // It doesn't go on to the commit either when it got no answer about the tag, unless time ran out.
      if (first?.is === 'works' || (first?.is === 'open' && !first.late)) return first;
      const latest = await at(sha);
      if (first) latest.notes.push(`tag ${tag}: ${WORD[first.is]}: ${first.message.split('\n')[0]}`);
      return latest;
    }));
    for (const r of results) {
      console.log(`${WORD[r.is].padEnd(14)} ${r.name}  ${r.args.join(' ')}`);
      for (const note of r.notes) console.log(`               ${note}`);
      if (r.message) console.log(r.message);
    }
    process.exitCode = unlisted.length || results.some((r) => r.is === 'uninstallable' || r.is === 'broken') ? 1 : results.some((r) => r.is === 'open') ? 2 : 0;
  } finally { await rm(base, { recursive: true, force: true }); }
}

/** Which libraries the site lists, and which it would silently leave out. Folders it never looks at are for programs. */
function listed(manifests, official) {
  const SKIP = /(^|\/)(tests?|fixtures?[^/]*|conformance|smoke|probes?|examples?|samples?|vendor|vendored|third_party|node_modules|bench(es|marks?)?|prototypes?|experiments?|spikes?|lab|\.blood|upstream|compare|acceptance|demos?|e2e)(\/|$)/i;
  const NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/, ORDINARY = /^[\w@+., /-]*$/;
  const seen = manifests.filter((m) => !SKIP.test(m.path)).map((m) => ({ path: m.path, ...manifest(m.text) }));
  // Neither a folder nor a name that the site can't read counts for the others.
  const plain = seen.filter((p) => ORDINARY.test(p.path)), programs = plain.some((p) => p.entry && NAME.test(p.name));
  const libs = [], unlisted = [];
  for (const p of seen) {
    if (p.entry) continue;
    const why = !NAME.test(p.name) ? 'no Package with a name that can be read'
      : !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/.test(p.name) ? 'the name has to be lower-case words'
      : !ORDINARY.test(p.path) ? 'the folder has unusual characters'
      : official.has(p.name) ? 'Blood has a package of that name'
      : plain.length > 40 ? 'more than 40 packages in the repository'
      : programs && plain.length > 12 ? 'more than 12 packages, in a repository with a program outside examples/'
      : programs && !p.described ? 'no /// description above Package, in a repository with a program outside examples/'
      : null;
    if (why) unlisted.push({ name: p.name || p.path, why }); else libs.push(p);
  }
  return { libs, unlisted };
}

/** Name, entry and description of a manifest. Only fields of the Package itself count, not those of a Dep in it. */
function manifest(text) {
  const start = text.search(/^\s*Package\s*\{/m);
  const top = {};
  let depth = 0, key = null;
  for (const [token, field] of text.slice(start < 0 ? text.length : start).matchAll(/\/\/[^\n]*|"(?:[^"\\]|\\.)*"|[[{(]|[\]})]|\b([a-z_]+)\s*:/g)) {
    if (token.startsWith('//')) continue;
    if ('[{('.includes(token)) depth++;
    else if (']})'.includes(token)) { if (--depth === 0) break; }
    else if (depth === 1 && field) key = field;
    else if (depth === 1 && key) { top[key] ??= token.slice(1, -1); key = null; }
  }
  return { name: top.name ?? '', entry: top.entry, described: /^\/\/\/ ?.*\S/m.test(text.slice(0, Math.max(start, 0))) };
}

/** Blood's own packages, which the site lists itself, so that a package of the same name counts as a copy. */
function officialNames(blood) {
  const guide = execFileSync(blood, ['guide', 'packages'], { encoding: 'utf8' });
  const names = [...guide.matchAll(/^- ((?:`[a-z0-9_.]+`(?:, )?)+)(?: \(early\))?: /gm)].flatMap((m) => [...m[1].matchAll(/`([^`]+)`/g)].map((n) => n[1]));
  if (names.length < 50) throw new Error(`\`blood guide packages\` lists only ${names.length} packages of Blood. Has it changed shape?`);
  return new Set(names);
}

/** The highest v1.2.3 or 1.2.3 in the output of `git ls-remote`, or null. */
function newestTag(refs) {
  const tags = [...refs.matchAll(/refs\/tags\/(v?(\d+)\.(\d+)\.(\d+))$/gm)];
  return tags.sort((a, b) => b[2] - a[2] || b[3] - a[3] || b[4] - a[4])[0]?.[1] ?? null;
}

/** Tries again when the network got in the way, which says nothing about the package. */
async function patiently(once) {
  for (const wait of [5_000, 20_000]) {
    const r = await once();
    if (!r.hiccup) return r;
    console.log(`${r.name}: the network got in the way, trying again in ${wait / 1000} s`);
    await new Promise((done) => setTimeout(done, wait));
  }
  return await once();
}

async function attempt(p, ref, at, extra = { caps: [], grants: {} }, round = 0) {
  const work = await mkdtemp(join(at.base, `${p.name}-`)), project = join(work, 'probe');
  for (const d of ['home', 'tmp']) await mkdir(join(work, d));
  const env = { HOME: join(work, 'home'), TMPDIR: join(work, 'tmp'), PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8', BLOOD_TOOLCHAIN: 'local', BLOOD_TOOLCHAIN_AUTO: '0', ...(has('--github') ? {} : { BLOOD_PKG_ALLOW_LOCAL: '1' }), BLOOD_PKG_CACHE: join(work, 'cache'), GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: '*' };
  const run = (cwd, a, seconds, more) => new Promise((done) => execFile(at.blood, a, { cwd, env: { ...env, ...more }, maxBuffer: 64 << 20, timeout: seconds * 1000, killSignal: 'SIGKILL' },
    (error, out, err) => done({ ok: !error, late: !!error?.killed, out, err, json: parse(out) })));
  let args = [];
  const result = (is, r, more) => ({ name: p.name, is, args, notes: extra.caps.length ? [`only with .${extra.caps.join(', .')}, which its manifest doesn't declare, so \`blood pkg add\` can't ask for it`] : [], message: r ? text(r) : '', ...more });

  const made = await run(work, ['new', 'probe'], 60);
  if (!made.ok) return result('open', made);

  const github = has('--github');
  const how = [...(github ? [`github:${REPOSITORY}@${ref}`] : [`file://${at.repo}`, '--rev', ref]), ...(p.path ? ['--path', p.path] : []),
    ...(p.path || !github || REPOSITORY.split('/')[1] !== p.name ? ['--name', p.name] : [])];
  const add = async (need) => {
    args = ['pkg', 'add', ...how, ...(need.caps.length ? ['--caps', need.caps.join(',')] : []), ...(need.ffi ? ['--allow-ffi'] : []), ...need.callbacks.flatMap((c) => ['--allow-callback', c])];
    if (need.grants.length) await putGrants(project, need.grants);
    return await run(project, ['--json', ...args], 300);
  };
  let added = await add({ caps: extra.caps, ffi: false, callbacks: [], grants: mergeGrants([], extra.grants) });
  if (added.json?.code === 'authority_required') {
    // What the page shows as the install command, and the grants it asks a user to paste.
    const direct = added.json.required.find((r) => r.direct);
    added = await add({ caps: [...new Set([...(direct?.caps ?? []), ...extra.caps])], ffi: !!direct?.allow_ffi, callbacks: direct?.allow_callbacks ?? [],
      grants: mergeGrants(added.json.required.filter((r) => !r.direct).map((r) => r.snippet), extra.grants) });
  }
  if (!added.ok) {
    const hiccup = isHiccup(text(added) + added.err);
    return result(hiccup || added.late ? 'open' : 'uninstallable', added, { hiccup, late: added.late });
  }

  const checked = await run(project, ['--json', 'check'], 240, { BLOOD_OFFLINE: '1' });
  if (checked.ok) return result('works');
  if (checked.late) return result('open', { err: '`blood check` took longer than 240 s' }, { late: true });
  const diagnostics = (checked.json?.diagnostics ?? []).map((d) => (typeof d === 'string' ? d : JSON.stringify(d)));
  // Access that a package uses but doesn't declare only shows here. The site grants it and starts over, up to four times.
  const next = structuredClone(extra);
  const names = [...(await readFile(join(project, 'package.lock'), 'utf8')).matchAll(/^\s*name: "([^"]+)"/gm)].map((m) => m[1]);
  for (const d of diagnostics) {
    const [, symbol, cap] = d.match(/`([\w.]+)` needs `[^`]+` \(`\.\w+`\), which its external package was not granted: add `\.(\w+)`/) ?? [];
    if (!cap) continue;
    next.caps = [...new Set([...next.caps, cap])];
    const owner = names.filter((n) => symbol.startsWith(`${n}.`)).sort((a, b) => b.length - a.length)[0];
    if (!owner || owner === p.name) continue;
    const why = await run(project, ['--json', 'pkg', 'why', owner], 60, { BLOOD_OFFLINE: '1' });
    for (const chain of why.json?.chains ?? []) {
      // Every package on the way down has to be allowed to pass the access on.
      for (let k = 3; k <= chain.nodes.length; k++) {
        const via = JSON.stringify(chain.nodes.slice(1, k));
        next.grants[via] = [...new Set([...(next.grants[via] ?? []), cap])].sort();
      }
    }
  }
  if (round < 4 && JSON.stringify(next) !== JSON.stringify(extra)) return await attempt(p, ref, at, next, round + 1);
  // No downloaded package may use the timer of benchmarks. The site doesn't count that against it.
  if (diagnostics.length && diagnostics.every((d) => /^\[access\] rejected service_wiring: `std\.perf\.Bencher\.\w+` uses the machine itself/.test(d))) {
    const r = result('works');
    r.notes.push('its benchmarks only run in this workspace');
    return r;
  }
  const r = result('broken', checked);
  if (diagnostics.some((d) => d.includes('only a program root grants it') && d.includes(`(${p.name}.main) at `))) r.notes.push('because of its `main` the site takes it for a program and lists it no more: move that to examples/');
  return r;
}

/** Writes `grants` into the project's manifest, in place of any there. */
async function putGrants(project, grants) {
  const file = join(project, 'package.blood');
  const text = (await readFile(file, 'utf8')).replace(/\n {4}grants: \[[\s\S]*?\n {4}\]/, '');
  await writeFile(file, text.replace(/\}\s*$/, () => `    grants: [\n${grants.map((g) => `        ${g}`).join('\n')}\n    ]\n}\n`));
}

/** Adds `extra`, capabilities by the JSON of their `via`, to the Grant lines that Blood suggested. */
function mergeGrants(snippets, extra) {
  const left = { ...extra };
  const dotted = (caps) => `caps: [${caps.map((c) => `.${c}`).join(', ')}]`;
  const merged = snippets.map((s) => {
    const via = s.match(/via:\s*(\[[^\]]*\])/)?.[1], key = via && JSON.stringify(JSON.parse(via));
    if (!key || !left[key]) return s;
    const had = s.match(/caps:\s*\[([^\]]*)\]/);
    const caps = dotted([...new Set([...[...(had?.[1] ?? '').matchAll(/\.(\w+)/g)].map((m) => m[1]), ...left[key]])].sort());
    delete left[key];
    return had ? s.replace(had[0], caps) : s.replace(via, () => `${via}, ${caps}`);
  });
  return [...merged, ...Object.entries(left).map(([via, caps]) => `Grant { via: [${JSON.parse(via).map((v) => `"${v}"`).join(', ')}], ${dotted(caps)} }`)];
}

function isHiccup(message) {
  return /could not resolve host|couldn't resolve|connection (reset|refused|timed out|closed)|operation timed out|network is (down|unreachable)|failed to connect|early eof|remote end hung up|unexpected disconnect|RPC failed|SSL_|TLS (connect|handshake)|returned error: (429|5\d\d)|HTTP (429|5\d\d)|rate limit/i.test(message);
}

function parse(text) { try { return JSON.parse(text); } catch { return null; } }
function text({ json, out, err }) {
  const all = json?.diagnostics?.map((d) => (typeof d === 'string' ? d : JSON.stringify(d))) ?? [json?.error ?? (err || out || 'no output')];
  return [...all.slice(0, 8), ...(all.length > 8 ? [`… and ${all.length - 8} more`] : [])].join('\n').slice(0, 6000);
}
