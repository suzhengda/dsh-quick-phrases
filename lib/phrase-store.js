import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

export const MAX_PHRASE_LENGTH = 2000;

const LOCK_RETRY_MS = 25;
const LOCK_TIMEOUT_MS = 3000;
const LOCK_STALE_MS = 15000;

export class PhraseStoreError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'PhraseStoreError';
    this.httpStatus = status;
    this.httpCode = code;
    this.httpMessage = message;
  }
}

export function stateRoot() {
  return process.env.DSH_HOME || path.join(homedir(), '.dsh');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function normalizePhrases(input) {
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

export function publicPhrases(store) {
  return store.phrases.map(({ id, text, createdAt }) => ({ id, text, createdAt }));
}

/** Serialize writers across the DSH host process and the CLI. */
async function acquireStoreLock(file) {
  const lockFile = `${file}.lock`;
  const startedAt = Date.now();
  for (;;) {
    try {
      const handle = await open(lockFile, 'wx');
      try {
        await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
      } finally {
        await handle.close();
      }
      return async () => {
        await unlink(lockFile).catch(() => {});
      };
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      try {
        const info = await stat(lockFile);
        if (Date.now() - info.mtimeMs > LOCK_STALE_MS) {
          await unlink(lockFile).catch(() => {});
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - startedAt > LOCK_TIMEOUT_MS) {
        throw new PhraseStoreError(503, 'store-busy', 'phrase store is busy, try again');
      }
      await sleep(LOCK_RETRY_MS);
    }
  }
}

export function createPhraseStore(file = path.join(stateRoot(), 'quick-phrases.json')) {
  let mutationTail = Promise.resolve();

  async function load() {
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      return { version: 1, phrases: normalizePhrases(parsed?.phrases) };
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        console.warn('[quick-phrases] could not read phrase store:', error?.message ?? error);
      }
      return { version: 1, phrases: [] };
    }
  }

  async function persist(next) {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, JSON.stringify(next, null, 2), 'utf8');
    await rename(temp, file);
  }

  function serialize(task) {
    const result = mutationTail.then(task, task);
    mutationTail = result.then(() => undefined, () => undefined);
    return result;
  }

  function mutate(task) {
    return serialize(async () => {
      const release = await acquireStoreLock(file);
      try {
        return await task(await load());
      } finally {
        await release();
      }
    });
  }

  async function list() {
    return publicPhrases(await load());
  }

  function add(inputText) {
    const text = typeof inputText === 'string' ? inputText.trim() : '';
    if (text.length === 0) {
      return Promise.reject(new PhraseStoreError(400, 'bad-request', 'phrase text must not be empty'));
    }
    if (text.length > MAX_PHRASE_LENGTH) {
      return Promise.reject(new PhraseStoreError(
        400,
        'bad-request',
        `phrase text must be at most ${MAX_PHRASE_LENGTH} characters`,
      ));
    }
    return mutate(async (store) => {
      if (store.phrases.some((phrase) => phrase.text === text)) {
        return publicPhrases(store);
      }
      const next = {
        version: 1,
        phrases: [{ id: randomUUID(), text, createdAt: Date.now() }, ...store.phrases],
      };
      await persist(next);
      return publicPhrases(next);
    });
  }

  function remove(id) {
    if (typeof id !== 'string' || id.length === 0) {
      return Promise.reject(new PhraseStoreError(400, 'bad-request', 'phrase id must be a string'));
    }
    return mutate(async (store) => {
      if (!store.phrases.some((phrase) => phrase.id === id)) {
        return publicPhrases(store);
      }
      const next = { version: 1, phrases: store.phrases.filter((phrase) => phrase.id !== id) };
      await persist(next);
      return publicPhrases(next);
    });
  }

  function reorder(ids) {
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || id.length === 0)) {
      return Promise.reject(new PhraseStoreError(400, 'bad-request', 'phrase ids must be an array of strings'));
    }
    return mutate(async (store) => {
      const byId = new Map(store.phrases.map((phrase) => [phrase.id, phrase]));
      const ordered = [];
      for (const id of ids) {
        const phrase = byId.get(id);
        if (phrase && !ordered.includes(phrase)) ordered.push(phrase);
      }
      for (const phrase of store.phrases) {
        if (!ordered.includes(phrase)) ordered.push(phrase);
      }
      if (ordered.every((phrase, index) => phrase.id === store.phrases[index].id)) {
        return publicPhrases(store);
      }
      const next = { version: 1, phrases: ordered };
      await persist(next);
      return publicPhrases(next);
    });
  }

  return { file, list, add, remove, reorder };
}
