// Uji alur iDeb dengan database: marketing -> SPV -> petugas -> marketing.
// Jalankan dengan build debug + REKAP_TEST_ADMIN_CONN=1: SQL uji lokal hanya membuka port DAC (khusus sysadmin),
// jadi PC uji tetap memakai login Windows; hak login khusus aplikasi diuji lewat EXECUTE AS LOGIN.
process.env.REKAP_TEST_ADMIN_CONN = '1';
// Butuh SQL Server uji lewat TCP. REKAP_TEST_SQL="127.0.0.1,64131" (default), database sementara HSB_SlikTest dihapus di akhir.
import { data, start, attach, wait, failed, check } from './desktop.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SERVER = process.env.REKAP_TEST_SQL || '127.0.0.1,64131', DB = 'HSB_SlikTest';
// REKAP_TEST_SQLCMD: server untuk sqlcmd (pemeriksaan isi tabel), default instance uji lokal.
const SQLCMD = process.env.REKAP_TEST_SQLCMD || 'lpc:.\\SQLTEST';
const sql = q => execFileSync('sqlcmd', ['-S', SQLCMD, '-E', '-b', '-h', '-1', '-y', '8000', '-Q', 'set nocount on;' + q], { encoding: 'utf8' }).trim();
const drop = () => {
  sql(`IF DB_ID('${DB}') IS NOT NULL BEGIN ALTER DATABASE ${DB} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${DB}; END`);
  // login khusus aplikasi yang dibuat uji ini (slik_<nama PC>)
  if (/^slik_[a-z0-9_]+$/.test(appLogin)) sql(`IF SUSER_ID(N'${appLogin}') IS NOT NULL DROP LOGIN [${appLogin}]`);
};
let appLogin = '';
// Menjalankan perintah sebagai login aplikasi (hak rendah) di database uji. Hasil: teks keluaran, atau 'ERR <pesan>'.
const asApp = q => {
  // lewat file -i: tanda kutip ganda di JSON tidak aman sebagai argumen baris perintah Windows
  const f = path.join(data, 'as-app.sql');
  fs.writeFileSync(f, `SET NOCOUNT ON; USE ${DB}; EXECUTE AS LOGIN = N'${appLogin}'; ${q}; REVERT;`);
  try { return execFileSync('sqlcmd', ['-S', SQLCMD, '-E', '-b', '-h', '-1', '-y', '8000', '-i', f], { encoding: 'utf8' }).trim(); }
  catch (e) { return 'ERR ' + String(e.stdout || '') + String(e.stderr || ''); }
};
const tokenOf = u => sql(`SELECT TOP 1 token FROM ${DB}.dbo.slik_sesi WHERE login = N'${u}' ORDER BY dibuat DESC`);
const killAll = () => { try { execFileSync('taskkill', ['/F', '/IM', 'rekap-slik-ideb.exe'], { stdio: 'ignore' }); } catch {} };
let a;
const count = q => a.js(`document.querySelectorAll(${JSON.stringify(q)}).length`);
const val = (q, v) => a.js(`(()=>{const e=document.querySelector(${JSON.stringify(q)}); e.value=${JSON.stringify(v)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
const invoke = (cmd, args) => a.js(`window.__TAURI__.core.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args || {})}).then(x=>JSON.stringify(x ?? null), e=>'ERR '+e)`);
// KTP rekaan (bukan data asli) digambar di kanvas halaman, disimpan sebagai PNG kecil.
const fakeKtp = (nik, nama) => a.js(`(()=>{const c=document.createElement('canvas');c.width=640;c.height=404;const g=c.getContext('2d');g.fillStyle='#cfe6f5';g.fillRect(0,0,640,404);g.fillStyle='#123';g.font='bold 24px sans-serif';g.fillText('PROVINSI CONTOH',210,40);g.font='bold 26px monospace';g.fillText('NIK : ${nik}',30,110);g.font='21px sans-serif';g.fillText('Nama : ${nama}',30,160);g.fillText('Tempat/Tgl Lahir : SUKOHARJO, 01-01-1990',30,200);g.fillStyle='#c00';g.font='bold 22px sans-serif';g.fillText('CONTOH UJI - BUKAN KTP ASLI',30,370);return c.toDataURL('image/png').split(',')[1]})()`);
const setFile = async (q, file) => {
  const root = (await a.send('DOM.getDocument', { depth: 0 })).result.root.nodeId;
  const node = (await a.send('DOM.querySelector', { nodeId: root, selector: q })).result.nodeId;
  if (!node) throw new Error('missing ' + q);
  await a.send('DOM.setFileInputFiles', { nodeId: node, files: [file] }); await wait(1200);
};
const ktpBytes = id => a.js(`window.__TAURI__.core.invoke('ktp_get', { id: ${JSON.stringify(id)} }).then(b => 'BYTES ' + b.byteLength, e => 'ERR ' + e)`);
const until = async (fn, ms = 20000) => { for (let t = 0; t < ms; t += 200) { if (await fn()) return true; await wait(200); } return false; };
async function login(user, pass, newPass) {
  await until(() => a.js("!!document.querySelector('#loginForm')"));
  await val('#loginForm [name=login]', user); await val('#loginForm [name=sandi]', pass);
  await a.click('#loginForm [type=submit]');
  if (newPass) {
    await until(() => a.js("!!document.querySelector('#passForm')"));
    await val('#passForm [name=old]', pass); await val('#passForm [name=new]', newPass); await val('#passForm [name=again]', newPass);
    await a.click('#passForm [type=submit]');
  }
  await until(() => a.js("!!document.querySelector('#app:not(.gate) #menu button') && !document.querySelector('#passForm')"));
  await wait(400);
}
async function logout() { await a.click('#logout'); await until(() => a.js("!!document.querySelector('#loginForm')")); }
async function addUser(u) {
  await until(() => a.js("!!document.querySelector('[data-akses=newUser]') && !document.querySelector('#aksesDialog').open"));
  await a.click('[data-akses=newUser]');
  await val('#aksesForm [name=login]', u.login); await val('#aksesForm [name=nama]', u.nama); await val('#aksesForm [name=peran]', u.peran);
  if (u.ao) await val('#aksesForm [name=ao]', u.ao);
  if (u.spv) await val('#aksesForm [name=spv]', u.spv);
  await val('#aksesForm [name=sandi]', u.sandi);
  await a.click('[data-akses=saveUser]');
  if (!await until(async () => !(await a.js("document.querySelector('#aksesDialog').open")), 8000)) throw new Error('tambah pengguna ' + u.login + ': ' + await a.text('#aksesError'));
}
try {
  killAll(); drop();
  a = await start();
  // 1. Admin menghubungkan komputer ke database dan menyiapkannya.
  await a.click('[data-go=atur]');
  await a.click('[data-akses=conn]');
  await until(() => a.js("!!document.querySelector('#aksesForm [name=server]')"));
  await val('#aksesForm [name=server]', SERVER); await val('#aksesForm [name=database]', DB); await val('#aksesForm [name=auth]', 'win');
  await a.click('[data-akses=test]');
  await until(() => a.js("!document.querySelector('#probe').hidden && !/Menghubungi/.test(document.querySelector('#probe').textContent)"), 20000);
  check('cek koneksi: database belum ada, tombol siapkan muncul', await a.js("!document.querySelector('[data-akses=prepare]').hidden && !document.querySelector('#firstAdmin').hidden"), await a.text('#probe'));
  await val('#aksesForm [name=a_login]', 'admin'); await val('#aksesForm [name=a_nama]', 'Admin Uji'); await val('#aksesForm [name=a_pass]', 'Rahasia123');
  await a.shot('db-koneksi');
  const old = a.page;
  await a.click('[data-akses=prepare]');
  await wait(4000);
  a = await attach(null, old);
  check('database dibuat dan aplikasi mulai ulang ke layar masuk', await until(() => a.js("!!document.querySelector('#loginForm')")) && sql(`SELECT COUNT(*) FROM ${DB}.dbo.slik_pengguna`) === '1');
  const saved = JSON.parse(fs.readFileSync(path.join(data, 'koneksi.json'), 'utf8'));
  appLogin = sql(`SELECT TOP 1 name FROM sys.server_principals WHERE name LIKE 'slik[_]%'`);
  check('koneksi tersimpan tanpa sandi teks', !JSON.stringify(saved).includes('Rahasia'));
  check('login khusus komputer dibuat, anggota slik_app_role, bukan db_owner', /^slik_[a-z0-9_]+$/.test(appLogin)
    && sql(`USE ${DB}; SELECT CAST(IS_ROLEMEMBER('slik_app_role', N'${appLogin}') AS varchar) + CAST(IS_ROLEMEMBER('db_owner', N'${appLogin}') AS varchar)`).split('\n').pop().trim() === '10', appLogin);
  check('login aplikasi tidak bisa membaca tabel langsung', /permission was denied/i.test(asApp('SELECT COUNT(*) FROM dbo.slik_pengguna')));
  check('login aplikasi tidak bisa menulis log langsung', /permission was denied/i.test(asApp("INSERT dbo.slik_log(login, pc, aksi, rincian) VALUES ('x','x','x','x')")));
  check('prosedur menolak token palsu', /Sesi berakhir/.test(asApp("EXEC api.pengajuan_daftar '00000000-0000-0000-0000-000000000000'")));
  await a.shot('db-masuk');

  // 2. Salah sandi, lalu admin masuk dan membuat pengguna.
  await val('#loginForm [name=login]', 'admin'); await val('#loginForm [name=sandi]', 'salah123'); await a.click('#loginForm [type=submit]'); await wait(800);
  const wrongMsg = await a.text('#loginForm .wrong');
  check('sandi salah ditolak', wrongMsg.includes('salah'));
  await val('#loginForm [name=login]', 'tidakada'); await val('#loginForm [name=sandi]', 'salah123'); await a.click('#loginForm [type=submit]'); await wait(800);
  check('nama pengguna tidak dikenal: pesan sama (tidak bisa ditebak)', (await a.text('#loginForm .wrong')) === wrongMsg, await a.text('#loginForm .wrong'));
  await login('admin', 'Rahasia123');
  check('admin: menu pengguna dan log', await count('#menu [data-go=pengguna]') === 1 && await count('#menu [data-go=log]') === 1);
  await a.click('#menu [data-go=pengguna]');
  if (!await until(() => a.js("!!document.querySelector('[data-akses=newUser]')"))) console.log('DEBUG users_list', await invoke('users_list'), await a.text('#toast'));
  await addUser({ login: 'spv1', nama: 'SPV Uji', peran: 'spv', sandi: 'Awal12345' });
  await addUser({ login: 'agung', nama: 'Agung Marketing', peran: 'marketing', ao: 'AGUNG', spv: 'spv1', sandi: 'Awal12345' });
  await addUser({ login: 'hairul', nama: 'Hairul Marketing', peran: 'marketing', ao: 'HAIRUL', spv: 'spv1', sandi: 'Awal12345' });
  await addUser({ login: 'ideb1', nama: 'Petugas iDeb', peran: 'petugas', sandi: 'Awal12345' });
  await wait(500);
  check('4 pengguna dibuat', sql(`SELECT COUNT(*) FROM ${DB}.dbo.slik_pengguna`) === '5');
  await a.shot('db-pengguna');
  await logout();

  // 3. Marketing mengajukan dua nasabah.
  await login('agung', 'Awal12345', 'Agung12345');
  check('marketing: menu beranda dan pengajuan saya saja', await count('#menu button') === 2 && await count('#open:not([hidden])') === 0);
  await a.click('.home [data-work=new]');
  await val('#reqForm [name=identity]', '0000000000000077'); await val('#reqForm [name=name]', 'Budi Uji'); await val('#reqForm [name=city]', 'Sukoharjo');
  await a.click('#requestDialog [data-work=addLine]');
  await a.type('.reqLine:last-child [name=identity]', '0000000000000088'); await a.type('.reqLine:last-child [name=name]', 'Siti Uji');
  await val('#reqForm [name=purpose]', 'Pembiayaan modal kerja 100 juta');
  await a.click('#requestDialog [data-work=submitMine]'); await wait(500);
  check('marketing: kirim tanpa KTP ditolak dengan nama nasabah', (await a.text('#reqError')).includes('Lampirkan KTP BUDI UJI'), await a.text('#reqError'));
  const k1 = path.join(data, 'ktp-budi.png'), k2 = path.join(data, 'ktp-siti.png');
  fs.writeFileSync(k1, Buffer.from(await fakeKtp('0000000000000077', 'BUDI UJI'), 'base64'));
  fs.writeFileSync(k2, Buffer.from(await fakeKtp('0000000000000088', 'SITI UJI'), 'base64'));
  await setFile('.reqLine:first-child [data-ktp-file]', k1);
  await a.click('#requestDialog [data-work=submitMine]'); await wait(500);
  check('marketing: KTP wajib di setiap baris', (await a.text('#reqError')).includes('Lampirkan KTP SITI UJI'), await a.text('#reqError'));
  await setFile('.reqLine:last-child [data-ktp-file]', k2);
  check('marketing: dua KTP terlampir dengan gambar kecil', await count('.reqLine .ktpBox.fresh img') === 2);
  await a.js("document.querySelector('[data-mode=light]').click()"); await wait(300);
  await a.shot('ktp-marketing-terang');
  await a.js("document.querySelector('[data-mode=dark]').click()"); await wait(300);
  await a.shot('ktp-marketing-gelap');
  await a.js("document.querySelector('[data-mode=light]').click()");
  await a.shot('db-ajukan');
  await a.click('#requestDialog [data-work=submitMine]');
  await wait(1200);
  const rows = JSON.parse(sql(`SELECT '['+STRING_AGG(data, ',')+']' FROM ${DB}.dbo.slik_pengajuan`));
  check('pengajuan tersimpan dengan AO, SPV dan pembuat dari akun', rows.length === 2 && rows.every(r => r.ao === 'AGUNG' && r.spv === 'spv1' && r.creator === 'agung' && !r.arrived));
  check('KTP tersimpan di dbo.slik_ktp (2 file PNG, ukuran dan SHA-256 cocok)', sql(`SELECT COUNT(*) FROM ${DB}.dbo.slik_ktp k JOIN ${DB}.dbo.slik_pengajuan q ON q.id = k.pengajuan WHERE k.mime = 'image/png' AND k.ukuran = DATALENGTH(k.isi) AND k.diunggah_oleh = 'agung'`) === '2'
    && rows.every(r => r.ktp?.sha256?.length === 64 && r.purpose === 'Pembiayaan modal kerja 100 juta'));
  check('login aplikasi tidak bisa membaca tabel KTP langsung', /permission was denied/i.test(asApp('SELECT COUNT(*) FROM dbo.slik_ktp')));
  const budi = rows.find(r => r.identity === '0000000000000077');
  check('marketing pembuat bisa melihat KTP-nya', (await ktpBytes(budi.id)) === 'BYTES ' + fs.statSync(k1).size);
  check('marketing tidak bisa menyimpan sebagai petugas', (await invoke('save_requests', { revision: 0, changes: [] })).startsWith('ERR Hanya petugas'));
  check('marketing tidak bisa membuka file hasil', (await invoke('import_paths', { paths: [] })).startsWith('ERR Hanya petugas'));
  await a.shot('db-marketing');
  await logout();

  // 4. Petugas mencatat pengajuan AO lain (formulir kertas) untuk uji batas lihat.
  await login('ideb1', 'Awal12345', 'Ideb12345');
  await a.click('#menu [data-go=pengajuan]');
  await a.click('[data-work=manual]');
  await val('#reqForm [name=ao]', 'HAIRUL'); await val('#reqForm [name=identity]', '3300000000000001'); await val('#reqForm [name=name]', 'Tohari');
  await val('#reqForm [name=purpose]', 'Pembiayaan renovasi rumah tinggal');
  await a.click('#requestDialog [data-work=submit]'); await wait(800);
  check('petugas melihat semua pengajuan', await count('.reqTable tbody tr') === 3);
  check('petugas: catat manual tanpa KTP boleh, ditandai di antrean', await count('.reqTable .ktpMissing') === 1);
  check('petugas bisa melihat KTP marketing', (await ktpBytes(budi.id)).startsWith('BYTES '));
  await logout();

  // 5. SPV menyetujui satu, menolak satu.
  await login('spv1', 'Awal12345', 'Spv123456');
  check('SPV melihat pengajuan menunggu', await count('.home .reqTable tbody tr') === 2);
  check('SPV tim bisa melihat KTP', (await ktpBytes(budi.id)).startsWith('BYTES '));
  check('SPV tidak bisa melampirkan KTP', (await a.js("window.__TAURI__.core.invoke('ktp_stage', new Uint8Array([0x89,0x50,0x4E,0x47,13,10,26,10]), {headers:{'x-name':'x.png'}}).then(()=>'ok', e=>'ERR '+e)")).includes('Hanya marketing dan petugas'));
  await a.click('.home .reqTable tbody tr:first-child [data-work=approve]'); await wait(800);
  await a.click('.home .reqTable tbody tr:first-child [data-work=reject]');
  await val('#reqForm [name=reason]', 'Data nasabah belum lengkap');
  await a.click('#requestDialog [data-work=confirmReject]'); await wait(800);
  const after = JSON.parse(sql(`SELECT '['+STRING_AGG(data, ',')+']' FROM ${DB}.dbo.slik_pengajuan WHERE ao='AGUNG'`));
  const ok = after.find(r => r.arrived), no = after.find(r => r.rejected);
  check('SPV: satu disetujui (masuk antrean, nomor urut), satu ditolak dengan alasan', ok?.approver === 'spv1' && ok.no === 2 && no?.reason === 'Data nasabah belum lengkap');
  await a.shot('db-spv');
  await logout();

  // 6. Petugas memproses dan mengunggah hasil; hasil otomatis tertaut.
  await login('ideb1', 'Ideb12345');
  check('antrean petugas berisi 2 (disetujui SPV + catat manual)', await count('.home .reqTable tbody tr') === 2);
  const id = ok.identity;
  const file = path.join(data, 'hasil-ideb-' + id + '.txt');
  fs.writeFileSync(file, JSON.stringify({ header: { tanggalHasil: '20261229101500', nomorBagian: 1, totalBagian: 1 }, individual: {
    nomorLaporan: 'UJI/' + id, posisiDataTerakhir: '202611', dataPokokDebitur: [{ namaDebitur: ok.name, noIdentitas: id }],
    fasilitas: { kreditPembiayan: [{ ljkKet: 'Bank Uji', plafon: '10000000', bakiDebet: '3000000', kualitas: '1', kondisi: '00', kondisiKet: 'Fasilitas Aktif' }] } } }));
  await a.js(`window.__TAURI__.event.emit('tauri://drag-drop', { paths: ${JSON.stringify([file])} })`); await wait(2500);
  const linked = JSON.parse(sql(`SELECT data FROM ${DB}.dbo.slik_pengajuan WHERE id='${ok.id}'`));
  check('hasil tertaut otomatis ke pengajuan', !!linked.report && !!linked.ready, await a.text('#toast'));
  check('file asli tersimpan di database', sql(`SELECT COUNT(*) FROM ${DB}.dbo.slik_berkas`) === '1');
  await a.shot('db-petugas');
  // Penampil KTP petugas: gambar di samping data formulir.
  await a.click('#menu [data-go=pengajuan]'); await wait(600);
  await a.click(`.reqTable [data-work=ktpView][data-key="${ok.id}"]`);
  await until(() => a.js("document.querySelector('#ktpDialog')?.open && document.querySelector('#ktpDialog img')?.naturalWidth > 0"), 8000);
  check('petugas: penampil KTP + data formulir berdampingan', (await a.text('#ktpDialog .ktpData')).includes(ok.identity) && (await a.text('#ktpDialog .ktpData')).includes('Pembiayaan modal kerja 100 juta'));
  await a.js("document.querySelector('[data-mode=light]').click()"); await wait(300);
  await a.shot('ktp-petugas-terang');
  await a.js("document.querySelector('[data-mode=dark]').click()"); await wait(300);
  await a.shot('ktp-petugas-gelap');
  await a.js("document.querySelector('[data-mode=light]').click()");
  await a.click('#ktpDialog [data-ktp=close]');
  await logout();

  // 7. Marketing membuka hasil: serah terima tercatat, AO lain tidak terlihat.
  await login('agung', 'Agung12345');
  check('marketing hanya melihat pengajuannya', await a.js("window.__TAURI__.core.invoke('load_requests').then(d=>d.rows.length)") === 2);
  // Melewati aplikasi: memakai token marketing langsung ke prosedur dengan login aplikasi.
  const tok = tokenOf('agung');
  const listed = asApp(`EXEC api.pengajuan_daftar '${tok}'`);
  check('server hanya mengirim baris AO marketing', !listed.includes('HAIRUL') && listed.includes('AGUNG'), listed.slice(0, 200));
  const other = sql(`SELECT id FROM ${DB}.dbo.slik_pengajuan WHERE ao = 'HAIRUL'`);
  check('server menolak marketing mengubah pengajuan AO lain', /tidak berhak/.test(asApp(`EXEC api.pengajuan_simpan '${tok}', N'${other}', N'HAIRUL', '3300000000000001', N'', N'{}', N'ideb1', N'', 2, '', '', 0`)));
  check('server menolak marketing melompati SPV', /tidak berhak/.test(asApp(`EXEC api.pengajuan_simpan '${tok}', N'P-BARU', N'AGUNG', '0000000000000099', N'', N'{"arrived":"2026-12-30 10:00","creator":"agung"}', N'agung', N'spv1', 0, '2026-12-30 10:00', '', 0`)));
  check('server menolak marketing membaca daftar pengguna lengkap', !asApp(`EXEC api.pengguna_daftar '${tok}'`).includes('hairul'));
  check('server menolak marketing membaca log', /Hanya admin/.test(asApp(`EXEC api.log_baca '${tok}', N'', 10`)));
  check('server menolak marketing mengganti KTP setelah diputuskan SPV', /tidak bisa diganti/.test(asApp(`EXEC api.ktp_simpan '${tok}', N'${ok.id}', N'baru.png', 'image/png', 0x89504E470D0A1A0A00, 9, '${'0'.repeat(64)}'`)));
  check('aplikasi juga menolak marketing mengubah pengajuan yang sudah diputuskan', (await invoke('submit_requests', { rows: [{ ...ok, purpose: 'Pembiayaan modal kerja 100 juta' }], ktp: [''] })).includes('sudah diputuskan'));
  check('beranda marketing: hasil baru', (await a.text('.homeStats')).includes('Hasil baru\n1'));
  await a.shot('db-hasil-baru');
  await a.click('.home .reqTable [data-work=view]'); await wait(1500);
  check('rekap terbuka dengan tombol file asli', await count('[data-do=original]') === 1 && (await a.text('h1')) === ok.name);
  const got = JSON.parse(sql(`SELECT data FROM ${DB}.dbo.slik_pengajuan WHERE id='${ok.id}'`));
  check('serah terima tercatat otomatis', got.recipient === 'AGUNG' && !!got.received);
  await a.shot('db-rekap-marketing');
  await logout();

  // 7b. Marketing AO lain tidak bisa melihat KTP, baik lewat aplikasi maupun langsung ke prosedur.
  await login('hairul', 'Awal12345', 'Hairul12345');
  check('marketing AO lain: aplikasi menolak KTP', (await ktpBytes(ok.id)).startsWith('ERR'));
  check('marketing AO lain: server menolak api.ktp_ambil', /bukan dari pengajuan yang boleh/.test(asApp(`EXEC api.ktp_ambil '${tokenOf('hairul')}', N'${ok.id}'`)));
  await logout();
  // 8. Log aktivitas.
  await login('admin', 'Rahasia123');
  await a.click('#menu [data-go=log]'); await until(() => a.js("!!document.querySelector('.logTable')"));
  const n = await count('.logTable tbody tr');
  check('log KTP: 2 unggah oleh marketing, lihat tercatat per pengguna', sql(`SELECT COUNT(*) FROM ${DB}.dbo.slik_log WHERE aksi='unggah-ktp' AND login='agung'`) === '2'
    && ['agung', 'ideb1', 'spv1'].every(u => sql(`SELECT COUNT(*) FROM ${DB}.dbo.slik_log WHERE aksi='lihat-ktp' AND login='${u}'`) !== '0')
    && sql(`SELECT COUNT(*) FROM ${DB}.dbo.slik_log WHERE aksi='lihat-ktp' AND login='hairul'`) === '0');
  check('log aktivitas mencatat alur', n >= 15 && ['ajukan', 'setujui', 'tolak', 'unggah-hasil', 'terima-hasil', 'masuk-gagal', 'unggah-ktp', 'lihat-ktp'].every(k => sql(`SELECT COUNT(*) FROM ${DB}.dbo.slik_log WHERE aksi='${k}'`) !== '0'), n);
  await a.shot('db-log');
  await logout();
  // 9. Kunci sementara: 5 kali salah, lalu sandi benar pun ditolak dengan pesan kunci sementara.
  for (let i = 0; i < 5; i++) { await val('#loginForm [name=login]', 'hairul'); await val('#loginForm [name=sandi]', 'salah' + i + 'xx1'); await a.click('#loginForm [type=submit]'); await wait(500); }
  await val('#loginForm [name=login]', 'hairul'); await val('#loginForm [name=sandi]', 'Hairul12345'); await a.click('#loginForm [type=submit]'); await wait(800);
  check('akun terkunci sementara 15 menit, bukan permanen', /terkunci sementara/.test(await a.text('#loginForm .wrong')) && sql(`SELECT CASE WHEN terkunci_sampai BETWEEN DATEADD(minute, 14, SYSDATETIME()) AND DATEADD(minute, 16, SYSDATETIME()) THEN 1 ELSE 0 END FROM ${DB}.dbo.slik_pengguna WHERE login = 'hairul'`) === '1', await a.text('#loginForm .wrong'));
  // 10. Sebelum masuk, dialog koneksi tidak bisa dibuka ketika koneksi sudah berfungsi.
  check('pengaturan koneksi terkunci sebelum masuk', (await invoke('conn_get')).startsWith('ERR Koneksi database sudah berfungsi'));
  check('sesi berakhir setelah keluar', sql(`SELECT COUNT(*) FROM ${DB}.dbo.slik_sesi WHERE login = 'admin'`) === '0');
  check('tidak ada galat halaman', a.errors.length === 0, a.errors);
} catch (e) {
  check('alur database', false, e.message);
  try { await a?.shot('db-gagal'); } catch {}
} finally {
  try { await a?.stop(); } catch {}
  killAll(); await wait(800);
  try { drop(); } catch (e) { console.log('drop gagal', e.message); }
}
process.exit(failed ? 1 : 0);
