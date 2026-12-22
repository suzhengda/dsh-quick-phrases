#!/usr/bin/env node
import { createPhraseStore } from '../lib/phrase-store.js';

const store = createPhraseStore();
const [command = 'help', ...rest] = process.argv.slice(2);

function print(payload) {
  console.log(JSON.stringify(payload));
}

function usage() {
  console.error([
    'Usage:',
    '  node bin/quick-phrases.mjs list',
    '  node bin/quick-phrases.mjs add <phrase>',
    '  node bin/quick-phrases.mjs remove <1-based index | id | phrase text>',
  ].join('\n'));
}

try {
  if (command === 'list') {
    const phrases = await store.list();
    print({ file: store.file, phrases });
  } else if (command === 'add') {
    const phrases = await store.add(rest.join(' '));
    print({ file: store.file, phrases });
  } else if (command === 'remove' || command === 'delete') {
    const selector = rest.join(' ').trim();
    if (selector.length === 0) throw new Error('请给出要删除的短语序号或 id');
    let phrases = await store.list();
    let phrase = phrases.find((item) => item.id === selector)
      ?? phrases.find((item) => item.text === selector);
    if (!phrase && /^\d+$/.test(selector)) {
      phrase = phrases[Number(selector) - 1];
    }
    if (!phrase) throw new Error(`找不到短语：${selector}`);
    phrases = await store.remove(phrase.id);
    print({ file: store.file, removed: { id: phrase.id, text: phrase.text }, phrases });
  } else {
    usage();
    process.exitCode = 1;
  }
} catch (error) {
  console.error(JSON.stringify({
    ok: false,
    code: error?.httpCode ?? 'cli-error',
    message: error?.message ?? String(error),
  }));
  process.exitCode = 1;
}
