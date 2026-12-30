// Shared test driver. Always runs with an isolated data directory.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const app = path.resolve(import.meta.dirname, '..'), exe = process.env.IDEB_TEST_EXE || path.join(app, 'target/debug/ideb-recap.exe'), shots = path.join(app, 'shots');
fs.mkdirSync(shots, { recursive: true });
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'idebrecap-e2e-')), port = Number(process.env.IDEB_TEST_PORT || 9417);
let failed = 0;
const check = (name, ok, got) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(got)); };
const wait = ms => new Promise(r => setTimeout(r, ms));

async function start() {
  const child = spawn(exe, ['--background', '--data', data], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` }, stdio: 'inherit' });
  return attach(child);
}
/** Menyambung ke halaman yang sudah berjalan (juga setelah aplikasi memulai ulang dirinya). */
async function attach(child, skip) {
  let page;
  for (let i = 0; i < 160 && !page; i++) {
    await wait(250);
    page = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(p => p.type === 'page' && p.id !== skip)).catch(() => null);
  }
  if (!page) { child?.kill(); throw new Error('no page to drive'); }
  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = {}, errors = [];
  let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) waiting[d.id]?.(d);
    else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text);
  };
  const send = (method, params = {}) => new Promise(ok => { waiting[++n] = ok; ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async e => {
    const r = (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result;
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  await send('Runtime.enable'); await send('Log.enable'); await wait(700);
  const click = async q => {
    const p = await js(`(()=>{const e=document.querySelector(${JSON.stringify(q)}); if(!e) return null; e.scrollIntoView({block:'center'}); const b=e.getBoundingClientRect(); return [b.x+b.width/2,b.y+b.height/2]})()`);
    if (!p) throw new Error('missing ' + q);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: 1 });
    await wait(250);
  };
  const type = async (q, t) => {
    await js(`(()=>{const e=document.querySelector(${JSON.stringify(q)}); e.focus(); e.select()})()`);
    for (const c of t) await send('Input.insertText', { text: c });
    await wait(50);
  };
  const text = q => js(`document.querySelector(${JSON.stringify(q)})?.innerText ?? null`);
  const shot = async name => fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'));
  return { page: page.id, send, js, click, type, text, shot, errors, stop: async () => { ws.close(); child?.kill(); await wait(1200); } };
}


export { app, shots, data, exe, port, start, attach, wait, failed, check };

