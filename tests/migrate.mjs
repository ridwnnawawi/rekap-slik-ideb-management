// Uji pindahan data: (1) data iDeb Recap (versi publik lama, folder id.idebrecap.app) disalin sekali ke folder data
// produk gabungan bila folder baru masih kosong; (2) pengaturan kantor lama tanpa `accent` (sebelum 1.4) = hijau.
import { attach, wait, check, failed, exe, port } from './desktop.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rsim-pindah-'));
const brand = a => a.js("getComputedStyle(document.documentElement).getPropertyValue('--brand').trim().toUpperCase()");
async function run(data, body) {
  const child = spawn(exe, ['--background', '--data', data], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` }, stdio: 'inherit' });
  const a = await attach(child);
  try { await body(a); check('no JS errors', a.errors.length === 0, a.errors); }
  finally { await a.stop(); }
}
try {
  // 1. folder data publik lama di sebelah folder data baru
  const old = path.join(root, 'id.idebrecap.app'), baru = path.join(root, 'id.baru');
  fs.mkdirSync(path.join(old, 'ktp'), { recursive: true });
  fs.writeFileSync(path.join(old, 'library.json'), JSON.stringify({ reports: [], settings: { org: 'Kantor Publik Uji', accent: 'ungu', institution: 'Kantor Publik Uji', analyst: 'Analis Uji', max_dsr: 35, max_kol_now: 1, max_kol_history: 2 } }));
  fs.writeFileSync(path.join(old, 'pengajuan.json'), '{"revision":0,"entries":[]}');
  fs.writeFileSync(path.join(old, 'ktp', 'contoh.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await run(baru, async a => {
    check('public data adopted: office name', (await a.text('#office')) === 'Kantor Publik Uji', await a.text('#office'));
    await a.js("document.documentElement.classList.remove('dark')"); await a.click('[data-mode=light]');
    check('public data adopted: accent ungu kept', await brand(a) === '#6941C6', await brand(a));
    await a.click('[data-go=atur]');
    check('analyst setting carried over', await a.js("document.querySelector('[data-set=analyst]').value") === 'Analis Uji');
  });
  check('marker + files copied', ['pindahan-ideb-recap.txt', 'library.json', 'pengajuan.json', path.join('ktp', 'contoh.png')].every(f => fs.existsSync(path.join(baru, f))));
  check('old folder left intact', fs.existsSync(path.join(old, 'library.json')));
  // tidak disalin lagi walau library.json baru dihapus
  fs.rmSync(path.join(baru, 'library.json'));
  await run(baru, async a => { check('adopt runs only once', await a.js("document.getElementById('office').hidden")); });
  check('not copied again', !fs.existsSync(path.join(baru, 'library.json')) || !JSON.parse(fs.readFileSync(path.join(baru, 'library.json'), 'utf8')).settings?.org);

  // 2. pengaturan kantor lama (sebelum 1.4) tanpa accent -> hijau; folder kosong baru -> biru
  const lama = path.join(root, 'kantor-lama');
  fs.mkdirSync(lama);
  fs.writeFileSync(path.join(lama, 'library.json'), JSON.stringify({ reports: [], settings: { institution: 'Kantor Lama Uji', analyst: '', max_dsr: 40, max_kol_now: 1, max_kol_history: 2 } }));
  await run(lama, async a => {
    await a.click('[data-mode=light]');
    check('pre-1.4 office settings -> hijau', await brand(a) === '#006853', await brand(a));
    check('pre-1.4 institution -> office name', (await a.text('#office')) === 'Kantor Lama Uji');
  });
  const lone = fs.mkdtempSync(path.join(os.tmpdir(), 'rsim-kosong-'));
  await run(path.join(lone, 'data'), async a => {
    await a.click('[data-mode=light]');
    check('new install -> biru', await brand(a) === '#1D5B9E', await brand(a));
  });
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
finally { fs.rmSync(root, { recursive: true, force: true }); for (const d of fs.readdirSync(os.tmpdir()).filter(d => d.startsWith('rsim-kosong-'))) fs.rmSync(path.join(os.tmpdir(), d), { recursive: true, force: true }); }
if (failed) process.exitCode = 1;
