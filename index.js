import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { zstdDecompress } from 'node:zlib';

export const name = 'quick-phrases';
export const inject = ['webServer'];

const MAX_PHRASE_LENGTH = 2000;
const MAX_BODY_BYTES = 64 * 1024;
const SUGGESTION_LIMIT = 8;
const SUGGESTION_MIN_COUNT = 2;
const SUGGESTION_MIN_LENGTH = 6;
const SUGGESTION_MAX_LENGTH = 120;
const SUGGESTION_MAX_SOURCE_LENGTH = 400;
const SUGGESTION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const SUGGESTION_TTL_MS = 24 * 60 * 60 * 1000;
const SUGGESTION_MAX_FILE_BYTES = 3 * 1024 * 1024;
const SUGGESTION_MAX_FILES = 150;
const ZSTD_FRAME_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const DIRECTIVE_HINT = /帮我|给我|请|把|改|查|看下|提交|合并|推送|测试|验证|修复|安装|删除|写|做|优化|实现|更新|打包|发布|通知|记住|不要|别|必须|先|直接|再|继续|检查|确认|发/;
const decompressFrame = typeof zstdDecompress === 'function' ? promisify(zstdDecompress) : null;

function stateRoot() {
  return process.env.DSH_HOME || path.join(homedir(), '.dsh');
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(payload));
}

function sendMethodNotAllowed(res, allowed) {
  res.statusCode = 405;
  res.setHeader('allow', allowed);
  res.end();
}

function httpError(status, code, message) {
  const error = new Error(message);
  error.httpStatus = status;
  error.httpCode = code;
  return error;
}

function sendError(res, error) {
  if (error && typeof error.httpStatus === 'number') {
    sendJson(res, error.httpStatus, { code: error.httpCode, message: error.httpMessage ?? error.message });
    return;
  }
  console.warn('[quick-phrases] request failed:', error?.message ?? error);
  sendJson(res, 500, { code: 'internal-error', message: 'quick phrases request failed' });
}

/** Read the whole request body as text; null means it crossed the ceiling and was drained. */
async function readBoundedBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.byteLength;
    if (size > MAX_BODY_BYTES) {
      req.resume();
      return null;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, size).toString('utf8');
}

async function readJsonObjectBody(req) {
  const essence = String(req.headers['content-type']).split(';', 1)[0]?.trim().toLowerCase();
  if (essence !== 'application/json') {
    throw httpError(415, 'unsupported-media-type', 'content-type must be application/json');
  }
  let text;
  try {
    text = await readBoundedBody(req);
  } catch {
    throw httpError(400, 'bad-request', 'request body unreadable');
  }
  if (text === null) {
    throw httpError(413, 'payload-too-large', 'request body is too large');
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw httpError(400, 'bad-request', 'request body must be valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw httpError(400, 'bad-request', 'request body must be a JSON object');
  }
  return parsed;
}

function normalizePhrases(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const phrases = [];
  for (const entry of input) {
    if (!entry || typeof entry !== 'object' || typeof entry.text !== 'string') continue;
    const text = entry.text.trim();
    if (text.length === 0 || text.length > MAX_PHRASE_LENGTH || seen.has(text)) continue;
    seen.add(text);
    phrases.push({
      id: typeof entry.id === 'string' && entry.id.length > 0 ? entry.id : randomUUID(),
      text,
      createdAt: typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt)
        ? entry.createdAt
        : Date.now(),
    });
  }
  return phrases;
}

function publicPhrases(store) {
  return store.phrases.map(({ id, text, createdAt }) => ({ id, text, createdAt }));
}

function createPhraseStore() {
  const file = path.join(stateRoot(), 'quick-phrases.json');
  let loaded = null;
  let mutationTail = Promise.resolve();

  async function load() {
    if (loaded !== null) return loaded;
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      loaded = { version: 1, phrases: normalizePhrases(parsed?.phrases) };
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        console.warn('[quick-phrases] could not read phrase store:', error?.message ?? error);
      }
      loaded = { version: 1, phrases: [] };
    }
    return loaded;
  }

  function serialize(task) {
    const result = mutationTail.then(task, task);
    mutationTail = result.then(() => undefined, () => undefined);
    return result;
  }

  async function persist(next) {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, JSON.stringify(next, null, 2), 'utf8');
    await rename(temp, file);
  }

  async function list() {
    return publicPhrases(await load());
  }

  function add(inputText) {
    return serialize(async () => {
      const store = await load();
      const text = typeof inputText === 'string' ? inputText.trim() : '';
      if (text.length === 0) {
        throw httpError(400, 'bad-request', 'phrase text must not be empty');
      }
      if (text.length > MAX_PHRASE_LENGTH) {
        throw httpError(400, 'bad-request', `phrase text must be at most ${MAX_PHRASE_LENGTH} characters`);
      }
      if (store.phrases.some((phrase) => phrase.text === text)) {
        return publicPhrases(store);
      }
      const next = {
        version: 1,
        phrases: [{ id: randomUUID(), text, createdAt: Date.now() }, ...store.phrases],
      };
      await persist(next);
      loaded = next;
      return publicPhrases(next);
    });
  }

  function remove(id) {
    return serialize(async () => {
      const store = await load();
      if (typeof id !== 'string' || id.length === 0) {
        throw httpError(400, 'bad-request', 'phrase id must be a string');
      }
      if (!store.phrases.some((phrase) => phrase.id === id)) {
        return publicPhrases(store);
      }
      const next = { version: 1, phrases: store.phrases.filter((phrase) => phrase.id !== id) };
      await persist(next);
      loaded = next;
      return publicPhrases(next);
    });
  }

  return { list, add, remove };
}

function splitZstdFrames(buffer) {
  const offsets = [];
  let cursor = buffer.indexOf(ZSTD_FRAME_MAGIC);
  while (cursor !== -1) {
    offsets.push(cursor);
    cursor = buffer.indexOf(ZSTD_FRAME_MAGIC, cursor + ZSTD_FRAME_MAGIC.length);
  }
  if (offsets.length === 0) return [];
  return offsets.map((start, index) => buffer.subarray(
    start,
    index + 1 < offsets.length ? offsets[index + 1] : buffer.length,
  ));
}

function messageText(entry) {
  const content = entry?.data?.content;
  if (!Array.isArray(content) || content.length === 0) return null;
  let text = '';
  for (const part of content) {
    if (!part || part.type !== 'text' || typeof part.text !== 'string') return null;
    text += part.text;
  }
  return text;
}

function cleanupCandidate(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length < SUGGESTION_MIN_LENGTH || trimmed.length > SUGGESTION_MAX_SOURCE_LENGTH) return null;
  if (/[\r\n`{}<>]/.test(trimmed)) return null;
  if (/https?:\/\//i.test(trimmed)) return null;
  const text = trimmed.replace(/\s+/g, ' ').replace(/[。.!！?？~～]+$/u, '').trim();
  if (text.length < SUGGESTION_MIN_LENGTH || text.length > SUGGESTION_MAX_LENGTH) return null;
  if (!DIRECTIVE_HINT.test(text)) return null;
  return text;
}

async function collectSuggestionCounts(sessionsRoot) {
  const counts = new Map();
  if (decompressFrame === null) return counts;
  let workspaces;
  try {
    workspaces = await readdir(sessionsRoot, { withFileTypes: true });
  } catch {
    return counts;
  }
  const candidates = [];
  const cutoff = Date.now() - SUGGESTION_WINDOW_MS;
  for (const workspace of workspaces) {
    if (!workspace.isDirectory()) continue;
    const workspaceDir = path.join(sessionsRoot, workspace.name);
    let sessions;
    try {
      sessions = await readdir(workspaceDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const session of sessions) {
      if (!session.isDirectory()) continue;
      const file = path.join(workspaceDir, session.name, 'session.v4.jsonl.zstd');
      try {
        const info = await stat(file);
        if (info.size <= 0 || info.size > SUGGESTION_MAX_FILE_BYTES) continue;
        if (info.mtimeMs < cutoff) continue;
        candidates.push({ file, mtimeMs: info.mtimeMs });
      } catch {
        // Not every session directory contains a readable log; skip it.
      }
    }
  }
  candidates.sort((left, right) => right.mtimeMs - left.mtimeMs);
  for (const candidate of candidates.slice(0, SUGGESTION_MAX_FILES)) {
    let buffer;
    try {
      buffer = await readFile(candidate.file);
    } catch {
      continue;
    }
    const frames = splitZstdFrames(buffer);
    if (frames.length === 0) continue;
    let header;
    try {
      const first = (await decompressFrame(frames[0])).toString('utf8').split('\n', 1)[0];
      header = JSON.parse(first);
    } catch {
      continue;
    }
    if (!header || header.type !== 'session') continue;
    // Delegated subagents log their prompt as a user message; that is not what the person says.
    if (header.origin === 'subagent' || header.parentSession) continue;
    for (let index = 1; index < frames.length; index++) {
      let text;
      try {
        text = (await decompressFrame(frames[index])).toString('utf8');
      } catch {
        continue;
      }
      for (const line of text.split('\n')) {
        if (line.length === 0 || !line.includes('"user/message"')) continue;
        let entry;
        try {
          entry = JSON.parse(line);
        } catch {
          continue;
        }
        if (!entry || entry.type !== 'user/message') continue;
        const candidateText = cleanupCandidate(messageText(entry));
        if (candidateText === null) continue;
        counts.set(candidateText, (counts.get(candidateText) ?? 0) + 1);
      }
    }
  }
  return counts;
}

function sortSuggestions(counts) {
  return [...counts.entries()]
    .filter(([, count]) => count >= SUGGESTION_MIN_COUNT)
    .sort((left, right) => right[1] - left[1] || left[0].length - right[0].length)
    .slice(0, SUGGESTION_LIMIT)
    .map(([text, count]) => ({ text, count }));
}

function createSuggestionService() {
  const file = path.join(stateRoot(), 'quick-phrases-suggestions.json');
  let cached = null;
  let checked = false;
  let inFlight = null;

  async function readCache() {
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      if (!parsed || typeof parsed.generatedAt !== 'number' || !Array.isArray(parsed.suggestions)) return null;
      const suggestions = parsed.suggestions.filter(
        (item) => item && typeof item.text === 'string' && typeof item.count === 'number',
      );
      return { generatedAt: parsed.generatedAt, suggestions };
    } catch {
      return null;
    }
  }

  async function writeCache(payload) {
    try {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(payload), 'utf8');
    } catch {
      // Cache is best-effort; recomputing later is harmless.
    }
  }

  async function build() {
    try {
      const counts = await collectSuggestionCounts(path.join(stateRoot(), 'sessions'));
      return { generatedAt: Date.now(), suggestions: sortSuggestions(counts) };
    } catch (error) {
      console.warn('[quick-phrases] suggestion scan failed:', error?.message ?? error);
      return { generatedAt: Date.now(), suggestions: [] };
    }
  }

  async function get() {
    if (!checked) {
      checked = true;
      cached = await readCache();
    }
    if (cached && Date.now() - cached.generatedAt < SUGGESTION_TTL_MS) return cached;
    if (inFlight === null) {
      inFlight = build()
        .then(async (payload) => {
          cached = payload;
          await writeCache(payload);
          return payload;
        })
        .finally(() => {
          inFlight = null;
        });
    }
    return inFlight;
  }

  function warm() {
    void get().catch(() => {});
  }

  return { get, warm };
}

function registerJsonRoute(ctx, method, routePath, handle) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    auth: 'required',
    path: routePath,
    handler: async (req, res, peer) => {
      if (peer?.principal.kind !== 'owner') {
        sendJson(res, 403, { code: 'forbidden', message: 'owner access required' });
        return;
      }
      if (req.method !== method) {
        sendMethodNotAllowed(res, method);
        return;
      }
      try {
        await handle(req, res);
      } catch (error) {
        sendError(res, error);
      }
    },
  }), `quick-phrases: ${method} ${routePath}`);
}

export function apply(ctx) {
  const phrases = createPhraseStore();
  const suggestions = createSuggestionService();

  registerJsonRoute(ctx, 'GET', '/quick-phrases/state', async (req, res) => {
    sendJson(res, 200, { phrases: await phrases.list() });
  });

  registerJsonRoute(ctx, 'GET', '/quick-phrases/suggestions', async (req, res) => {
    const payload = await suggestions.get();
    sendJson(res, 200, payload);
  });

  registerJsonRoute(ctx, 'POST', '/quick-phrases/phrases', async (req, res) => {
    const body = await readJsonObjectBody(req);
    const next = await phrases.add(body.text);
    sendJson(res, 200, { phrases: next });
  });

  registerJsonRoute(ctx, 'POST', '/quick-phrases/phrases/delete', async (req, res) => {
    const body = await readJsonObjectBody(req);
    const next = await phrases.remove(body.id);
    sendJson(res, 200, { phrases: next });
  });

  ctx.effect(() => {
    const timer = setTimeout(() => suggestions.warm(), 5000);
    return () => clearTimeout(timer);
  }, 'quick-phrases: warm suggestion scan');
}
