// Uji menu Update aplikasi dengan server update lokal (http, hanya build DEBUG: REKAP_TEST_UPDATE_URL).
//   REKAP_TEST_UPDATE_DIR berisi paket bertanda tangan kunci update proyek ini:
//     new.exe + new.exe.sig  -> bundle NSIS versi lebih tinggi (mis. 9.9.0, dibuat `tauri bundle -c {"version":"9.9.0"}`)
//     cur.exe.sig            -> tanda tangan bundle versi sekarang (untuk uji tanda tangan/versi yang tidak cocok)
//     new.version            -> teks versi paket new.exe
// Pemasangan tidak dijalankan (REKAP_TEST_UPDATE_NO_INSTALL=1): uji berhenti setelah unduh + periksa tanda tangan.
import { attach, wait, check, failed, app, port } from './desktop.mjs';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = process.env.REKAP_TEST_UPDATE_DIR;
if (!dir || !fs.existsSync(path.join(dir, 'new.exe'))) { console.log('FAIL REKAP_TEST_UPDATE_DIR belum diisi (lihat kepala file)'); process.exit(1); }
const exe = process.env.REKAP_TEST_DEBUG_EXE || path.join(app, 'target/debug/rekap-slik-ideb.exe');
const NEW = fs.readFileSync(path.join(dir, 'new.version'), 'utf8').trim();
const CUR = JSON.parse(fs.readFileSync(path.join(app, 'tauri.conf.json'), 'utf8')).version;
const pkg = fs.readFileSync(path.join(dir, 'new.exe')), sigNew = fs.readFileSync(path.join(dir, 'new.exe.sig'), 'utf8').trim();
const sigCur = fs.readFileSync(path.join(dir, 'cur.exe.sig'), 'utf8').trim();
const NOTES = 'Catatan uji: menu update baru\n- baris kedua <b>bukan HTML</b>';

let feed = null, served = 0, body = pkg;
const server = http.createServer((req, res) => {
  if (req.url === '/latest.json' && feed) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(feed)); return; }
  if (req.url === '/paket.exe') { served++; res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': body.length }); res.end(body); return; }
  res.writeHead(404); res.end('tidak ada');
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;
const release = (version, signature) => ({ version, notes: NOTES, pub_date: '2026-12-30T08:00:00Z',
  platforms: { 'windows-x86_64': { signature, url: base + '/paket.exe' }, 'windows-x86_64-nsis': { signature, url: base + '/paket.exe' } } });

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'rsim-update-'));
feed = release(NEW, sigNew); // versi baru sudah tersedia saat aplikasi dibuka
const child = spawn(exe, ['--background', '--data', data], { env: { ...process.env, REKAP_TEST_UPDATE_URL: base + '/latest.json', REKAP_TEST_UPDATE_NO_INSTALL: '1',
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` }, stdio: 'inherit' });
let a;
const stateOf = () => a.js("document.querySelector('[data-upd-state]')?.dataset.updState || ''");
const textOf = () => a.js("document.getElementById('updStatus')?.innerText || ''");
async function until(want, ms = 30000) {
  for (let t = 0; t < ms; t += 250) { const s = await stateOf(); if (want.includes(s)) return s; await wait(250); }
  return await stateOf();
}
async function checkNow() { await a.click('[data-upd=check]'); return until(['latest', 'available', 'error']); }
try {
  a = await attach(child);
  // 0. cek otomatis saat mulai (tanpa klik): tanda Update muncul di tombol Pengaturan
  let auto = false;
  for (let t = 0; t < 20000 && !auto; t += 250) { auto = await a.js("!!document.querySelector('.railfoot [data-go=atur] .updBadge')"); if (!auto) await wait(250); }
  check('auto check at start finds update and marks Pengaturan', auto);
  // cek otomatis berikutnya (tiap 6 jam) dimatikan supaya skenario di bawah tidak saling tumpang
  await a.js("localStorage.setItem('autoUpdate','0')");
  await a.click('[data-go=atur]');
  check('update card visible with current version', await a.js(`!!document.getElementById('updateCard') && document.querySelector('#updateCard .hint b').textContent === ${JSON.stringify(CUR)}`), await textOf());
  check('auto check setting shown', await a.js("!!document.querySelector('[data-upd-auto]')"));
  check('about shows product name', (await a.text('.about')).includes('Rekap SLIK & Ideb Management'));

  // 1. sudah versi terbaru
  feed = release(CUR, sigCur);
  check('same version -> sudah versi terbaru', await checkNow() === 'latest' && (await textOf()).includes('sudah versi terbaru'), await textOf());
  check('no badge when up to date', await a.js("!document.querySelector('.railfoot .updBadge')"));

  // 2. versi baru: catatan rilis tampil (sebagai teks), tanda Update di menu, unduh + verifikasi tanda tangan
  feed = release(NEW, sigNew);
  check('newer version -> available', await checkNow() === 'available', await textOf());
  const t2 = await textOf();
  check('shows version and notes', t2.includes(`Versi ${NEW} tersedia`) && t2.includes('Catatan uji: menu update baru') && t2.includes('<b>bukan HTML</b>'), t2);
  check('badge on Pengaturan', await a.js("document.querySelector('.railfoot [data-go=atur] .updBadge')?.textContent === 'Update'"));
  // tangkapan layar kartu update (terang + gelap) untuk diperiksa
  await a.click('[data-mode=light]'); await a.js("document.getElementById('updateCard').scrollIntoView({block:'start'})"); await wait(400); await a.shot('update-terang');
  await a.click('[data-mode=dark]'); await a.js("document.getElementById('updateCard').scrollIntoView({block:'start'})"); await wait(400); await a.shot('update-gelap');
  await a.click('[data-mode=light]');
  await a.click('[data-upd=install]');
  const s2 = await until(['verified', 'error'], 120000);
  check('download + valid signature accepted', s2 === 'verified' && served === 1, [s2, served, await textOf()]);

  // 3. tanda tangan dipalsukan: tanda tangan paket lain
  feed = release(NEW, sigCur);
  await checkNow(); await a.click('[data-upd=install]');
  const s3 = await until(['verified', 'error'], 120000);
  check('foreign signature rejected with clear message', s3 === 'error' && (await textOf()).includes('Tanda tangan paket update tidak cocok'), await textOf());

  // 4. isi paket diubah satu byte, tanda tangan asli
  feed = release(NEW, sigNew); body = Buffer.from(pkg); body[body.length - 100] ^= 0xff;
  await checkNow(); await a.click('[data-upd=install]');
  const s4 = await until(['verified', 'error'], 120000);
  check('tampered package rejected', s4 === 'error' && (await textOf()).includes('Tanda tangan paket update tidak cocok'), await textOf());
  body = pkg;

  // 5. tanda tangan rusak (bukan base64 yang benar)
  feed = release(NEW, 'ini-bukan-tanda-tangan');
  await checkNow(); await a.click('[data-upd=install]');
  const s5 = await until(['verified', 'error'], 60000);
  check('garbage signature rejected', s5 === 'error' && (await textOf()).includes('Tanda tangan paket update tidak cocok'), await textOf());

  // 6. versi yang diumumkan lain dari versi yang ditandatangani (requireSignedVersion)
  const higher = NEW.replace(/\d+$/, n => String(+n + 1));
  feed = release(higher, sigNew);
  await checkNow(); await a.click('[data-upd=install]');
  const s6 = await until(['verified', 'error'], 120000);
  check('signed version mismatch rejected', s6 === 'error' && (await textOf()).includes('tidak sesuai dengan versi'), await textOf());

  // 7. server tidak bisa dihubungi
  feed = null;
  check('feed missing -> clear error', await checkNow() === 'error' && (await textOf()).includes('Info update tidak bisa diambil'), await textOf());

  // 8. pilihan cek otomatis tersimpan
  await a.click('[data-upd-auto]');
  check('auto check can be turned on/off', await a.js("localStorage.getItem('autoUpdate') === '1' && document.querySelector('[data-upd-auto]').checked"));
  await a.click('[data-upd-auto]');
  check('auto check off saved', await a.js("localStorage.getItem('autoUpdate') === '0'"));
  check('no JS errors', a.errors.length === 0, a.errors);
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
finally { await a?.stop(); child.kill(); server.close(); fs.rmSync(data, { recursive: true, force: true }); }
if (failed) process.exitCode = 1;

