// Update aplikasi dari GitHub Releases: kartu di Pengaturan, cek otomatis saat mulai dan tiap 6 jam, tanda di menu.
// Paket diperiksa tanda tangannya oleh Rust (tauri-plugin-updater) sebelum dipasang. Semua peran boleh memperbarui PC-nya sendiri.
import { esc, icon } from './summary.js';

const T = window.__TAURI__, START = window.__START__ || {};
const AUTO = 'autoUpdate', EVERY = 6 * 3600 * 1000;
const st = { phase: 'idle', info: null, error: '', got: 0, total: null, about: null, quiet: false };
let api = { toast() {}, flush: async () => true };

export const autoCheck = () => localStorage.getItem(AUTO) !== '0';
const mb = n => (n / 1048576).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const day = s => { const d = s ? new Date(s) : null; return d && !isNaN(d) ? d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };

export function initUpdate(services) {
  api = { ...api, ...services };
  T.core.invoke('app_info').then(a => { st.about = a; paint(); }).catch(() => {});
  if (START.shot) return;
  setTimeout(() => { if (autoCheck()) check(true); }, 5000);
  setInterval(() => { if (autoCheck() && !busy()) check(true); }, EVERY);
}
const busy = () => ['checking', 'download', 'verified', 'install'].includes(st.phase);

/** quiet: cek otomatis; gagal tidak mengganggu (hanya tampil bila kartu dibuka). */
export async function check(quiet = false) {
  if (busy()) return;
  Object.assign(st, { phase: 'checking', error: '', quiet }); paint();
  try {
    st.info = await T.core.invoke('update_check');
    st.phase = st.info.available ? 'available' : 'latest';
    if (st.info.available && quiet) api.toast(`Update <b>${esc(st.info.version)}</b> tersedia. Buka <b>Pengaturan</b> untuk memasang.`);
  } catch (e) {
    st.phase = 'error'; st.error = typeof e === 'string' ? e : 'Info update tidak bisa diambil.';
  }
  paint();
}

async function install() {
  if (busy() || !st.info?.available) return;
  Object.assign(st, { phase: 'download', got: 0, total: null, error: '' }); paint();
  try {
    await api.flush();
    const ch = new T.core.Channel();
    ch.onmessage = m => {
      if (m.tahap === 'mulai') st.total = m.total ?? null;
      else if (m.tahap === 'unduh') { st.got = m.got; st.total = m.total ?? st.total; }
      else if (m.tahap === 'terverifikasi') st.phase = 'verified';
      else if (m.tahap === 'pasang') st.phase = 'install';
      paint();
    };
    await T.core.invoke('update_install', { progress: ch });
    // Build uji berhenti setelah tanda tangan diperiksa; build rilis sudah ditutup oleh installer.
    if (st.phase !== 'install') { st.phase = 'tested'; paint(); }
  } catch (e) {
    st.phase = 'error'; st.error = typeof e === 'string' ? e : 'Update gagal dipasang.'; paint();
  }
}

function status() {
  const i = st.info;
  switch (st.phase) {
    case 'checking': return `<p class="hint" role="status">Memeriksa update…</p>`;
    case 'latest': return `<p class="probe ok" role="status" data-upd-state="latest">${icon('check', 16)} Aplikasi sudah versi terbaru (${esc(i.current)}).</p>`;
    case 'available': return `<div class="updNew" data-upd-state="available"><p><b>Versi ${esc(i.version)} tersedia</b>${day(i.date) ? ` · dirilis ${esc(day(i.date))}` : ''}</p>
      ${i.notes ? `<details open><summary>Catatan rilis</summary><pre class="updNotes">${esc(i.notes)}</pre></details>` : ''}
      <p class="hint">Aplikasi akan tertutup sebentar selama pemasangan lalu terbuka lagi. Data dan pengaturan tidak berubah.</p>
      <button class="btn main" data-upd="install">${icon('download', 16)} Unduh &amp; pasang</button></div>`;
    case 'download': {
      const pct = st.total ? Math.min(100, Math.round(st.got / st.total * 100)) : null;
      return `<div role="status" data-upd-state="download"><p class="hint">Mengunduh versi ${esc(i.version)}… ${st.total ? `${mb(st.got)} / ${mb(st.total)} MB (${pct}%)` : `${mb(st.got)} MB`}</p>
        <progress max="100" ${pct === null ? '' : `value="${pct}"`} aria-label="Kemajuan unduhan"></progress></div>`;
    }
    case 'tested':
    case 'verified': return `<p class="probe ok" role="status" data-upd-state="verified">${icon('shield', 16)} Paket ${esc(i.version)} terunduh dan tanda tangannya valid. Memasang…</p>`;
    case 'install': return `<p class="hint" role="status" data-upd-state="install">Memasang update. Aplikasi akan tertutup lalu terbuka lagi.</p>`;
    case 'error': return `<p class="probe bad" role="alert" data-upd-state="error">${icon('x', 16)} ${esc(st.error)}</p>`;
    default: return '';
  }
}

/** Kartu "Update aplikasi" + "Tentang aplikasi" untuk halaman Pengaturan (semua peran). */
export function updateCard() {
  const a = st.about, v = a?.version || st.info?.current || '';
  return `<fieldset class="update" id="updateCard"><legend>Update aplikasi</legend>
    <p class="hint">Versi terpasang <b>${esc(v)}</b>. Update diambil dari rilis resmi di GitHub dan diperiksa tanda tangannya sebelum dipasang.</p>
    <div id="updStatus" aria-live="polite">${status()}</div>
    <div class="acts"><button class="btn" data-upd="check" ${busy() ? 'disabled' : ''}>${icon('reset', 16)} Cek update</button></div>
    <label class="check"><input type="checkbox" data-upd-auto ${autoCheck() ? 'checked' : ''}> Cek update otomatis (saat aplikasi dibuka dan tiap 6 jam)</label>
  </fieldset>
  <fieldset class="about"><legend>Tentang aplikasi</legend>
    <p><b>${esc(a?.name || 'Rekap SLIK & Ideb Management')}</b> versi ${esc(v)}</p>
    <p class="hint">© 2026 Ridwan Nawawi · Lisensi PolyForm Noncommercial 1.0.0 (lembaga keuangan perlu lisensi komersial).</p>
    ${a?.data ? `<p class="hint">Folder data di komputer ini: <code>${esc(a.data)}</code></p>` : ''}
  </fieldset>`;
}

/** Perbarui kartu (bila sedang tampil) dan tanda "Update" di tombol Pengaturan. */
function paint() {
  const card = document.getElementById('updStatus');
  if (card) {
    card.innerHTML = status();
    const b = document.querySelector('[data-upd=check]'); if (b) b.disabled = busy();
    const ver = document.querySelector('#updateCard .hint b'); if (ver && st.about) ver.textContent = st.about.version;
  }
  const go = document.querySelector('#rail .railfoot [data-go=atur]');
  if (go) {
    const has = !!st.info?.available && st.phase !== 'install';
    let dot = go.querySelector('.updBadge');
    if (has && !dot) { go.insertAdjacentHTML('beforeend', '<span class="updBadge">Update</span>'); }
    else if (!has && dot) dot.remove();
    go.title = has ? `Update ${st.info.version} tersedia` : '';
  }
}

document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-upd]'); if (!b) return;
  if (b.dataset.upd === 'check') check(false);
  else if (b.dataset.upd === 'install') install();
});
document.addEventListener('change', e => {
  if (!e.target.matches?.('[data-upd-auto]')) return;
  localStorage.setItem(AUTO, e.target.checked ? '1' : '0');
  api.toast(e.target.checked ? 'Cek update otomatis aktif' : 'Cek update otomatis dimatikan');
  if (e.target.checked && !st.info) check(true);
});
