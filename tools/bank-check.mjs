// node tools/bank-check.mjs [--github] [--newest] [PACKAGE ...]
// Does to every library in this repository what Blood Bank (https://bloodbank.console.so) does once a day: makes a new
// project, adds the package, runs `blood check`. "Works" there means that this passes. It follows `indexer/check.mjs` and
// `indexer/rules.mjs` of github.com/consolelabs/bloodbank. The site checks on Linux only, so on Windows this runs in WSL.
//
// It looks at the last commit, never at uncommitted files. `--github` takes that commit from GitHub, as the site does, so
// it has to be pushed. `--newest` uses the Blood that BLOOD names, whatever its version.
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const REPOSITORY = 'Battleroid/bgame';
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const value = (flag) => args.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1);
const only = args.filter((a) => !a.startsWith('--'));

/** The site lists a package without `entry` whose name is made of lower-case words, and in a repository that also holds programs only with a description. */
function libraries(manifests) {
  const all = manifests.map(({ path, text }) => {
    const body = text.replace(/^\s*\/\/.*$/gm, '');
    return { path, name: body.match(/\bname:\s*"([^"]+)"/)?.[1] ?? '', entry: /\bentry:/.test(body), described: /^\/\/\/ ?\S/m.test(text) };
  });
  const programs = all.some((p) => p.entry);
  const libs = all.filter((p) => !p.entry && /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/.test(p.name) && !/(^|\/)(examples?|tests?|fixtures?)(\/|$)/.test(p.path));
  if (programs && libs.length > 12) throw new Error(`The site leaves out repositories with programs and more than 12 libraries; this one has ${libs.length}.`);
  for (const p of libs) if (programs && !p.described) throw new Error(`${p.name} needs a /// description above Package, or the site doesn't list it.`);
  return libs;
}

if (process.platform === 'win32') {
  // Git in WSL can't read a Windows worktree, so it gets a bare copy, and this script beside it.
  const work = await mkdtemp(join(tmpdir(), 'bank-check-'));
  try {
    execFileSync('git', ['clone', '--quiet', '--bare', '--no-local', ROOT, join(work, 'bgame.git')]);
    const sha = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    for (const file of ['bank-check.mjs', 'blood-version']) await writeFile(join(work, file), readFileSync(join(ROOT, 'tools', file)));
    const there = `/mnt/${work[0].toLowerCase()}${work.slice(2).replaceAll('\\', '/')}`;
    const done = spawnSync('wsl', ['--exec', 'node', `${there}/bank-check.mjs`, `--repo=${there}/bgame.git`, `--sha=${sha}`, ...args], { stdio: 'inherit' });
    process.exitCode = done.status ?? 1;
  } finally { await rm(work, { recursive: true, force: true }); }
} else {
  await check();
}

async function check() {
  const repo = value('--repo') ?? ROOT;
  const git = (...a) => execFileSync('git', ['-c', 'safe.directory=*', '-C', repo, ...a], { encoding: 'utf8' });
  const sha = value('--sha') ?? git('rev-parse', 'HEAD').trim();
  const wanted = readFileSync(new URL('./blood-version', import.meta.url), 'utf8').trim();
  const blood = process.env.BLOOD ?? [join(homedir(), `.local/blood-${wanted}/blood`), join(homedir(), `.local/blood-${wanted}/bin/blood`), join(homedir(), '.blood/default/blood')].find(existsSync);
  if (!blood) throw new Error(`Blood ${wanted} is missing. See docs/guide/build-and-test.md.`);
  const version = execFileSync(blood, ['--version'], { encoding: 'utf8' }).split(/\s+/)[1];
  if (version !== wanted && !has('--newest')) throw new Error(`${blood} is ${version}, but tools/blood-version asks for ${wanted}.`);

  const manifests = git('ls-tree', '-r', '--name-only', sha).split('\n').filter((f) => /(^|\/)package\.blood$/.test(f))
    .map((f) => ({ path: f.replace(/\/?package\.blood$/, ''), text: git('show', `${sha}:${f}`) }));
  const libs = libraries(manifests).filter((p) => !only.length || only.includes(p.name));
  if (!libs.length) throw new Error('No library to check.');

  const base = await mkdtemp(join(tmpdir(), 'bank-'));
  try {
    console.log(`${libs.length} libraries at ${sha.slice(0, 7)} on Blood ${version}, ${process.platform} ${process.arch}`);
    const results = await Promise.all(libs.map((p) => attempt(p, { repo, sha, blood, base })));
    for (const r of results) console.log(`${r.ok ? 'Works        ' : r.stage === 'add' ? "Won't install" : 'Fails check  '} ${r.name}  ${r.args.join(' ')}${r.ok ? '' : `\n${r.message}`}`);
    if (results.some((r) => !r.ok)) process.exitCode = 1;
  } finally { await rm(base, { recursive: true, force: true }); }
}

async function attempt(p, { repo, sha, blood, base }) {
  const work = join(base, p.name), project = join(work, 'probe');
  await mkdir(join(work, 'home'), { recursive: true });
  const env = { HOME: join(work, 'home'), PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', BLOOD_TOOLCHAIN: 'local', BLOOD_TOOLCHAIN_AUTO: '0', BLOOD_PKG_CACHE: join(work, 'cache'), GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: '*' };
  const run = (cwd, a, more) => new Promise((done) => execFile(blood, a, { cwd, env: { ...env, ...more }, maxBuffer: 64 << 20, timeout: 300_000 },
    (error, out, err) => done({ ok: !error, out, err, json: parse(out) })));
  const from = has('--github') ? [`github:${REPOSITORY}@${sha}`] : [`file://${repo}`, '--rev', sha];
  const how = [...from, ...(p.path ? ['--path', p.path] : []), ...(p.path || !has('--github') ? ['--name', p.name] : [])];
  const failed = (stage, r, args) => ({ name: p.name, ok: false, stage, args, message: text(r) });

  const made = await run(work, ['new', 'probe']);
  if (!made.ok) return failed('add', made, []);
  let args = ['pkg', 'add', ...how];
  let added = await run(project, ['--json', ...args]);
  if (added.json?.code === 'authority_required') {
    // What the page shows as the install command, and the grants it asks a user to paste.
    const direct = added.json.required.find((r) => r.direct);
    if (direct?.caps?.length) args.push('--caps', direct.caps.join(','));
    if (direct?.allow_ffi) args.push('--allow-ffi');
    for (const c of direct?.allow_callbacks ?? []) args.push('--allow-callback', c);
    const grants = added.json.required.filter((r) => !r.direct).map((r) => r.snippet);
    if (grants.length) {
      const file = join(project, 'package.blood');
      await writeFile(file, (await readFile(file, 'utf8')).replace(/\}\s*$/, () => `    grants: [\n${grants.map((g) => `        ${g}`).join('\n')}\n    ]\n}\n`));
    }
    added = await run(project, ['--json', ...args]);
  }
  if (!added.ok) return failed('add', added, args);
  const checked = await run(project, ['--json', 'check'], { BLOOD_OFFLINE: '1' });
  return checked.ok ? { name: p.name, ok: true, args } : failed('check', checked, args);
}

function parse(text) { try { return JSON.parse(text); } catch { return null; } }
function text({ json, out, err }) {
  const all = json?.diagnostics?.map((d) => (typeof d === 'string' ? d : JSON.stringify(d))) ?? [json?.error ?? (err || out)];
  return [...all.slice(0, 8), ...(all.length > 8 ? [`… and ${all.length - 8} more`] : [])].join('\n').slice(0, 6000);
}
