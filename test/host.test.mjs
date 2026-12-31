import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { zstdCompressSync } from 'node:zlib';

const pluginUrl = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.js')).href;
const plugin = await import(pluginUrl);

function makeCtx() {
  const routes = new Map();
  let timers = [];
  const ctx = {
    webServer: {
      register(route) { routes.set(route.path, route); return () => { routes.delete(route.path); }; },
    },
    effect(fn, label) {
      const dispose = fn();
      if (typeof dispose === 'function') timers.push(dispose);
      return dispose;
    },
  };
  return { ctx, routes, clear: () => timers.forEach((d) => d()) };
}

async function withServer(routes, peerFactory, run) {
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const route = routes.get(pathname);
    if (!route) { res.statusCode = 404; res.end(); return; }
    await route.handler(req, res, peerFactory());
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try { await run(`http://127.0.0.1:${port}`); } finally { await new Promise((r) => server.close(r)); }
}

let failures = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { console.log('ok  ', name); }
  else { failures++; console.log('FAIL', name, 'actual=', a, 'expected=', e); }
}

// ---------- Run 1: phrase CRUD & wire validation ----------
{
  const home = mkdtempSync(path.join(tmpdir(), 'qp-home-'));
  process.env.DSH_HOME = home;
  const { ctx, routes, clear } = makeCtx();
  plugin.apply(ctx);
  await withServer(routes, () => ({ principal: { kind: 'owner' } }), async (base) => {
    let res = await fetch(`${base}/quick-phrases/state`);
    check('GET state empty', [res.status, await res.json()], [200, { phrases: [] }]);

    res = await fetch(`${base}/quick-phrases/phrases`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: '  改完提交  ' }),
    });
    const added = await res.json();
    check('POST add', [res.status, added.phrases.length, added.phrases[0].text], [200, 1, '改完提交']);
    const id = added.phrases[0].id;

    res = await fetch(`${base}/quick-phrases/phrases`, {
      method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ text: '改完提交' }),
    });
    check('POST duplicate noop', [res.status, (await res.json()).phrases.length], [200, 1]);

    res = await fetch(`${base}/quick-phrases/phrases`, {
      method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"text":"x"}',
    });
    check('POST bad content-type', res.status, 415);

    res = await fetch(`${base}/quick-phrases/phrases`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '[1,2]',
    });
    check('POST array body', res.status, 400);

    res = await fetch(`${base}/quick-phrases/phrases`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '' }),
    });
    check('POST empty text', res.status, 400);

    res = await fetch(`${base}/quick-phrases/phrases`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x'.repeat(2001) }),
    });
    check('POST too long text', res.status, 400);

    res = await fetch(`${base}/quick-phrases/phrases`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'y'.repeat(70 * 1024) }),
    });
    check('POST too large body', res.status, 413);

    res = await fetch(`${base}/quick-phrases/state`, { method: 'POST' });
    check('GET route rejects POST', res.status, 405);

    const stored = JSON.parse(readFileSync(path.join(home, 'quick-phrases.json'), 'utf8'));
    check('stored file', [stored.version, stored.phrases.length, stored.phrases[0].text], [1, 1, '改完提交']);

    res = await fetch(`${base}/quick-phrases/phrases/delete`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }),
    });
    check('POST delete', [res.status, (await res.json()).phrases], [200, []]);

    res = await fetch(`${base}/quick-phrases/state`);
    check('GET state after delete', await res.json(), { phrases: [] });
  });
  await withServer(routes, () => ({ principal: { kind: 'guest' } }), async (base) => {
    const res = await fetch(`${base}/quick-phrases/state`);
    check('non-owner forbidden', res.status, 403);
  });
  clear();
  console.log('run1 home:', home);
}

// ---------- Run 1b: reorder ----------
{
  const home = mkdtempSync(path.join(tmpdir(), 'qp-home-'));
  process.env.DSH_HOME = home;
  const { ctx, routes, clear } = makeCtx();
  plugin.apply(ctx);
  await withServer(routes, () => ({ principal: { kind: 'owner' } }), async (base) => {
    const post = (route, body) => fetch(`${base}${route}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    let res = await post('/quick-phrases/phrases', { text: '第一条' });
    const first = (await res.json()).phrases[0];
    res = await post('/quick-phrases/phrases', { text: '第二条' });
    const second = (await res.json()).phrases[0];
    res = await post('/quick-phrases/phrases', { text: '第三条' });
    const third = (await res.json()).phrases[0];
    check('reorder setup order', [third.text, second.text, first.text], ['第三条', '第二条', '第一条']);

    res = await post('/quick-phrases/phrases/reorder', { ids: [second.id, first.id, third.id] });
    const reordered = await res.json();
    check('POST reorder', [res.status, reordered.phrases.map((phrase) => phrase.text)], [200, ['第二条', '第一条', '第三条']]);
    check('reorder preserves entry fields', reordered.phrases[0], second);
    const stored = JSON.parse(readFileSync(path.join(home, 'quick-phrases.json'), 'utf8'));
    check('reorder stored file', stored.phrases.map((phrase) => phrase.id), [second.id, first.id, third.id]);

    res = await post('/quick-phrases/phrases/reorder', { ids: [first.id, first.id, 'missing'] });
    const partial = await res.json();
    check('reorder partial ids', partial.phrases.map((phrase) => phrase.text), ['第一条', '第二条', '第三条']);

    res = await post('/quick-phrases/phrases/reorder', { ids: [1] });
    check('reorder rejects non-string id', res.status, 400);
    res = await post('/quick-phrases/phrases/reorder', { ids: 'not-an-array' });
    check('reorder rejects non-array', res.status, 400);

    res = await fetch(`${base}/quick-phrases/phrases/reorder`);
    check('reorder rejects GET', res.status, 405);
    res = await fetch(`${base}/quick-phrases/state`);
    check('state order after reorder', (await res.json()).phrases.map((phrase) => phrase.id), [first.id, second.id, third.id]);
  });
  clear();
  console.log('run1b home:', home);
}

// ---------- Run 2: suggestion mining ----------
{
  const home = mkdtempSync(path.join(tmpdir(), 'qp-home-'));
  process.env.DSH_HOME = home;
  const { ctx, routes, clear } = makeCtx();

  function encodeFrames(lines) {
    const text = lines.map((line) => JSON.stringify(line)).join('\n') + '\n';
    return zstdCompressSync(Buffer.from(text, 'utf8'));
  }
  function writeSession(workspace, sid, headerExtra, messages) {
    const dir = path.join(home, 'sessions', workspace, sid);
    mkdirSync(dir, { recursive: true });
    const payload = Buffer.concat([
      encodeFrames([{ type: 'session', version: 4, id: sid, ...headerExtra }]),
      encodeFrames(messages.map((text, i) => ({
        type: 'user/message', seq: i + 1, time: Date.now(),
        data: { content: [{ type: 'text', text }] },
      }))),
    ]);
    writeFileSync(path.join(dir, 'session.v4.jsonl.zstd'), payload);
  }

  writeSession('ws1', 'normal1', { origin: 'main', parentSession: null }, [
    '改完提交，并合并到test分支，通知我',
    '改完提交，并合并到test分支，通知我。',
    '请把这次改动提交并推送到远程分支',
    '这是一段很长的正常聊天内容，里面没有任何指令关键词，只是描述一个故事，用来测试过滤。',
    '看一下这个文件内容',
  ]);
  writeSession('ws1', 'normal2', { origin: 'main' }, [
    '请把这次改动提交并推送到远程分支',
    '改完提交，并合并到test分支，通知我',
  ]);
  writeSession('ws1', 'sub1', { origin: 'subagent', parentSession: 'session-x' }, [
    '改完提交，并合并到test分支，通知我',
    '改完提交，并合并到test分支，通知我',
    '改完提交，并合并到test分支，通知我',
  ]);
  writeSession('ws2', 'normal3', { origin: 'main', parentSession: null }, [
    '```js\nconst a = 1\n```',
    '带换行的消息\n第二行',
    '帮我检查下这个接口的返回字段',
  ]);

  plugin.apply(ctx);
  await withServer(routes, () => ({ principal: { kind: 'owner' } }), async (base) => {
    const res = await fetch(`${base}/quick-phrases/suggestions`);
    const data = await res.json();
    console.log('suggestions response:', JSON.stringify(data, null, 2));
    check('suggestion status/count', [res.status, data.suggestions.length], [200, 2]);
    check('suggestion top', data.suggestions[0], { text: '改完提交，并合并到test分支，通知我', count: 3 });
    check('suggestion second', data.suggestions[1], { text: '请把这次改动提交并推送到远程分支', count: 2 });
    check('cache file exists', existsSync(path.join(home, 'quick-phrases-suggestions.json')), true);
  });
  clear();
  console.log('run2 home:', home);
}

console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
