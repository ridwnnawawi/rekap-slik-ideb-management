// Masuk, koneksi database kantor, pengguna, dan log aktivitas.
import { esc, icon } from './summary.js';
import { officeName } from './theme.js';

const $ = (q, el = document) => el.querySelector(q);
const PERAN = { admin: 'Admin', petugas: 'Petugas iDeb', spv: 'SPV', marketing: 'Marketing' };
export const peranName = p => PERAN[p] || p;
let api;
export function initAkses(services) { api = services; }

/* ---------- masuk ---------- */
export function loginPage(session, error = '') {
  return `<section class="login" aria-label="Masuk">
    <svg class="logo big" viewBox="0 0 32 32" aria-hidden="true"><rect class="logoBg" width="32" height="32" rx="8"/><rect x="6" y="7" width="3.2" height="18" rx="1.6" fill="#fff"/><rect x="11.4" y="12" width="3.2" height="13" rx="1.6" fill="#fff"/><rect x="16.8" y="16" width="3.2" height="9" rx="1.6" fill="#fff"/><circle class="logoRing" cx="23.5" cy="10" r="4.2" fill="#4A9C2D" stroke-width="1.4"/><path d="m21.6 10 1.3 1.3 2.5-2.6" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <h1>Rekap SLIK &amp; Ideb Management</h1><p class="ids">Pengelolaan pengajuan iDeb${officeName() ? ' · ' + esc(officeName()) : ''}</p>
    <form id="loginForm" autocomplete="off">
      <label class="field"><span>Nama pengguna</span><span class="in"><input name="login" autocomplete="username" spellcheck="false" required autofocus></span></label>
      <label class="field"><span>Sandi</span><span class="in"><input name="sandi" type="password" autocomplete="current-password" required></span></label>
      <p class="wrong" role="alert">${esc(error)}</p>
      <button class="btn main wide" type="submit">${icon('key', 16)} Masuk</button>
    </form>
    <p class="hint">${icon('database', 14)} ${esc(session.conn)} · <button class="link" data-akses="conn">Pengaturan koneksi</button></p>
  </section>`;
}
export function passwordPage(forced) {
  return `<section class="login" aria-label="Ganti sandi">
    <div class="fileMark">${icon('key', 30)}</div>
    <h1>${forced ? 'Buat sandi baru' : 'Ganti sandi'}</h1>
    <p class="ids">${forced ? 'Sandi Anda dibuat oleh admin. Ganti dengan sandi milik Anda sendiri sebelum melanjutkan.' : 'Minimal 8 karakter, berisi huruf dan angka.'}</p>
    <form id="passForm" autocomplete="off">
      <label class="field"><span>Sandi sekarang</span><span class="in"><input name="old" type="password" required></span></label>
      <label class="field"><span>Sandi baru</span><span class="in"><input name="new" type="password" required></span></label>
      <label class="field"><span>Ulangi sandi baru</span><span class="in"><input name="again" type="password" required></span></label>
      <p class="wrong" role="alert"></p>
      <button class="btn main wide" type="submit">Simpan sandi</button>
      ${forced ? '<button class="link" type="button" data-akses="logout">Keluar</button>' : ''}
    </form></section>`;
}

/* ---------- koneksi ---------- */
const dlg = () => $('#aksesDialog');
function show(title, body, foot, wide = false) {
  const d = dlg();
  d.classList.toggle('wide', wide);
  d.innerHTML = `<div class="reqTop"><h2>${esc(title)}</h2><button type="button" aria-label="Tutup" data-akses="close">${icon('close')}</button></div>
    <form id="aksesForm" autocomplete="off"><div class="reqBody">${body}</div><footer><span id="aksesError" role="alert"></span>${foot}</footer></form>`;
  if (!d.open) d.showModal();
}
const err = t => { const e = $('#aksesError'); if (e) e.textContent = t; };
let probe = null;
export async function connDialog(mode) {
  const c = await api.call('conn_get');
  probe = null;
  show('Database kantor', `<p class="hint">Data pengajuan, hasil iDeb, pengguna dan log disimpan di SQL Server kantor supaya marketing, SPV dan petugas memakai data yang sama. Atur sekali di tiap komputer.</p>
    <div class="reqGrid">
      <label>Server<input name="server" value="${esc(c.server)}" placeholder="10.0.0.5,1433 atau SERVER\\INSTANCE" spellcheck="false" required></label>
      <label>Database<input name="database" value="${esc(c.database || 'RekapSLIK')}" list="dbList" spellcheck="false" required><datalist id="dbList"></datalist></label>
      <label>Masuk dengan<select name="auth"><option value="sql" ${c.auth !== 'win' ? 'selected' : ''}>Login SQL Server</option><option value="win" ${c.auth === 'win' ? 'selected' : ''}>Akun Windows</option></select></label>
      <label class="sqlOnly">Login SQL<input name="user" value="${esc(c.user)}" spellcheck="false"></label>
      <label class="sqlOnly">Sandi SQL<input name="pass" type="password" placeholder="${c.saved_pass ? 'tersimpan (kosongkan bila tidak diganti)' : ''}"></label>
    </div>
    <label class="check"><input type="checkbox" name="plain" ${c.plain ? 'checked' : ''}> Server lama tanpa enkripsi (SQL Server 2008 R2 tanpa update TLS 1.2)</label>
    <p class="hint">Untuk <b>Siapkan komputer ini</b>, isi login admin SQL (mis. sa). Login admin tidak disimpan: aplikasi membuat login khusus untuk komputer ini yang hanya bisa menjalankan fungsi aplikasi, dan sandinya disimpan terenkripsi untuk akun Windows ini saja.</p>
    <div id="probe" class="probe" hidden></div>
    <fieldset id="firstAdmin" hidden><legend>Admin pertama</legend><p class="hint">Database ini belum punya pengguna. Buat akun admin untuk mengatur pengguna lain.</p>
      <div class="reqGrid three"><label>Nama pengguna<input name="a_login" value="admin" spellcheck="false"></label><label>Nama lengkap<input name="a_nama"></label><label>Sandi<input name="a_pass" type="password"></label></div></fieldset>`,
    `${mode === 'database' ? '<button type="button" class="btn" data-akses="toLocal">Kembali ke mode lokal</button>' : ''}
     <button type="button" class="btn" data-akses="test">${icon('database', 16)} Cek koneksi</button>
     <button type="button" class="btn" data-akses="prepare" hidden>Siapkan komputer ini</button>
     <button type="button" class="btn main" data-akses="saveConn" disabled>Simpan &amp; mulai ulang</button>`, true);
  syncAuth();
}
function connForm() {
  const f = $('#aksesForm'), v = n => f.elements[n]?.value.trim() || '';
  const pass = f.elements.pass.value;
  return { server: v('server'), database: v('database'), auth: v('auth'), user: v('user'), pass: pass.length ? pass : null, plain: f.elements.plain.checked };
}
function syncAuth() {
  const sql = $('#aksesForm').elements.auth.value === 'sql';
  for (const el of document.querySelectorAll('#aksesForm .sqlOnly')) el.hidden = !sql;
}
async function test() {
  err('');
  const box = $('#probe'); box.hidden = false; box.className = 'probe'; box.textContent = 'Menghubungi server…';
  probe = await api.call('conn_test', { conn: connForm() });
  box.className = 'probe ' + (probe.ok ? 'ok' : 'bad');
  box.innerHTML = `${icon(probe.ok ? 'check' : 'x', 16)} <span>${esc(probe.message)}${probe.version ? ` <small>SQL Server ${esc(probe.version)}</small>` : ''}</span>`;
  $('#dbList').innerHTML = probe.databases.map(d => `<option value="${esc(d)}">`).join('');
  // Login berhak penuh dipakai untuk menyiapkan saja; yang disimpan login khusus komputer ini.
  $('[data-akses=prepare]').hidden = !(probe.ok && probe.kuat);
  $('#firstAdmin').hidden = !(probe.ok && probe.kuat && probe.users <= 0);
  $('[data-akses=saveConn]').disabled = !(probe.ok && probe.ready && probe.users > 0 && !probe.kuat);
  if (probe.ok && !probe.kuat && !probe.ready) err('Database perlu disiapkan dengan login admin SQL (mis. sa).');
}

/* ---------- pengguna ---------- */
let users = [];
export async function usersPage() {
  users = await api.call('users_list');
  const spvName = l => users.find(u => u.login === l)?.nama || l;
  const rows = users.map(u => `<tr data-user="${esc(u.login)}"><td><button class="link">${esc(u.nama)}</button><small>${esc(u.login)}</small></td>
    <td>${peranName(u.peran)}</td><td>${esc(u.ao) || '—'}</td><td>${u.spv ? esc(spvName(u.spv)) : '—'}</td>
    <td>${!u.aktif ? '<span class="reqStage s5">Nonaktif</span>' : u.terkunci ? '<span class="reqStage s5">Terkunci</span>' : u.ganti_sandi ? '<span class="reqStage s0">Belum ganti sandi</span>' : '<span class="reqStage s4">Aktif</span>'}</td>
    <td>${esc(u.masuk_terakhir) || '—'}</td></tr>`).join('');
  return `<div class="requests"><header class="head"><div class="who"><h1>Pengguna</h1><p class="ids">Marketing hanya melihat pengajuan AO-nya, SPV melihat timnya, petugas dan admin melihat semua.</p></div>
    <div class="acts"><button class="btn main" data-akses="newUser">${icon('plus', 16)} Tambah pengguna</button></div></header>
    <div class="scrollTable"><table class="reqTable"><thead><tr><th>Nama / login</th><th>Peran</th><th>AO di register</th><th>SPV</th><th>Status</th><th>Masuk terakhir</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint">Nama AO harus sama persis dengan kolom AO di register (mis. AGUNG) supaya pengajuan lama dari Excel ikut terlihat oleh marketing tersebut.</p></div>`;
}
function userDialog(u) {
  const baru = !u;
  u = u || { login: '', nama: '', peran: 'marketing', ao: '', spv: '', aktif: true };
  const spvs = users.filter(x => x.peran === 'spv' && x.aktif);
  show(baru ? 'Tambah pengguna' : 'Ubah pengguna', `<div class="reqGrid">
      <label>Nama pengguna (untuk masuk)<input name="login" value="${esc(u.login)}" ${baru ? '' : 'readonly'} spellcheck="false" required></label>
      <label>Nama lengkap<input name="nama" value="${esc(u.nama)}" required></label>
      <label>Peran<select name="peran">${Object.entries(PERAN).map(([k, v]) => `<option value="${k}" ${k === u.peran ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="mkt">Nama AO di register<input name="ao" value="${esc(u.ao)}" placeholder="mis. AGUNG"></label>
      <label class="mkt">SPV<select name="spv"><option value="">Pilih SPV</option>${spvs.map(s => `<option value="${esc(s.login)}" ${s.login === u.spv ? 'selected' : ''}>${esc(s.nama)}</option>`).join('')}</select></label>
      <label>${baru ? 'Sandi awal' : 'Atur ulang sandi (kosongkan bila tidak)'}<input name="sandi" type="password" ${baru ? 'required' : ''}></label>
    </div>
    <label class="check"><input type="checkbox" name="aktif" ${u.aktif ? 'checked' : ''}> Akun aktif</label>
    <p class="hint">Pengguna diminta mengganti sandi awal saat pertama masuk. ${spvs.length ? '' : 'Buat akun SPV lebih dulu sebelum marketing.'}</p>
    ${u.terkunci ? `<p class="warn">Akun terkunci sementara (15 menit) karena sandi salah 5 kali. <button type="button" class="link" data-akses="unlock" data-login="${esc(u.login)}">Buka kunci</button></p>` : ''}`,
    `<button type="button" class="btn" data-akses="close">Batal</button><button type="button" class="btn main" data-akses="saveUser" data-baru="${baru}">Simpan</button>`, true);
  syncPeran();
}
function syncPeran() {
  const f = $('#aksesForm'); if (!f?.elements.peran) return;
  for (const el of f.querySelectorAll('.mkt')) el.hidden = f.elements.peran.value !== 'marketing';
}

/* ---------- log ---------- */
const AKSI = { masuk: 'Masuk', 'masuk-gagal': 'Gagal masuk', keluar: 'Keluar', ajukan: 'Ajukan iDeb', setujui: 'Disetujui SPV', tolak: 'Ditolak SPV', 'ubah-pengajuan': 'Ubah pengajuan',
  'unggah-hasil': 'Unggah hasil', 'terima-hasil': 'Hasil diterima', 'buka-hasil': 'Buka hasil', 'unduh-asli': 'Unduh file asli', cetak: 'Cetak', 'ekspor-pdf': 'Ekspor PDF', 'ekspor-excel': 'Ekspor Excel',
  'ekspor-register': 'Ekspor register', 'hapus-laporan': 'Hapus hasil', 'pengguna-baru': 'Pengguna baru', 'ubah-pengguna': 'Ubah pengguna', 'buka-kunci': 'Buka kunci', 'ganti-sandi': 'Ganti sandi',
  'ubah-koneksi': 'Ubah koneksi', 'mode-lokal': 'Mode lokal', 'pindah-data': 'Pindah data' };
let logQuery = '';
export async function logPage() {
  const rows = await api.call('read_log', { q: logQuery });
  return `<div class="requests"><header class="head"><div class="who"><h1>Log aktivitas</h1><p class="ids">1.000 catatan terakhir dari semua pengguna dan komputer</p></div>
    <div class="acts"><button class="btn" data-akses="reloadLog">${icon('reset', 16)} Muat ulang</button></div></header>
    <div class="reqSearch"><input type="search" id="logSearch" placeholder="Cari pengguna, aktivitas atau nama nasabah" value="${esc(logQuery)}"></div>
    <div class="scrollTable"><table class="reqTable logTable"><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aktivitas</th><th>Rincian</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td class="nowrap">${esc(r.waktu)}</td><td>${esc(r.login)}<small>${esc(r.pc)}</small></td><td><span class="reqStage ${/gagal|tolak|hapus/.test(r.aksi) ? 's5' : r.aksi === 'unggah-hasil' || r.aksi === 'terima-hasil' ? 's4' : ''}">${esc(AKSI[r.aksi] || r.aksi)}</span></td><td class="wrap">${esc(r.rincian)}</td></tr>`).join('') || '<tr><td colspan="4">Belum ada catatan.</td></tr>'}
    </tbody></table></div></div>`;
}

/* ---------- aksi ---------- */
async function act(name, el) {
  const f = $('#aksesForm');
  if (name === 'close') dlg().close();
  if (name === 'conn') await connDialog(api.session().mode);
  if (name === 'test') await test();
  if (name === 'prepare') {
    const admin = $('#firstAdmin').hidden ? null : [f.elements.a_login.value.trim(), f.elements.a_nama.value.trim(), f.elements.a_pass.value];
    err('Menyiapkan database…');
    await api.call('conn_prepare', { conn: connForm(), admin });
  }
  if (name === 'saveConn') await api.call('conn_save', { conn: connForm() });
  if (name === 'toLocal' && await api.confirm('Kembali ke mode lokal?', 'Komputer ini tidak lagi memakai database kantor. Data di database tetap ada.', 'Mode lokal')) await api.call('conn_local');
  if (name === 'logout') await api.logout();
  if (name === 'newUser') userDialog(null);
  if (name === 'saveUser') {
    const v = n => f.elements[n].value.trim();
    const baru = el.dataset.baru === 'true';
    const user = { login: v('login'), nama: v('nama'), peran: v('peran'), ao: v('ao'), spv: v('spv'), aktif: f.elements.aktif.checked };
    await api.call('user_save', { user, sandi: f.elements.sandi.value || null, baru });
    dlg().close(); api.toast(baru ? 'Pengguna ditambahkan' : 'Pengguna diperbarui'); api.draw();
  }
  if (name === 'unlock') { await api.call('user_unlock', { login: el.dataset.login }); dlg().close(); api.toast('Kunci dibuka'); api.draw(); }
  if (name === 'reloadLog') api.draw();
  if (name === 'migrate' && await api.confirm('Pindahkan data komputer ini?', 'Hasil SLIK dan register pengajuan yang tersimpan lokal di komputer ini disalin ke database kantor. Data yang sudah ada di database tidak ditimpa.', 'Pindahkan')) {
    const r = await api.call('migrate_local');
    api.toast(`${r.reports} hasil SLIK dan ${r.requests} pengajuan dipindahkan`); await api.refresh();
  }
  if (name === 'password') api.showPassword(false);
}
let busy = false;
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-akses], tr[data-user]'); if (!el || busy) return;
  if (el.dataset.user) { userDialog(users.find(u => u.login === el.dataset.user)); return; }
  busy = true;
  try { await act(el.dataset.akses, el); }
  catch (x) { const m = typeof x === 'string' ? x : 'Belum berhasil. Coba lagi.'; if (dlg().open) err(m); else api.toast(esc(m), true); }
  finally { busy = false; }
});
document.addEventListener('change', e => {
  if (e.target.closest('#aksesForm')) { if (e.target.name === 'auth') syncAuth(); if (e.target.name === 'peran') syncPeran(); }
});
document.addEventListener('input', e => {
  if (e.target.closest('#aksesForm')) { if (['server', 'database', 'user', 'pass', 'auth'].includes(e.target.name)) { const s = $('[data-akses=saveConn]'); if (s) s.disabled = true; } }
  if (e.target.id === 'logSearch') { logQuery = e.target.value; clearTimeout(window.__logT); window.__logT = setTimeout(() => api.draw(), 350); }
});
