/* global clearTimeout, console, fetch, setTimeout, WebSocket */
// THROWAWAY: sends Ctrl+V to the probe through WebView2's DevTools port. Started by the Rust
// test `webview_checks`, with the probe on a private window station. These are DevTools key
// events, not real key presses, so they say nothing about the keyboard when the app opens.
import process from 'node:process';

const port = process.argv[2];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let page;
for (let i = 0; i < 60 && !page; i += 1) {
  const pages = await fetch(`http://127.0.0.1:${port}/json`)
    .then((answer) => answer.json())
    .catch(() => []);
  page = pages.find((one) => one.type === 'page' && one.url.includes('localhost:1422'));
  if (!page) await wait(500);
}
if (!page) throw new Error('WebView2 gave no DevTools page');

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = () => reject(new Error('no DevTools socket'));
});
let last = 0;
const waiting = new Map();
socket.onmessage = ({ data }) => {
  const answer = JSON.parse(data);
  waiting.get(answer.id)?.(answer);
};
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    last += 1;
    const timer = setTimeout(() => reject(new Error(`${method} timed out`)), 15000);
    waiting.set(last, (answer) => {
      clearTimeout(timer);
      if (answer.error) reject(new Error(`${method}: ${answer.error.message}`));
      else resolve(answer.result);
    });
    socket.send(JSON.stringify({ id: last, method, params }));
  });
const run = async (expression) =>
  (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;

for (let i = 0; i < 60; i += 1) {
  if (await run("!!document.getElementById('spike-input')")) break;
  await wait(500);
}
console.log('AGENT', await run('navigator.userAgent'));
await run(`
  window.seen = [];
  if (!window.listening) {
  window.listening = true;
  for (const kind of ['keydown', 'paste']) window.addEventListener(kind, (event) => {
    if (kind === 'keydown' && event.key.toLowerCase() !== 'v') return;
    const one = { kind, trusted: event.isTrusted, target: event.target.id || event.target.localName };
    if (kind === 'paste') {
      one.types = [...event.clipboardData.types];
      one.items = [...event.clipboardData.items].map((item) => item.kind + ':' + item.type);
      one.files = event.clipboardData.files.length;
      one.cancelled = event.defaultPrevented;
    }
    window.seen.push(one);
  }, true); }
  true`);

for (const block of [true, false]) {
  for (const focus of ['nothing', 'spike-button', 'spike-input']) {
    await run(`
      document.getElementById('spike-block').checked = ${block};
      document.getElementById('spike-input').value = '';
      document.activeElement?.blur();
      getSelection().removeAllRanges();
      document.getElementById('${focus}')?.focus();
      window.seen = []; true`);
    const key = { modifiers: 2, key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86 };
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    await wait(1200);
    const result = await run(
      `({ hasFocus: document.hasFocus(), seen: window.seen,
          inserted: document.getElementById('spike-input').value.length })`,
    );
    console.log(JSON.stringify({ block, focus, ...result }));
  }
}
console.log('DONE');
socket.close();
