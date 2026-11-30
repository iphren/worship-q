/**
 * THROWAWAY: the M0 spike of docs/media-paste-task-breakdown.md. Never merged.
 *
 * A green panel logs paste events and what the native core finds. Clipboard text and image
 * contents are never logged. A focused field's text is compared before and after a paste,
 * and only whether it changed is logged. With `VITE_PASTE_AUTO=1` it tries every case itself
 * on macOS and never reads the clipboard natively.
 */
import { invoke } from '@tauri-apps/api/core';

const AUTO = import.meta.env.VITE_PASTE_AUTO === '1';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const describe = (node: EventTarget | null): string =>
  node instanceof HTMLElement
    ? node.tagName.toLowerCase() + (node.id ? `#${node.id}` : '')
    : node instanceof Text
      ? 'text node'
      : node === document
        ? 'document'
        : String(node);

/**
 * The proposed rule for C2: copied files, with no text beside them. The page must decide
 * this during the event, before the native core can say what the paths are.
 */
export const isFilePaste = (types: readonly string[]): boolean =>
  types.includes('Files') && !types.includes('text/plain') && !types.includes('text/html');

/** The text of the field a paste goes to, or null when it is not going to one. */
const fieldText = (node: EventTarget | null): string | null => {
  if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) return node.value;
  const element = node instanceof Text ? node.parentElement : node;
  return element instanceof HTMLElement && element.isContentEditable ? element.innerText : null;
};

export function startPasteSpike(): void {
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;right:8px;bottom:8px;width:430px;max-height:60vh;overflow:auto;z-index:9999;' +
    'background:#052e16;color:#bbf7d0;border:1px solid #16a34a;padding:8px;font:11px monospace';
  panel.innerHTML =
    '<b>Paste spike v3</b><br>' +
    '<label><input type="checkbox" id="spike-block" checked> block file names</label> ' +
    '<label><input type="checkbox" id="spike-before"> cancel beforepaste</label> ' +
    '<label><input type="checkbox" id="spike-delay"> read 6 s after the paste</label><br>' +
    '<button id="spike-button" style="border:1px solid">a button to focus</button> ' +
    '<button id="spike-read" style="border:1px solid">read without a paste</button><br>' +
    '<input id="spike-input" placeholder="a text field" style="background:#000;width:100%">' +
    '<div id="spike-file"></div><pre id="spike-out" style="white-space:pre-wrap"></pre>';
  document.body.append(panel);
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const block = el<HTMLInputElement>('spike-block');
  const before = el<HTMLInputElement>('spike-before');
  const delay = el<HTMLInputElement>('spike-delay');

  const log = (kind: string, data: unknown) => {
    const line = `${new Date().toISOString().slice(11, 23)} ${kind} ${JSON.stringify(data)}`;
    el('spike-out').prepend(`${line}\n\n`);
    void invoke<string>('spike_log', { line }).then((path) => {
      el('spike-file').textContent = `Log: ${path}`;
    });
  };

  const readNative = async (why: string) => {
    const started = performance.now();
    try {
      const report = await invoke('spike_read_clipboard');
      log('native', { why, roundTripMs: Math.round(performance.now() - started), report });
    } catch (error) {
      log('native-error', { why, error: String(error) });
    }
  };

  let pastes: object[] = [];
  let beforePastes = 0;
  let keys = 0;
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key.toLowerCase() !== 'v' || !(event.metaKey || event.ctrlKey)) return;
      keys += 1;
      if (!AUTO) log('keydown', { trusted: event.isTrusted, target: describe(event.target) });
    },
    true,
  );
  document.addEventListener(
    'beforepaste',
    (event) => {
      beforePastes += 1;
      if (before.checked) event.preventDefault();
    },
    true,
  );
  document.addEventListener(
    'paste',
    (event) => {
      const data = event.clipboardData;
      const seen = {
        trusted: event.isTrusted,
        target: describe(event.target),
        active: describe(document.activeElement),
        types: [...(data?.types ?? [])],
        items: [...(data?.items ?? [])].map((item) => `${item.kind}:${item.type}`),
        files: data?.files.length ?? 0,
      };
      pastes.push(seen);
      if (AUTO) {
        event.preventDefault();
        return;
      }
      const filePaste = isFilePaste(seen.types);
      const blocked = block.checked && filePaste;
      const target = event.composedPath()[0] ?? event.target;
      const textBefore = fieldText(target);
      if (blocked) event.preventDefault();
      log('paste', { beforepasteCancelled: before.checked, filePaste, blocked, ...seen });
      if (textBefore !== null) {
        // Late enough for the webview to have inserted anything it is going to.
        setTimeout(() => {
          log('field', { blocked, filePaste, textChanged: fieldText(target) !== textBefore });
        }, 300);
      }
      if (delay.checked) setTimeout(() => void readNative('6 s after paste'), 6000);
      else void readNative('during paste');
    },
    true,
  );

  // Keeps the focus where it is, so the tick boxes do not change the case being tried.
  for (const box of [block, before, delay]) {
    box.parentElement!.addEventListener('mousedown', (event) => event.preventDefault());
  }
  el('spike-read').addEventListener('click', () => void readNative('button, no paste'));
  log('start', { version: 3, auto: AUTO, agent: navigator.userAgent, scale: devicePixelRatio });

  if (AUTO) void runAll();

  async function runAll() {
    await wait(5000);
    const focusCases: Record<string, () => void> = {
      nothing: () => {
        (document.activeElement as HTMLElement | null)?.blur();
        getSelection()?.removeAllRanges();
      },
      'nothing, page text selected': () => {
        (document.activeElement as HTMLElement | null)?.blur();
        const text = document.querySelector('#root h1, #root h2, #root button');
        if (text) getSelection()?.selectAllChildren(text);
      },
      button: () => el('spike-button').focus(),
      'text field': () => el('spike-input').focus(),
    };
    // Cold: the webview has not been given the keyboard since launch. Warm: it has, as after
    // any click or focused field. Both are tried with and without cancelling beforepaste, and
    // in both orders, so neither can be mistaken for the other.
    const nothing = ['nothing', 'nothing, page text selected'];
    const runs: { phase: string; cancel: boolean; names: string[] }[] = [
      { phase: 'cold', cancel: true, names: nothing },
      { phase: 'cold', cancel: false, names: nothing },
      { phase: 'warm', cancel: false, names: Object.keys(focusCases) },
      { phase: 'warm', cancel: true, names: Object.keys(focusCases) },
      { phase: 'warm again', cancel: false, names: nothing },
    ];
    for (const { phase, cancel, names } of runs) {
      before.checked = cancel;
      if (phase !== 'cold') {
        el('spike-input').focus();
        await wait(300);
      }
      for (const name of names) {
        for (const how of ['key', 'menu']) {
          focusCases[name]!();
          await wait(150);
          pastes = [];
          beforePastes = 0;
          keys = 0;
          const windowFocused = document.hasFocus();
          const sent = await invoke('spike_paste', { how }).catch((e: unknown) => `error: ${e}`);
          await wait(600);
          log('auto', {
            phase,
            cancelBeforepaste: cancel,
            focus: name,
            how,
            sent,
            windowFocused,
            keydowns: keys,
            beforepastes: beforePastes,
            pastes: pastes.map((paste) => {
              // Only whether there was anything: what the developer has copied is not logged.
              const { trusted, target, active } = paste as Record<string, unknown>;
              return { trusted, target, active };
            }),
          });
        }
      }
    }
    log('auto-done', {});
  }
}
