import { createServer } from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const cli = path.join(root, 'bin', 'quick-phrases.mjs');
const home = mkdtempSync(path.join(tmpdir(), 'qp-cli-'));
const env = { ...process.env, DSH_HOME: home };
process.env.DSH_HOME = home;
const execFileAsync = promisify(execFile);

function runCliSync(...args) {
  return JSON.parse(execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', env }).trim());
}

async function runCli(...args) {
  const { stdout } = await execFileAsync(process.execPath, [cli, ...args], { encoding: 'utf8', env });
  return JSON.parse(stdout.trim());
}

let failures = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log('ok  ', name);
  else { failures++; console.log('FAIL', name, 'actual=', a, 'expected=', e); }
}

function makeCtx() {
  const routes = new Map();
  const disposers = [];
  return {
    routes,
    clear: () => disposers.forEach((dispose) => dispose()),
    ctx: {
      webServer: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path); } },
      effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return dispose; },
    },
  };
}

async function withServer(routes, run) {
  const server = createServer(async (req, res) => {
    const route = routes.get(new URL(req.url, 'http://localhost').pathname);
    if (!route) { res.statusCode = 404; res.end(); return; }
    await route.handler(req, res, { principal: { kind: 'owner' } });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try { await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

try {
  const empty = runCliSync('list');
  check('cli list empty', empty.phrases, []);
  check('cli file path', path.basename(empty.file), 'quick-phrases.json');

  const first = runCliSync('add', '改完提交，并合并 test 分支');
  check('cli add first', first.phrases.map((p) => p.text), ['改完提交，并合并 test 分支']);
  const second = runCliSync('add', '发版前先通知我');
  check('cli add newest first', second.phrases.map((p) => p.text), ['发版前先通知我', '改完提交，并合并 test 分支']);
  check('cli duplicate noop', runCliSync('add', '发版前先通知我').phrases.length, 2);

  const removed = runCliSync('remove', '2');
  check('cli remove by index', removed.removed.text, '改完提交，并合并 test 分支');
  check('cli list after remove', runCliSync('list').phrases.map((p) => p.text), ['发版前先通知我']);

  let failed = false;
  try { runCliSync('remove', 'not-a-phrase'); } catch (error) { failed = error.status === 1 && /找不到短语/.test(error.stderr); }
  check('cli remove unknown fails', failed, true);

  const pluginUrl = pathToFileURL(path.join(root, 'index.js')).href;
  const plugin = await import(pluginUrl);
  const { ctx, routes, clear } = makeCtx();
  plugin.apply(ctx);
  try {
    await withServer(routes, async (base) => {
      let res = await fetch(`${base}/quick-phrases/state`);
      check('host sees cli phrase', (await res.json()).phrases.map((p) => p.text), ['发版前先通知我']);

      res = await fetch(`${base}/quick-phrases/phrases`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: '在 DSH 面板添加的短语' }),
      });
      check('host add ok', res.status, 200);
      check('cli sees host phrase', runCliSync('list').phrases.map((p) => p.text), ['在 DSH 面板添加的短语', '发版前先通知我']);

      const fromCli = runCliSync('add', '在 Codex 侧添加的短语');
      const cliPhraseId = fromCli.phrases[0].id;
      res = await fetch(`${base}/quick-phrases/state`);
      check('host sees new cli phrase', (await res.json()).phrases.map((p) => p.text), ['在 Codex 侧添加的短语', '在 DSH 面板添加的短语', '发版前先通知我']);

      runCliSync('remove', '在 Codex 侧添加的短语');
      res = await fetch(`${base}/quick-phrases/state`);
      const afterDeletion = await res.json();
      check('host sees cli deletion', afterDeletion.phrases.map((p) => p.text), ['在 DSH 面板添加的短语', '发版前先通知我']);
      check('removed id gone', afterDeletion.phrases.some((p) => p.id === cliPhraseId), false);

      await Promise.all(Array.from({ length: 6 }, (_, i) => runCli('add', `并发短语 ${i + 1}`)));
      res = await fetch(`${base}/quick-phrases/state`);
      const texts = (await res.json()).phrases.map((p) => p.text);
      check('concurrent cli adds all persisted', Array.from({ length: 6 }, (_, i) => `并发短语 ${i + 1}`).every((t) => texts.includes(t)), true);
    });
  } finally {
    clear();
  }
  check('store file kept single version', JSON.parse(readFileSync(path.join(home, 'quick-phrases.json'), 'utf8')).version, 1);
} catch (error) {
  failures++;
  console.error(error);
}

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
