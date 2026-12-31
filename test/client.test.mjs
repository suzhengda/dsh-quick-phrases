import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A tiny DOM-free React stand-in: enough hooks to drive the real client.js
// through render -> effects -> event handlers -> state updates.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = mkdtempSync(path.join(tmpdir(), 'qp-client-home-'));
process.env.DSH_HOME = home;

writeFileSync(path.join(home, 'quick-phrases-suggestions.json'), JSON.stringify({
  generatedAt: Date.now(),
  suggestions: [
    { text: '改完提交并合并 test 分支', count: 3 },
    { text: '把这次改动推到远程并确认流水线', count: 2 },
  ],
}), 'utf8');

const host = await import(pathToFileURL(path.join(root, 'index.js')).href);
const routes = new Map();
const disposers = [];
const hostCtx = {
  webServer: {
    register(route) {
      routes.set(route.path, route);
      return () => { routes.delete(route.path); };
    },
  },
  effect(fn) {
    const d = fn();
    if (typeof d === 'function') disposers.push(d);
    return d;
  },
};
host.apply(hostCtx);

const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const route = routes.get(pathname);
  if (!route) { res.statusCode = 404; res.end(); return; }
  await route.handler(req, res, { principal: { kind: 'owner' } });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (url, opts) => realFetch(new URL(url, base), opts);

// ---------- capture the real client.js module ----------
let loadedDef = null;
const docListeners = new Map();
const winListeners = new Map();
const fakeWindow = {
  innerWidth: 1200,
  innerHeight: 800,
  addEventListener(type, fn) {
    if (!winListeners.has(type)) winListeners.set(type, new Set());
    winListeners.get(type).add(fn);
  },
  removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
  __ModuleLoader__: { load(def) { loadedDef = def; } },
};
const fakeDocument = {
  addEventListener(type, fn) {
    if (!docListeners.has(type)) docListeners.set(type, new Set());
    docListeners.get(type).add(fn);
  },
  removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
};
globalThis.window = fakeWindow;
globalThis.document = fakeDocument;
new Function(readFileSync(path.join(root, 'client.js'), 'utf8'))();

// ---------- minimal hooks runtime ----------
const Fragment = Symbol('Fragment');
const hookStates = [];
let hookCursor = 0;
let pendingEffects = [];
let needsRender = false;
let tree = [];
const focusLog = [];
let rootComponent = null;
let rootProps = null;

function useState(initial) {
  const idx = hookCursor++;
  if (!(idx in hookStates)) {
    hookStates[idx] = { value: typeof initial === 'function' ? initial() : initial };
  }
  const cell = hookStates[idx];
  if (!cell.setter) {
    cell.setter = (next) => {
      const value = typeof next === 'function' ? next(cell.value) : next;
      if (!Object.is(value, cell.value)) {
        cell.value = value;
        needsRender = true;
      }
    };
  }
  return [cell.value, cell.setter];
}
function useRef(initial) {
  const idx = hookCursor++;
  if (!(idx in hookStates)) hookStates[idx] = { current: initial };
  return hookStates[idx];
}
function useEffect(fn, deps) {
  const idx = hookCursor++;
  let cell = hookStates[idx];
  if (!cell) cell = hookStates[idx] = { deps: undefined, cleanup: undefined, initialized: false };
  const changed = !cell.initialized || deps === undefined
    || deps.length !== cell.deps.length
    || deps.some((d, i) => !Object.is(d, cell.deps[i]));
  if (changed) {
    cell.deps = deps;
    cell.initialized = true;
    pendingEffects.push({ cell, fn });
  }
}
function useSyncExternalStore(_subscribe, getSnapshot) {
  return getSnapshot();
}
function createElement(type, props, ...children) {
  const merged = { ...(props || {}) };
  if (children.length > 0) merged.children = children.length === 1 ? children[0] : children;
  return { type, props: merged };
}
const React = { Fragment, createElement, useState, useRef, useEffect, useSyncExternalStore };

const mod = loadedDef.factory((id) => {
  if (id === 'react') return React;
  throw new Error(`unexpected client require: ${id}`);
});

// ---------- fake locale + slots ----------
const dictionaries = new Map();
let activeLocale = 'zh';
let snapshot = Object.freeze({ active: 'zh', locales: ['zh', 'en'], revision: 0 });
const localeListeners = new Set();
const locale = {
  register(ns, loc, dict) {
    dictionaries.set(`${ns}|${loc}`, dict);
    return () => { dictionaries.delete(`${ns}|${loc}`); };
  },
  bind(ns) {
    return (key) => {
      const dict = dictionaries.get(`${ns}|${activeLocale}`) || dictionaries.get(`${ns}|en`) || {};
      return dict[key] ?? key;
    };
  },
  getLocale() { return snapshot; },
  subscribe(fn) { localeListeners.add(fn); return () => localeListeners.delete(fn); },
};

let registration = null;
const slots = {
  inject(name, fn) { fn(); },
  register(opts, Component) { registration = { opts, Component }; return () => {}; },
};
const clientCtx = {
  locale,
  slots,
  effect(fn) {
    const d = fn();
    if (typeof d === 'function') disposers.push(d);
    return d;
  },
};
mod.apply(clientCtx);
rootComponent = registration?.Component;

// ---------- fake host props ----------
let draft = '';
const actionLog = [];
const inputActions = {
  captureInsertion() { actionLog.push('capture'); return { start: 0, end: 0 }; },
  insertText(text, _span) { actionLog.push('insert:' + text); draft += text; return true; },
  persistDraft() { actionLog.push('persist'); },
  setDraft(text) { draft = text; },
  addAttachments() { return false; },
  removeAttachment() {},
  pruneAttachments() {},
  submit() {},
};
function useInput(selector) { return selector({ draft, phase: 'plain', attachmentIds: [] }); }
function useDocumentPortal() {
  function Portal(props) { return createElement(Fragment, null, props.children); }
  return Portal;
}
rootProps = { useInput, inputActions, useDocumentPortal };

// ---------- tiny tree walker ----------
function expand(node, out) {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (Array.isArray(node)) { for (const item of node) expand(item, out); return; }
  if (typeof node === 'string' || typeof node === 'number') { out.push({ text: String(node) }); return; }
  if (typeof node.type === 'function') { expand(node.type({ ...node.props }), out); return; }
  if (node.type === Fragment) { expand(node.props.children, out); return; }
  const el = { tag: node.type, props: node.props, className: node.props.className || '', children: [] };
  out.push(el);
  if (node.props.ref && typeof node.props.ref === 'object') {
    el.getBoundingClientRect = () => ({ left: 120, top: 600, right: 180, bottom: 628, width: 60, height: 28 });
    el.contains = () => false;
    el.focus = () => { focusLog.push(el.className); };
    node.props.ref.current = el;
  }
  expand(node.props.children, el.children);
}
function textOf(node) {
  if (!node) return '';
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node.text === 'string') return node.text;
  return (node.children || []).map(textOf).join('');
}
function allNodes() {
  const list = [];
  const walk = (nodes) => { for (const n of nodes) { list.push(n); if (n.children) walk(n.children); } };
  walk(tree);
  return list;
}
function byClass(cls) {
  return allNodes().filter((n) => String(n.className).split(/\s+/).includes(cls));
}
function buttonWithText(part) {
  return allNodes().find((n) => n.tag === 'button' && textOf(n).includes(part));
}
function renderOnce() {
  hookCursor = 0;
  pendingEffects = [];
  const el = rootComponent(rootProps);
  const nextTree = [];
  expand(el, nextTree);
  tree = nextTree;
  for (const { cell, fn } of pendingEffects) {
    if (typeof cell.cleanup === 'function') {
      try { cell.cleanup(); } catch (e) { console.log('cleanup error', e.message); }
    }
    const cleanup = fn();
    cell.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function pump(ms = 60) {
  const deadline = Date.now() + ms;
  do {
    await sleep(5);
    if (needsRender) { needsRender = false; renderOnce(); }
  } while (Date.now() < deadline || needsRender);
}

async function waitFor(predicate, ms = 2000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    await sleep(5);
    if (needsRender) { needsRender = false; renderOnce(); }
    if (predicate()) return true;
  }
  return predicate();
}

let failures = 0;
function check(name, ok) {
  if (ok) console.log('ok  ', name);
  else { failures++; console.log('FAIL', name); }
}
const phraseFile = path.join(home, 'quick-phrases.json');
function savedTexts() {
  if (!existsSync(phraseFile)) return [];
  return JSON.parse(readFileSync(phraseFile, 'utf8')).phrases.map((p) => p.text);
}

// ---------- scenario ----------
check('module id', loadedDef.id === 'dsh-quick-phrases');
check('module inject', mod.inject.length === 2 && mod.inject.includes('slots') && mod.inject.includes('locale'));
check('slot registration', registration?.opts.name === 'conversation.input.left' && registration?.opts.id === 'quick-phrases');

renderOnce();
let trigger = byClass('dsh-qp-trigger')[0];
check('trigger renders', Boolean(trigger) && textOf(trigger).includes('短语'));
check('panel closed initially', byClass('dsh-qp-panel').length === 0);
check('trigger aria-expanded false', trigger?.props['aria-expanded'] === 'false');

trigger.props.onClick();
await waitFor(() => byClass('dsh-qp-panel').length === 1 && textOf(tree).includes('改完提交并合并 test 分支'));
check('panel opens on click', byClass('dsh-qp-panel').length === 1);
check('suggestions rendered', textOf(tree).includes('改完提交并合并 test 分支'));
const saveCurrent = byClass('dsh-qp-save-current')[0];
check('save-current disabled while draft empty', saveCurrent?.props.disabled === true);
check('new phrase input rendered empty', byClass('dsh-qp-new-input')[0]?.props.value === '');
check('new phrase submit disabled while empty', byClass('dsh-qp-new-submit')[0]?.props.disabled === true);
byClass('dsh-qp-new-input')[0].props.onChange({ target: { value: '  自己手写的新短语  ' } });
renderOnce();
check('new phrase input keeps typed text', byClass('dsh-qp-new-input')[0]?.props.value === '  自己手写的新短语  ');
check('new phrase submit enabled with text', byClass('dsh-qp-new-submit')[0]?.props.disabled === false);
byClass('dsh-qp-new')[0].props.onSubmit({ preventDefault() {} });
await waitFor(() => savedTexts().includes('自己手写的新短语'));
check('custom typed phrase saved trimmed', savedTexts().includes('自己手写的新短语'));
await waitFor(() => byClass('dsh-qp-new-input')[0]?.props.value === '');
check('new phrase input cleared after save', byClass('dsh-qp-new-input')[0]?.props.value === '');
check('custom phrase listed in panel', textOf(tree).includes('自己手写的新短语'));

draft = '保存这句：把改动提交并推上去';
renderOnce();
const save2 = byClass('dsh-qp-save-current')[0];
check('save-current enabled with draft', save2?.props.disabled === false);
save2.props.onClick();
await waitFor(() => textOf(tree).includes('已保存') && textOf(tree).includes('保存这句：把改动提交并推上去'));
check('saved to disk', savedTexts().includes('保存这句：把改动提交并推上去'));
check('saved phrase visible in panel', textOf(tree).includes('保存这句：把改动提交并推上去'));
check('saved notice shown', textOf(tree).includes('已保存'));

const phraseButton = byClass('dsh-qp-phrase').find((n) => textOf(n).includes('保存这句：把改动提交并推上去'));
phraseButton.props.onClick();
await pump(40);
check('click inserts through inputActions in order', JSON.stringify(actionLog) === JSON.stringify(['capture', 'insert:保存这句：把改动提交并推上去', 'persist']));
check('draft contains inserted phrase', draft.endsWith('保存这句：把改动提交并推上去'));
check('panel closes after insert', byClass('dsh-qp-panel').length === 0);

trigger = byClass('dsh-qp-trigger')[0];
trigger.props.onClick({ detail: 0 });
await waitFor(() => byClass('dsh-qp-add-button').length === 2);
check('keyboard open moves focus into the dialog', focusLog.includes('dsh-qp-panel'));
check('trigger links to the dialog with aria-controls', byClass('dsh-qp-trigger')[0]?.props['aria-controls'] === 'dsh-quick-phrases-panel');
check('suggestion add button present', byClass('dsh-qp-add-button').length === 2);
const addBtn = byClass('dsh-qp-add-button').find((n) => (n.props['aria-label'] || '').includes('改完提交并合并 test 分支'));
addBtn.props.onClick();
await waitFor(() => savedTexts().includes('改完提交并合并 test 分支')
  && byClass('dsh-qp-add-button').every((n) => !(n.props['aria-label'] || '').includes('改完提交并合并 test 分支')));
check('suggestion saved', savedTexts().includes('改完提交并合并 test 分支'));
check('saved suggestion hidden from suggestions', byClass('dsh-qp-add-button').every((n) => !(n.props['aria-label'] || '').includes('改完提交并合并 test 分支')));

const delBtn = byClass('dsh-qp-icon-button').find((n) => (n.props['aria-label'] || '').includes('保存这句：把改动提交并推上去'));
check('delete button present', Boolean(delBtn));
delBtn.props.onClick();
await pump(10);
check('first delete click only asks for confirmation', savedTexts().includes('保存这句：把改动提交并推上去'));
const confirmBtn = byClass('dsh-qp-icon-button').find((n) => (n.props['aria-label'] || '') === '再点一次删除');
check('confirm button shown after first delete click', Boolean(confirmBtn) && textOf(confirmBtn).includes('确认'));
confirmBtn.props.onClick();
await waitFor(() => !savedTexts().includes('保存这句：把改动提交并推上去'));
check('deleted from disk', !savedTexts().includes('保存这句：把改动提交并推上去'));

await pump(20);
check('drag handles for saved phrases', byClass('dsh-qp-grip').length === 2 && byClass('dsh-qp-phrase-row').length === 2);
check('drag handles enabled while idle', byClass('dsh-qp-grip').every((grip) => grip.props.draggable === true));
const customRow = byClass('dsh-qp-phrase-row').find((row) => textOf(row).includes('自己手写的新短语'));
const suggestionRow = byClass('dsh-qp-phrase-row').find((row) => textOf(row).includes('改完提交并合并 test 分支'));
const customGrip = customRow.children.find((node) => String(node.className).split(/\s+/).includes('dsh-qp-grip'));
const dragData = {
  effectAllowed: '',
  dropEffect: '',
  value: '',
  setData(type, value) { this.value = value; },
  setDragImage() {},
};
customGrip.props.onDragStart({
  dataTransfer: dragData,
  currentTarget: { parentElement: customRow },
  preventDefault() {},
});
check('drag start sets move effect and data', dragData.effectAllowed === 'move' && dragData.value === customRow.props['data-phrase-id']);
let dragOverPrevented = false;
suggestionRow.props.onDragOver({
  dataTransfer: dragData,
  clientY: 10,
  currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 100 }) },
  preventDefault() { dragOverPrevented = true; },
});
renderOnce();
const hintedRow = byClass('dsh-qp-phrase-row').find((row) => textOf(row).includes('改完提交并合并 test 分支'));
check('dragover marks drop position', dragOverPrevented && hintedRow.className.includes('is-drop-before'));
suggestionRow.props.onDrop({ dataTransfer: dragData, preventDefault() {} });
await waitFor(() => savedTexts()[0] === '自己手写的新短语');
check('drag before target persists order', JSON.stringify(savedTexts()) === JSON.stringify(['自己手写的新短语', '改完提交并合并 test 分支']));
await pump(20);
check('panel shows reordered phrases', textOf(byClass('dsh-qp-phrase-row')[0]).includes('自己手写的新短语'));

const dragDataBack = {
  effectAllowed: '',
  dropEffect: '',
  value: '',
  setData(type, value) { this.value = value; },
  setDragImage() {},
};
const rowsAfterFirstDrag = byClass('dsh-qp-phrase-row');
const firstRow = rowsAfterFirstDrag[0];
const secondRow = rowsAfterFirstDrag[1];
const firstGrip = firstRow.children.find((node) => String(node.className).split(/\s+/).includes('dsh-qp-grip'));
firstGrip.props.onDragStart({
  dataTransfer: dragDataBack,
  currentTarget: { parentElement: firstRow },
  preventDefault() {},
});
secondRow.props.onDragOver({
  dataTransfer: dragDataBack,
  clientY: 90,
  currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 100 }) },
  preventDefault() {},
});
renderOnce();
check('dragover after midpoint marks after', byClass('dsh-qp-phrase-row')[1].className.includes('is-drop-after'));
secondRow.props.onDrop({ dataTransfer: dragDataBack, preventDefault() {} });
await waitFor(() => savedTexts()[0] === '改完提交并合并 test 分支');
check('drag after target persists order', JSON.stringify(savedTexts()) === JSON.stringify(['改完提交并合并 test 分支', '自己手写的新短语']));
await pump(20);
check('drop hint cleared after drop', byClass('dsh-qp-phrase-row').every((row) => !row.className.includes('is-drop-')));

for (const fn of [...(docListeners.get('keydown') || [])]) fn({ key: 'Escape' });
await pump(30);
check('Escape closes panel', byClass('dsh-qp-panel').length === 0);
check('Escape returns focus to the trigger', focusLog[focusLog.length - 1] === 'dsh-qp-trigger');

// language switch: text from dictionary, no extra state bookkeeping needed
const oldSnapshot = snapshot;
snapshot = Object.freeze({ active: 'en', locales: ['zh', 'en'], revision: 1 });
activeLocale = 'en';
for (const fn of localeListeners) fn();
renderOnce();
check('English trigger text after locale change', textOf(byClass('dsh-qp-trigger')[0]).includes('Phrases'));

// cleanup
for (const d of disposers) { try { d(); } catch {} }
await new Promise((r) => server.close(r));
globalThis.fetch = realFetch;
console.log(failures === 0 ? 'ALL PASS' : `FAILURES: ${failures}`);
if (failures !== 0) process.exitCode = 1;
