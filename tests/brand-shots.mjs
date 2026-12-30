// Tangkapan layar tampilan memakai data contoh (folder data terpisah).
import { start, wait, check, failed } from './desktop.mjs';
const a = await start();
const shot = async n => { await wait(400); await a.shot('brand-' + n); };
try {
  await a.js("localStorage.setItem('theme','light'); document.documentElement.classList.remove('dark')");
  await shot('kosong');
  await a.click('[data-go=atur]'); await a.click('[data-do=sample]');
  await a.click('[data-id="CONTOH/001/2026"]'); await shot('ringkasan');
  await a.click('[data-tab=analisis]'); await shot('analisis');
  await a.click('[data-go=rekap]'); await shot('rekap');
  await a.click('[data-go=pengajuan]'); await shot('pengajuan');
  await a.click('[data-go=atur]'); await shot('atur');
  await a.click('[data-id="CONTOH/001/2026"]'); await a.click('[data-do=pdf]'); await wait(1200); await shot('laporan');
  await a.js("document.querySelector('#reports').close()");
  await a.click('[data-mode=dark]'); await shot('gelap');
  await a.click('[data-mode=light]');
  const font = await a.js("document.fonts.check('14px Geist') && getComputedStyle(document.body).fontFamily");
  check('font Geist', String(font).startsWith('Geist'), font);
  check('tanpa error JS', a.errors.length === 0, a.errors);
} finally { await a.stop(); }
process.exit(failed ? 1 : 0);
