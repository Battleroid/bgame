// Keeps ONE issue about the newest Blood: opens it when VERDICT is fail, brings it up to date while it stays so, and
// closes it when VERDICT is pass. An issue that somebody else gave the same title is left alone.
const { VERDICT, REPORT, VERSION, PINNED, RUN_URL, GH_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL } = process.env;
if (!['pass', 'fail'].includes(VERDICT)) throw new Error(`VERDICT is '${VERDICT}'`);
const TITLE = 'The newest Blood breaks bgame';

async function api(method, path, body) {
  const answer = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
    method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    headers: { authorization: `Bearer ${GH_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json' },
  });
  if (!answer.ok) throw new Error(`${method} ${path} answered ${answer.status}: ${await answer.text()}`);
  return await answer.json();
}

const mine = [];
for (let page = 1; ; page++) {
  const some = await api('GET', `issues?state=open&per_page=100&page=${page}`);
  mine.push(...some.filter((i) => i.title === TITLE && i.user?.login === 'github-actions[bot]' && !i.pull_request));
  if (some.length < 100) break;
}

if (VERDICT === 'pass') {
  for (const { number } of mine) {
    await api('POST', `issues/${number}/comments`, { body: `Passes with Blood ${VERSION}: ${RUN_URL}` });
    await api('PATCH', `issues/${number}`, { state: 'closed', state_reason: 'completed' });
    console.log(`closed #${number}`);
  }
  if (!mine.length) console.log('nothing to close');
} else {
  const body = `Blood ${VERSION} is out, and bgame, which is pinned to ${PINNED}, doesn't pass with it. Blood Bank always takes the newest, so the "Works" label is lost at its next look, daily at 20:17 UTC, if \`bank-check\` is among these. [The run](${RUN_URL})\n\n${REPORT}\n\nThis issue follows the newest release each day and closes itself when everything passes. Moving the pin is a task of its own: let its commit say \`Fixes\` and this number, since the daily run does nothing while the newest is the pinned one.`;
  if (mine.length) await api('PATCH', `issues/${mine[0].number}`, { body });
  const { number } = mine[0] ?? await api('POST', 'issues', { title: TITLE, body });
  console.log(`${mine.length ? 'updated' : 'opened'} #${number}`);
}
