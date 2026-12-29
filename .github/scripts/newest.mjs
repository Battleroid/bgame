// BLOOD=<path of another version> node .github/scripts/newest.mjs
// Tries this repository with a Blood that isn't the pinned one: check, test, and what Blood Bank does. What fails is tried
// again with the pinned one, so that only the newer Blood gets the blame. It rewrites package.lock on the way, so run it
// in a copy. Ends with 0 when it has an answer, whichever it is; in GitHub Actions the answer goes into the outputs
// `verdict` (pass or fail) and `report`. Ends with 1 when there is none: no network, no time, or a broken master.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (!process.env.BLOOD) throw new Error('BLOOD has to name the compiler to try');
const NETWORK = /could not resolve host|couldn't resolve|connection (reset|refused|timed out|closed)|operation timed out|network is (down|unreachable)|failed to connect|early eof|remote end hung up|unexpected disconnect|RPC failed|SSL_|TLS (connect|handshake)|returned error: (429|5\d\d)|HTTP (429|5\d\d)|rate limit/i;
const STEPS = [
  { name: 'blood pkg update', args: ['pkg', 'update'] },
  { name: 'blood check', args: ['--no-color', 'check'] },
  { name: 'blood test without what needs a card, a screen or speakers', args: ['--no-color', 'test', ...['gpu', 'desktop', 'sound', 'measure'].flatMap((tag) => ['--skip-tag', tag])] },
  { name: 'node tools/bank-check.mjs --newest', script: ['tools/bank-check.mjs', '--newest'] },
];

function noAnswer(why) {
  console.log(`::error::no answer: ${why}`);
  process.exit(1);
}

function once(step, blood) {
  // `local` makes Blood ignore the version that workspace.blood asks for.
  const env = { ...process.env, BLOOD: blood, BLOOD_TOOLCHAIN: 'local', BLOOD_TOOLCHAIN_AUTO: '0' };
  const r = spawnSync(step.script ? process.execPath : blood, step.script ?? step.args, { env, encoding: 'utf8', maxBuffer: 256 << 20, timeout: 480_000, killSignal: 'SIGKILL' });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  console.log(`== ${step.name}: ${r.status}\n${out}\n`);
  if (r.status === null) noAnswer(`${step.name} was stopped, ${r.error?.code ?? r.signal}`);
  // bank-check has its own way to say that it couldn't tell.
  if (step.script && r.status > 1) noAnswer(`${step.name} ended with ${r.status}`);
  return { ...step, ok: r.status === 0, out };
}

async function run(step, blood) {
  for (const wait of [5, 30]) {
    const r = once(step, blood);
    if (r.ok || step.script || !NETWORK.test(r.out)) return r;
    await new Promise((done) => setTimeout(done, wait * 1000));
  }
  const r = once(step, blood);
  if (!r.ok && !step.script && NETWORK.test(r.out)) noAnswer('the network is in the way');
  return r;
}

const failed = [];
for (const step of STEPS) {
  const r = await run(step, process.env.BLOOD);
  if (!r.ok) failed.push(r);
}
if (failed.length) {
  const pinned = readFileSync('tools/blood-version', 'utf8').trim(), folder = mkdtempSync(join(tmpdir(), 'pinned-'));
  console.log(`the same with the pinned Blood ${pinned}`);
  execFileSync(process.execPath, ['.github/actions/blood/install.mjs', pinned, join(folder, 'release'), join(folder, 'blood'), '--pinned'], { stdio: 'inherit', env: { ...process.env, GITHUB_ENV: '' } });
  execFileSync('git', ['checkout', '--', 'package.lock']);
  for (const step of failed) if (!(await run(step, join(folder, 'blood', 'blood'))).ok) noAnswer(`${step.name} fails with the pinned Blood too, so this commit is broken anyway`);
}

const report = failed.map(({ name, out }) => {
  const text = out.length > 12_000 ? `${out.slice(0, 12_000)}\n… and ${out.length - 12_000} more characters in the log` : out;
  // A fence longer than any in the text, so that nothing in it is read as Markdown.
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `### \`${name}\`\n\n${fence}text\n${text}\n${fence}`;
}).join('\n\n');
console.log(failed.length ? `fails: ${failed.map((f) => f.name).join(', ')}` : 'all of it passes');
if (process.env.GITHUB_OUTPUT) {
  const end = randomUUID();
  appendFileSync(process.env.GITHUB_OUTPUT, `verdict=${failed.length ? 'fail' : 'pass'}\nreport<<${end}\n${report}\n${end}\n`);
}
