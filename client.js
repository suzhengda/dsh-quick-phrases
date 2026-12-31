window.__ModuleLoader__.load({
  id: 'dsh-quick-phrases',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useRef, useState, useSyncExternalStore } = React;

    const STATE_ROUTE = '/quick-phrases/state';
    const SUGGESTIONS_ROUTE = '/quick-phrases/suggestions';
    const PHRASES_ROUTE = '/quick-phrases/phrases';
    const DELETE_ROUTE = '/quick-phrases/phrases/delete';
    const REORDER_ROUTE = '/quick-phrases/phrases/reorder';
    const MAX_PHRASE_LENGTH = 2000;

    const MESSAGES = {
      zh: {
        trigger: '短语',
        dialogLabel: '快捷短语',
        saveCurrent: '存为短语',
        saveCurrentAria: '把当前输入存为短语',
        newPhrasePlaceholder: '输入新短语…',
        newPhraseLabel: '新短语',
        newPhraseSubmit: '添加',
        savedSection: '我的短语',
        suggestedSection: '常用说法',
        empty: '暂无短语',
        loading: '正在读取…',
        mining: '正在整理…',
        remove: '删除',
        add: '保存',
        saved: '已保存',
        removed: '已删除',
        confirmRemove: '再点一次删除',
        confirmRemoveShort: '确认',
        busy: '输入框正忙，请稍后再试',
        loadFailed: '读取失败',
        saveFailed: '保存失败',
        deleteFailed: '删除失败',
        reorderFailed: '排序保存失败',
        tooLong: '短语太长（最多 2000 字）',
      },
      en: {
        trigger: 'Phrases',
        dialogLabel: 'Quick phrases',
        saveCurrent: 'Save phrase',
        saveCurrentAria: 'Save the current input as a phrase',
        newPhrasePlaceholder: 'Type a new phrase…',
        newPhraseLabel: 'New phrase',
        newPhraseSubmit: 'Add',
        savedSection: 'My phrases',
        suggestedSection: 'Frequently used',
        empty: 'No phrases yet',
        loading: 'Loading…',
        mining: 'Scanning history…',
        remove: 'Remove',
        add: 'Save',
        saved: 'Saved',
        removed: 'Removed',
        confirmRemove: 'Click again to remove',
        confirmRemoveShort: 'Confirm',
        busy: 'The composer is busy. Try again in a moment.',
        loadFailed: 'Could not load phrases',
        saveFailed: 'Could not save',
        deleteFailed: 'Could not delete',
        reorderFailed: 'Could not save the new order',
        tooLong: 'That phrase is too long (2000 characters max)',
      },
    };

    const CSS = `
.dsh-qp-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  margin: 0;
  padding: 0 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.dsh-qp-trigger:hover,
.dsh-qp-trigger[aria-expanded="true"] {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  color: var(--dsw-alias-label-primary);
}
.dsh-qp-trigger svg { display: block; flex: none; }
.dsh-qp-panel {
  position: fixed;
  z-index: 1200;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding: 6px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  box-shadow: 0 12px 32px color-mix(in srgb, var(--dsw-alias-label-primary) 16%, transparent);
  font: 400 13px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  text-align: left;
}
.dsh-qp-panel button {
  font-family: inherit;
  -webkit-tap-highlight-color: transparent;
}
.dsh-qp-panel button:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: -2px;
}
.dsh-qp-save-current {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  box-sizing: border-box;
  height: 32px;
  margin: 0;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1;
  text-align: left;
  cursor: pointer;
}
.dsh-qp-save-current:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
}
.dsh-qp-save-current:disabled { opacity: 0.45; cursor: default; }
.dsh-qp-save-current svg { flex: none; color: var(--dsw-alias-brand-primary); }
.dsh-qp-new {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 4px;
}
.dsh-qp-new-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 30px;
  box-sizing: border-box;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
}
.dsh-qp-new-input::placeholder { color: var(--dsw-alias-label-secondary); }
.dsh-qp-new-input:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: -1px;
}
.dsh-qp-new-submit {
  flex: none;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}
.dsh-qp-new-submit:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
}
.dsh-qp-new-submit:disabled { opacity: 0.45; cursor: default; }
.dsh-qp-notice {
  padding: 5px 8px 1px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--dsw-alias-label-secondary);
}
.dsh-qp-notice.is-error { color: var(--dsw-alias-state-error-primary); }
.dsh-qp-scroll {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-height: 0;
  margin-top: 4px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.dsh-qp-section {
  margin: 8px 8px 2px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--dsw-alias-label-secondary);
}
.dsh-qp-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.dsh-qp-row {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border-radius: 8px;
}
.dsh-qp-row:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
}
.dsh-qp-phrase {
  flex: 1 1 auto;
  min-width: 0;
  display: block;
  box-sizing: border-box;
  margin: 0;
  padding: 6px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.45;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.dsh-qp-phrase-text {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
.dsh-qp-grip {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 28px;
  margin-left: 2px;
  color: var(--dsw-alias-label-secondary);
  opacity: 0.55;
  cursor: grab;
  user-select: none;
}
.dsh-qp-grip:hover {
  opacity: 1;
}
.dsh-qp-grip:active {
  cursor: grabbing;
}
.dsh-qp-grip svg {
  pointer-events: none;
}
.dsh-qp-phrase-row.is-drop-before {
  box-shadow: inset 0 2px 0 var(--dsw-alias-brand-primary);
}
.dsh-qp-phrase-row.is-drop-after {
  box-shadow: inset 0 -2px 0 var(--dsw-alias-brand-primary);
}
.dsh-qp-icon-button,
.dsh-qp-add-button {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  margin: 0 4px 0 0;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}
.dsh-qp-icon-button:hover:not(:disabled) {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
}
.dsh-qp-add-button:hover:not(:disabled) {
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);
}
.dsh-qp-icon-button.is-confirming {
  width: auto;
  min-width: 24px;
  padding: 0 6px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}
.dsh-qp-icon-button:disabled,
.dsh-qp-add-button:disabled {
  opacity: 0.4;
  cursor: default;
}
.dsh-qp-muted {
  padding: 8px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary);
}
`;

    async function fetchJson(url, options) {
      const response = await fetch(url, options);
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (!response.ok) {
        throw new Error((data && data.message) || `HTTP ${response.status}`);
      }
      return data;
    }

    function preventBlur(event) {
      event.preventDefault();
    }

    function ariaText(text) {
      const value = String(text);
      return value.length > 64 ? `${value.slice(0, 64)}…` : value;
    }

    function PhrasesIcon() {
      return h('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M2.5 4h11M2.5 8h7M2.5 12h5' }),
      h('path', { d: 'M12 9.5v4M10 11.5h4' }));
    }

    function PlusIcon() {
      return h('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M8 3.5v9M3.5 8h9' }));
    }

    function GripIcon() {
      const dots = [];
      for (const cy of [3.5, 7, 10.5]) {
        for (const cx of [3, 6.5]) {
          dots.push(h('circle', { key: `${cx}-${cy}`, cx, cy, r: 1.15 }));
        }
      }
      return h('svg', {
        width: 12,
        height: 14,
        viewBox: '0 0 10 14',
        fill: 'currentColor',
        'aria-hidden': true,
      }, dots);
    }

    function apply(ctx) {
      const t = ctx.locale.bind('quickPhrases');
      const localeStore = {
        subscribe: (listener) => ctx.locale.subscribe(listener),
        getSnapshot: () => ctx.locale.getLocale(),
      };

      function QuickPhrases(props) {
        const { useInput, inputActions, useDocumentPortal } = props;
        const draft = useInput((state) => state.draft);
        const Portal = useDocumentPortal();
        const triggerRef = useRef(null);
        const panelRef = useRef(null);
        const noticeTimer = useRef(null);
        const focusOnOpenRef = useRef(false);
        const revisionRef = useRef(0);
        const [open, setOpen] = useState(false);
        const [position, setPosition] = useState(null);
        const [phrases, setPhrases] = useState([]);
        const [suggestions, setSuggestions] = useState([]);
        const [loadingPhrases, setLoadingPhrases] = useState(false);
        const [loadingSuggestions, setLoadingSuggestions] = useState(false);
        const [busy, setBusy] = useState(false);
        const [confirmingId, setConfirmingId] = useState(null);
        const [notice, setNotice] = useState(null);
        const [newPhrase, setNewPhrase] = useState('');
        const [dropHint, setDropHint] = useState(null);
        const draggingIdRef = useRef(null);
        const dropTargetRef = useRef(null);

        useSyncExternalStore(localeStore.subscribe, localeStore.getSnapshot);

        useEffect(() => () => {
          if (noticeTimer.current) clearTimeout(noticeTimer.current);
        }, []);

        function flash(text, tone) {
          const kind = tone || 'ok';
          setNotice({ text, tone: kind });
          if (noticeTimer.current) {
            clearTimeout(noticeTimer.current);
            noticeTimer.current = null;
          }
          if (kind !== 'error') {
            noticeTimer.current = setTimeout(() => {
              noticeTimer.current = null;
              setNotice(null);
            }, 2200);
          }
        }

        useEffect(() => {
          if (!open || !focusOnOpenRef.current) return;
          focusOnOpenRef.current = false;
          const panel = panelRef.current;
          if (panel && typeof panel.focus === 'function') panel.focus();
        }, [open]);

        useEffect(() => {
          if (!open) return undefined;
          let alive = true;
          const requestRevision = revisionRef.current;
          setLoadingPhrases(true);
          setLoadingSuggestions(true);
          setSuggestions([]);
          fetchJson(STATE_ROUTE)
            .then((data) => {
              if (alive && revisionRef.current === requestRevision) {
                setPhrases(Array.isArray(data?.phrases) ? data.phrases : []);
              }
            })
            .catch(() => {
              if (alive) flash(t('loadFailed'), 'error');
            })
            .finally(() => {
              if (alive) setLoadingPhrases(false);
            });
          fetchJson(SUGGESTIONS_ROUTE)
            .then((data) => {
              if (alive) setSuggestions(Array.isArray(data?.suggestions) ? data.suggestions : []);
            })
            .catch(() => {
              if (alive) setSuggestions([]);
            })
            .finally(() => {
              if (alive) setLoadingSuggestions(false);
            });
          return () => {
            alive = false;
          };
        }, [open]);

        useEffect(() => {
          if (!open) return undefined;
          const onPointerDown = (event) => {
            if (panelRef.current && panelRef.current.contains(event.target)) return;
            if (triggerRef.current && triggerRef.current.contains(event.target)) return;
            setOpen(false);
          };
          const onKeyDown = (event) => {
            if (event.key !== 'Escape') return;
            setOpen(false);
            setConfirmingId(null);
            if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
              triggerRef.current.focus();
            }
          };
          const onResize = () => setOpen(false);
          document.addEventListener('pointerdown', onPointerDown, true);
          document.addEventListener('keydown', onKeyDown, true);
          window.addEventListener('resize', onResize);
          return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener('resize', onResize);
          };
        }, [open]);

        function togglePanel(event) {
          if (open) {
            setOpen(false);
            setConfirmingId(null);
            resetDrag();
            return;
          }
          const trigger = triggerRef.current;
          if (!trigger) return;
          const rect = trigger.getBoundingClientRect();
          const width = Math.min(340, window.innerWidth - 24);
          const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
          const maxHeight = Math.max(180, Math.min(440, rect.top - 24));
          focusOnOpenRef.current = Boolean(event && event.detail === 0);
          setPosition({
            left,
            bottom: window.innerHeight - rect.top + 8,
            width,
            maxHeight,
          });
          setNotice(null);
          setConfirmingId(null);
          setOpen(true);
        }

        async function savePhrase(text) {
          const clean = text.trim();
          if (clean.length === 0) return false;
          if (clean.length > MAX_PHRASE_LENGTH) {
            flash(t('tooLong'), 'error');
            return false;
          }
          if (busy) return false;
          setBusy(true);
          try {
            const data = await fetchJson(PHRASES_ROUTE, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ text: clean }),
            });
            revisionRef.current += 1;
            setPhrases(Array.isArray(data?.phrases) ? data.phrases : []);
            flash(t('saved'), 'ok');
            return true;
          } catch {
            flash(t('saveFailed'), 'error');
            return false;
          } finally {
            setBusy(false);
          }
        }

        function saveCurrent() {
          const clean = draft.trim();
          if (clean.length === 0) return;
          void savePhrase(clean);
        }

        async function addNewPhrase() {
          const clean = newPhrase.trim();
          if (clean.length === 0 || busy) return;
          if (await savePhrase(clean)) setNewPhrase('');
        }

        async function deletePhrase(id) {
          if (busy) return;
          setBusy(true);
          try {
            const data = await fetchJson(DELETE_ROUTE, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id }),
            });
            revisionRef.current += 1;
            setPhrases(Array.isArray(data?.phrases) ? data.phrases : []);
            flash(t('removed'), 'ok');
          } catch {
            flash(t('deleteFailed'), 'error');
          } finally {
            setBusy(false);
          }
        }

        async function persistPhraseOrder(ids) {
          if (busy) return;
          setBusy(true);
          try {
            const data = await fetchJson(REORDER_ROUTE, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ ids }),
            });
            revisionRef.current += 1;
            setPhrases(Array.isArray(data?.phrases) ? data.phrases : []);
          } catch {
            flash(t('reorderFailed'), 'error');
          } finally {
            setBusy(false);
          }
        }

        function resetDrag() {
          draggingIdRef.current = null;
          dropTargetRef.current = null;
          setDropHint(null);
        }

        function handleDragStart(event, phraseId) {
          if (busy) {
            event.preventDefault();
            return;
          }
          draggingIdRef.current = phraseId;
          dropTargetRef.current = null;
          setDropHint(null);
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', phraseId);
            const row = event.currentTarget && event.currentTarget.parentElement;
            if (row && typeof event.dataTransfer.setDragImage === 'function') {
              event.dataTransfer.setDragImage(row, 16, 16);
            }
          }
        }

        function handleDragOver(event, phraseId) {
          if (!draggingIdRef.current || draggingIdRef.current === phraseId || busy) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
          const rect = event.currentTarget && typeof event.currentTarget.getBoundingClientRect === 'function'
            ? event.currentTarget.getBoundingClientRect()
            : null;
          const after = Boolean(rect) && event.clientY > rect.top + rect.height / 2;
          const previous = dropTargetRef.current;
          if (!previous || previous.id !== phraseId || previous.after !== after) {
            const next = { id: phraseId, after };
            dropTargetRef.current = next;
            setDropHint(next);
          }
        }

        function handleDrop(event, phraseId) {
          event.preventDefault();
          const draggedId = draggingIdRef.current;
          const target = dropTargetRef.current || { id: phraseId, after: false };
          resetDrag();
          if (!draggedId || busy || draggedId === target.id) return;
          const dragged = phrases.find((phrase) => phrase.id === draggedId);
          if (!dragged) return;
          const rest = phrases.filter((phrase) => phrase.id !== draggedId);
          const targetIndex = rest.findIndex((phrase) => phrase.id === target.id);
          if (targetIndex < 0) return;
          const insertIndex = targetIndex + (target.after ? 1 : 0);
          const next = [...rest.slice(0, insertIndex), dragged, ...rest.slice(insertIndex)];
          if (next.every((phrase, index) => phrase.id === phrases[index].id)) return;
          void persistPhraseOrder(next.map((phrase) => phrase.id));
        }

        function insertPhrase(text) {
          if (!inputActions) {
            flash(t('busy'), 'error');
            return;
          }
          try {
            const span = inputActions.captureInsertion();
            if (!inputActions.insertText(text, span)) {
              flash(t('busy'), 'error');
              return;
            }
            inputActions.persistDraft();
            setConfirmingId(null);
            setOpen(false);
          } catch {
            flash(t('busy'), 'error');
          }
        }

        const visibleSuggestions = suggestions.filter(
          (item) => !phrases.some((phrase) => phrase.text === item.text),
        );
        const empty = !loadingPhrases && !loadingSuggestions
          && phrases.length === 0 && visibleSuggestions.length === 0;

        return h(React.Fragment, null,
          h('style', null, CSS),
          h('button', {
            ref: triggerRef,
            type: 'button',
            className: 'dsh-qp-trigger',
            'aria-haspopup': 'dialog',
            'aria-expanded': open ? 'true' : 'false',
            'aria-controls': open ? 'dsh-quick-phrases-panel' : undefined,
            'aria-label': t('dialogLabel'),
            onMouseDown: preventBlur,
            onClick: togglePanel,
          }, h(PhrasesIcon), h('span', null, t('trigger'))),
          open && position
            ? h(Portal, null,
              h('div', {
                ref: panelRef,
                id: 'dsh-quick-phrases-panel',
                className: 'dsh-qp-panel',
                role: 'dialog',
                'aria-label': t('dialogLabel'),
                tabIndex: -1,
                style: {
                  left: `${position.left}px`,
                  bottom: `${position.bottom}px`,
                  width: `${position.width}px`,
                  maxHeight: `${position.maxHeight}px`,
                },
              },
              h('button', {
                type: 'button',
                className: 'dsh-qp-save-current',
                disabled: busy || draft.trim().length === 0,
                'aria-label': t('saveCurrentAria'),
                onMouseDown: preventBlur,
                onClick: saveCurrent,
              }, h(PlusIcon), h('span', null, t('saveCurrent'))),
              h('form', {
                className: 'dsh-qp-new',
                onSubmit: (event) => {
                  event.preventDefault();
                  void addNewPhrase();
                },
              },
              h('input', {
                type: 'text',
                className: 'dsh-qp-new-input',
                value: newPhrase,
                placeholder: t('newPhrasePlaceholder'),
                'aria-label': t('newPhraseLabel'),
                maxLength: MAX_PHRASE_LENGTH,
                disabled: busy,
                onChange: (event) => setNewPhrase(event.target.value),
              }),
              h('button', {
                type: 'submit',
                className: 'dsh-qp-new-submit',
                disabled: busy || newPhrase.trim().length === 0,
              }, t('newPhraseSubmit'))),
              notice
                ? h('div', {
                  className: notice.tone === 'error' ? 'dsh-qp-notice is-error' : 'dsh-qp-notice',
                  role: notice.tone === 'error' ? 'alert' : 'status',
                }, notice.text)
                : null,
              h('div', { className: 'dsh-qp-scroll' },
                loadingPhrases ? h('div', { className: 'dsh-qp-muted' }, t('loading')) : null,
                phrases.length > 0
                  ? h('div', { className: 'dsh-qp-section' }, t('savedSection'))
                  : null,
                phrases.length > 0
                  ? h('ul', { className: 'dsh-qp-list' }, phrases.map((phrase) => {
                    const dropClass = dropHint && dropHint.id === phrase.id
                      ? (dropHint.after ? ' is-drop-after' : ' is-drop-before')
                      : '';
                    return h('li', {
                      key: phrase.id,
                      className: `dsh-qp-row dsh-qp-phrase-row${dropClass}`,
                      'data-phrase-id': phrase.id,
                      onDragOver: (event) => handleDragOver(event, phrase.id),
                      onDrop: (event) => handleDrop(event, phrase.id),
                    },
                    h('span', {
                      className: 'dsh-qp-grip',
                      draggable: !busy,
                      'aria-hidden': 'true',
                      onDragStart: (event) => handleDragStart(event, phrase.id),
                      onDragEnd: resetDrag,
                    }, h(GripIcon)),
                    h('button', {
                      type: 'button',
                      className: 'dsh-qp-phrase',
                      onMouseDown: preventBlur,
                      onClick: () => insertPhrase(phrase.text),
                    }, h('span', { className: 'dsh-qp-phrase-text' }, phrase.text)),
                    (() => {
                      const confirming = confirmingId === phrase.id;
                      return h('button', {
                        type: 'button',
                        className: confirming
                          ? 'dsh-qp-icon-button is-confirming'
                          : 'dsh-qp-icon-button',
                        'aria-label': confirming
                          ? t('confirmRemove')
                          : `${t('remove')}: ${ariaText(phrase.text)}`,
                        disabled: busy,
                        onMouseDown: preventBlur,
                        onBlur: () => { if (confirming) setConfirmingId(null); },
                        onClick: () => {
                          if (!confirming) {
                            setConfirmingId(phrase.id);
                            return;
                          }
                          setConfirmingId(null);
                          void deletePhrase(phrase.id);
                        },
                      }, confirming ? t('confirmRemoveShort') : '×');
                    })());
                  }))
                  : null,
                loadingSuggestions ? h('div', { className: 'dsh-qp-muted' }, t('mining')) : null,
                visibleSuggestions.length > 0
                  ? h('div', { className: 'dsh-qp-section' }, t('suggestedSection'))
                  : null,
                visibleSuggestions.length > 0
                  ? h('ul', { className: 'dsh-qp-list' }, visibleSuggestions.map((item) => h('li', {
                    key: item.text,
                    className: 'dsh-qp-row',
                  },
                  h('button', {
                    type: 'button',
                    className: 'dsh-qp-phrase',
                    onMouseDown: preventBlur,
                    onClick: () => insertPhrase(item.text),
                  }, h('span', { className: 'dsh-qp-phrase-text' }, item.text)),
                  h('button', {
                    type: 'button',
                    className: 'dsh-qp-add-button',
                    'aria-label': `${t('add')}: ${ariaText(item.text)}`,
                    disabled: busy,
                    onMouseDown: preventBlur,
                    onClick: () => { void savePhrase(item.text); },
                  }, '+')))
                  )
                  : null,
                empty ? h('div', { className: 'dsh-qp-muted' }, t('empty')) : null))
            )
            : null,
        );
      }

      ctx.effect(() => {
        const disposeZh = ctx.locale.register('quickPhrases', 'zh', MESSAGES.zh);
        const disposeEn = ctx.locale.register('quickPhrases', 'en', MESSAGES.en);
        return () => {
          disposeZh();
          disposeEn();
        };
      }, 'quick-phrases: locale dictionaries');

      ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
        name: 'conversation.input.left',
        id: 'quick-phrases',
        order: 10,
      }, QuickPhrases));
    }

    return {
      inject: ['slots', 'locale'],
      apply,
    };
  },
});
