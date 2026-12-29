// node install.mjs VERSION DOWNLOADS FOLDER [--pinned]
// Unpacks a release of github.com/anomalyco/blood into FOLDER, after comparing it with the release's SHA256SUMS.txt.
// With --pinned the hash also has to be the one in pinned-sha256.txt beside this script, so that a release changed later,
// together with its sums, isn't taken. Archive and sums stay in DOWNLOADS for the next run. In GitHub Actions it sets BLOOD for the steps that follow.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [version, downloads, folder, pinned] = process.argv.slice(2);
const asset = { 'linux x64': `blood-${version}-linux-x86_64.tar.gz`, 'win32 x64': `blood-${version}-windows-x86_64.zip` }[`${process.platform} ${process.arch}`];
if (!folder || !asset) throw new Error('usage: node install.mjs VERSION DOWNLOADS FOLDER, on Linux or Windows x86-64');
const archive = join(downloads, asset), sums = join(downloads, 'SHA256SUMS.txt');

/** The hash that a file in the form of `sha256sum` gives for the archive. */
function hashIn(file) {
  const all = readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.match(/^([0-9a-f]{64}) [ *](.+)$/)).filter((m) => m?.[2] === asset);
  return all.length === 1 ? all[0][1] : null;
}
const known = pinned === '--pinned' ? hashIn(new URL('./pinned-sha256.txt', import.meta.url)) : null;
if (pinned === '--pinned' && !known) throw new Error(`pinned-sha256.txt has no line for ${asset}. Copy it from the release's SHA256SUMS.txt.`);

/** Whether both files are there and agree. */
function sound() {
  if (!existsSync(archive) || !existsSync(sums)) return false;
  const hash = createHash('sha256').update(readFileSync(archive)).digest('hex');
  return hash === hashIn(sums) && (!known || hash === known);
}

async function download(name, to) {
  const url = `https://github.com/anomalyco/blood/releases/download/v${version}/${name}`;
  for (let tries = 1; ; tries++) {
    try {
      const answer = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (answer.status === 404) tries = 4; // it isn't there, and won't be in ten seconds
      if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
      writeFileSync(`${to}.part`, Buffer.from(await answer.arrayBuffer()));
      return renameSync(`${to}.part`, to);
    } catch (e) {
      if (tries === 4) throw e;
      console.log(`${e.message}, trying again`);
      await new Promise((done) => setTimeout(done, tries * 5_000));
    }
  }
}

if (sound()) console.log(`${asset} was here already`);
else {
  mkdirSync(downloads, { recursive: true });
  await download('SHA256SUMS.txt', sums);
  await download(asset, archive);
  if (!sound()) {
    rmSync(downloads, { recursive: true });
    throw new Error(`${asset} isn't what ${known ? 'pinned-sha256.txt and ' : ''}the release's SHA256SUMS.txt say`);
  }
}
mkdirSync(folder, { recursive: true });
// Windows has its own tar, which reads zip. The one of Git doesn't.
execFileSync(process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar', ['-xf', resolve(archive), '-C', resolve(folder)]);
const exe = process.platform === 'win32' ? 'blood.exe' : 'blood';
const blood = ['', 'bin'].flatMap((d) => [join(folder, d, exe), join(folder, asset.replace(/\.(zip|tar\.gz)$/, ''), d, exe)]).map((p) => resolve(p)).find(existsSync);
if (!blood) throw new Error(`no ${exe} in ${asset}`);
const says = execFileSync(blood, ['--version'], { encoding: 'utf8' }).trim();
if (says.split(/\s+/)[1] !== version) throw new Error(`${asset} holds "${says}"`);
console.log(`${says}\n${blood}`);
if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `BLOOD=${blood}\n`);
