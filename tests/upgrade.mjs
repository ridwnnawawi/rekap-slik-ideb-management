// Uji pembaruan dari database iDeb Recap 1.2.0 (skema 1, tanpa prosedur api.*) ke skema 2.
// Database sementara HSB_SlikUpgrade dibuat dengan tabel versi lama, lalu "Siapkan komputer ini" dijalankan.
process.env.IDEB_TEST_ADMIN_CONN = '1';
import { start, attach, wait, check, failed } from './desktop.mjs';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const SQLCMD = process.env.IDEB_TEST_SQLCMD || 'lpc:.\\SQLTEST', DB = 'HSB_SlikUpgrade';
const SERVER = process.env.IDEB_TEST_SQL || '127.0.0.1,64131';
import { writeFileSync } from 'node:fs';
import { data as dataDir } from './desktop.mjs';
import path from 'node:path';
// lewat file -i: tanda kutip ganda di JSON tidak aman sebagai argumen baris perintah Windows
const sql = q => { const f = path.join(dataDir, 'upgrade.sql'); writeFileSync(f, 'set nocount on;' + q); return execFileSync('sqlcmd', ['-S', SQLCMD, '-E', '-b', '-h', '-1', '-W', '-i', f], { encoding: 'utf8' }).trim(); };
const killAll = () => { try { execFileSync('taskkill', ['/F', '/IM', 'ideb-recap.exe'], { stdio: 'ignore' }); } catch {} };
const drop = () => {
  sql(`IF DB_ID('${DB}') IS NOT NULL BEGIN ALTER DATABASE ${DB} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${DB}; END`);
  for (const l of sql(`SELECT name FROM sys.server_principals WHERE name LIKE 'slik[_]%'`).split(/\s+/).filter(x => /^slik_[a-z0-9_]+$/.test(x))) sql(`DROP LOGIN [${l}]`);
};
// skema 1 persis seperti di db.rs (konstanta SCHEMA), ditambah data lama
const src = readFileSync(fileURLToPath(new URL('../src/db.rs', import.meta.url)), 'utf8');
const v1 = src.slice(src.indexOf('const SCHEMA: &str = "') + 22, src.indexOf('";', src.indexOf('const SCHEMA: &str = "')));
// hash PBKDF2 untuk sandi Lama12345 (120000 iterasi), dibuat aplikasi versi lama
import { pbkdf2Sync, randomBytes } from 'node:crypto';
const salt = randomBytes(16);
const HASH = `pbkdf2$120000$${salt.toString('hex')}$${pbkdf2Sync('Lama12345', salt, 120000, 32, 'sha256').toString('hex')}`;
let a;
try {
  killAll(); drop();
  sql(`CREATE DATABASE ${DB}`);
  sql(`USE ${DB};\n` + v1);
  const entry = (id, ao, nik, extra) => JSON.stringify({ id, batch: '', no: 0, identity: nik, id_type: 'NIK', birth_date: '', gender: '', name: 'NASABAH ' + id, birth: '', city: '', ao,
    submitted: '2026-12-01 09:00', arrived: '', reference: '', ready: '', recipient: '', received: '', docs: '', officer: '', started: '', note: '', report: '', source: '',
    creator: ao.toLowerCase(), spv: 'spv1', purpose: '', approver: '', rejected: '', reason: '', ...extra });
  const rows = [entry('P-1', 'AGUNG', '3300000000000011', { arrived: '2026-12-02 10:00', no: 1, approver: 'spv1' }), entry('P-2', 'HAIRUL', '3300000000000012', {})];
  for (const r of rows) { const e = JSON.parse(r); sql(`INSERT ${DB}.dbo.slik_pengajuan(id, pembuat, ao, identitas, data) VALUES ('${e.id}', '${e.creator}', '${e.ao}', '${e.identity}', N'${r}')`); }
  sql(`INSERT ${DB}.dbo.slik_pengguna(login, nama, peran, ao, spv, sandi, ganti_sandi) VALUES ('admin', 'Admin Lama', 'admin', '', '', '${HASH}', 0), ('agung', 'Agung', 'marketing', 'AGUNG', 'spv1', '${HASH}', 0), ('spv1', 'SPV', 'spv', '', '', '${HASH}', 0)`);
  a = await start();
  const conn = { server: SERVER, database: DB, auth: 'win', user: '', pass: null, plain: false };
  const inv = (c, args) => a.js(`window.__TAURI__.core.invoke(${JSON.stringify(c)}, ${JSON.stringify(args)}).then(x=>JSON.stringify(x ?? null), e=>'ERR '+e)`);
  const p = JSON.parse(await inv('conn_test', { conn }));
  check('database 1.2.0 dikenali sebagai skema lama dengan 3 pengguna', p.skema === 1 && p.users === 3 && !p.ready && p.kuat, JSON.stringify(p));
  const old = a.page;
  inv('conn_prepare', { conn, admin: null }).catch(() => {});
  await wait(5000);
  a = await attach(null, old);
  check('kolom baru terisi dari data lama', sql(`SELECT CAST(tahap AS varchar) + '|' + spv + '|' + CAST(nomor AS varchar) FROM ${DB}.dbo.slik_pengajuan WHERE id = 'P-1'`) === '1|spv1|1');
  check('skema tercatat 2 dan pengguna lama tetap', sql(`SELECT v FROM ${DB}.dbo.slik_meta WHERE k = 'skema'`) === '2' && sql(`SELECT COUNT(*) FROM ${DB}.dbo.slik_pengguna`) === '3');
  const inv2 = (c, args) => a.js(`window.__TAURI__.core.invoke(${JSON.stringify(c)}, ${JSON.stringify(args)}).then(x=>JSON.stringify(x ?? null), e=>'ERR '+e)`);
  const s = await inv2('login', { login: 'agung', sandi: 'Lama12345' });
  check('sandi lama tetap bisa dipakai masuk', s.includes('"login":"agung"'), s);
  const list = JSON.parse(await inv2('load_requests', {}));
  check('marketing lama hanya melihat AO-nya setelah pembaruan', list.rows.length === 1 && list.rows[0].id === 'P-1', JSON.stringify(list.rows.map(r => r.id)));
} catch (e) {
  check('pembaruan skema', false, e.message);
} finally {
  try { await a?.stop(); } catch {}
  killAll(); await wait(800);
  try { drop(); } catch (e) { console.log('drop gagal', e.message); }
}
process.exit(failed ? 1 : 0);
