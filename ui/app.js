import { KOL, rupiah, short, day, months, keyOf, estimate, worst, totals, assess, pct } from './calc.js';
import { readPdf } from './pdf.js';
import { applyTheme, preference, applyAccent, applyOffice, ACCENTS, accentName, currentAccent } from './theme.js';
import { openReports } from './reports.js';
import { initRequests, requestPage, resetRequests, requestLinks, homePage, presetPhase, counts, linkResults } from './requests.js';
import { initAkses, loginPage, passwordPage, connDialog, usersPage, logPage, peranName } from './akses.js';
import { newFilters, historyRows, historyDescription, loanRows, facilityTools, chooseFilters } from './filters.js';
import { icon, esc, metrics as sums, sourceNote as pdfNote, summary } from './summary.js';
import { initUpdate, updateCard } from './update.js';
const T = window.__TAURI__, START = window.__START__ || {};
// Sesi database berakhir (30 menit tanpa aktivitas, atau akun dinonaktifkan): kembali ke halaman masuk.
const call = (c, a) => T.core.invoke(c, a).catch(x => {
  if (typeof x === 'string' && x.startsWith('Sesi berakhir') && c !== 'logout') expired(x);
  throw x;
});
let expiring = false;
function expired(msg) {
  if (expiring) return; expiring = true;
  T.core.invoke('logout').then(s => { session = s; lib = { reports: [], settings: {} }; originals = {}; id = null; $('#menu').dataset.role = ''; showLogin(msg); }).finally(() => { expiring = false; });
}
const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
for (const el of $$('[data-icon]')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
const or = (s, none = 'Tidak tercatat') => s ? esc(s) : `<span class="none">${none}</span>`;
const STATUS = { '': 'Belum ditinjau', ditinjau: 'Sedang ditinjau', bahas: 'Perlu dibahas', layak: 'Layak', ditolak: 'Ditolak' };
const TABS = { ringkasan: 'Ringkasan', riwayat: 'Fasilitas & riwayat', analisis: 'Analisis pembiayaan', agunan: 'Agunan', identitas: 'Identitas' };
let loanFilters = newFilters(), historyFilters = newFilters();
const seen = new Set();

let session = { mode: 'lokal', conn: '', user: null }, originals = {};
const user = () => session.user || { login: 'lokal', nama: '', peran: 'admin' };
const isStaff = () => ['admin', 'petugas'].includes(user().peran);
const isDb = () => session.mode === 'database';
let lib = { reports: [], settings: {} }, view = 'baca', id = null, tab = 'ringkasan', opened = new Set(), query = '', sort = { by: 'result_date', up: false };
const cur = () => lib.reports.find(r => r.id === id);
const statusOf = r => STATUS[r.review.status] || STATUS[''];

/* ---------- pieces ---------- */
// Bar height and colour both say the same thing: taller and redder is worse.
const bar = (kol, attrs = '') => `<i class="b k${kol}" ${attrs}>${kol > 1 ? `<em>${kol}</em>` : ''}</i>`;
const badge = k => `<span class="kol k${k}">${k ? `Kol ${k}` : 'Nihil'}</span>`;
const facts = rows => `<dl class="facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
function verdict(r) {
  const w = worst(r), t = totals(r);
  if (!r.facilities.length && r.notes.length) return 'Belum ada fasilitas yang terbaca dari PDF ini.';
  if (!r.facilities.length) return 'Tidak ada fasilitas kredit atau pembiayaan yang dilaporkan atas nama ini.';
  let now = 'Tidak ada fasilitas yang masih aktif.', past = '';
  if (t.count) now = t.kolNow > 1 ? `Saat ini kualitas terburuknya <b>Kol ${t.kolNow}, ${KOL[t.kolNow]}</b>.` : t.unread ? `Kualitas saat ini tidak tercatat pada <b>${t.unread} dari ${t.count} fasilitas aktif</b>.` : 'Saat ini <b>semua fasilitas aktif lancar</b>.';
  if (r.recap) now = t.kolNow ? `Kualitas terburuk pada fasilitas bersaldo <b>Kol ${t.kolNow}, ${KOL[t.kolNow]}</b>.` : 'Kualitas fasilitas bersaldo belum tersedia.';
  if (w.kol > Math.max(1, t.kolNow)) past = ` Terburuk dalam 24 bulan <b>Kol ${w.kol}, ${KOL[w.kol]}</b>${w.ym ? ` (${esc(day(w.ym))})` : ''}.`;
  if (t.overdue) past += ` Ada ${t.overdue} fasilitas dengan hari tunggakan.`;
  return now + past + (t.writtenOff ? ` Ada <b>${t.writtenOff} fasilitas hapus buku</b>.` : '');
}

/* ---------- rail ---------- */
function drawList() {
  const hit = historyRows(lib.reports, query, historyFilters, seen);
  const desc = historyDescription(historyFilters);
  const home = view === 'baca' && !cur();
  $('#open').hidden = home || !isStaff();
  drawMenu();
  $('#clear').hidden = (home && !seen.size && !locked.length && !query && !desc) || (!isStaff() && !cur());
  $('#historyTools').hidden = !lib.reports.length;
  $('#historyReset').hidden = !desc;
  $('#historyReset').textContent = desc ? desc + '  ×' : '';
  $('#historyFilter').classList.toggle('chosen', !!desc);
  $('#list').innerHTML = hit.map(r => `<button class="item" data-id="${esc(r.id)}" ${view === 'baca' && r.id === id ? 'aria-current="true"' : ''}>
    <span class="nm">${esc(needsReopen(r) ? r.source : r.name)}</span>${needsReopen(r) ? '<span class="sub">Buka ulang PDF untuk memperbarui</span>' : `<span class="sub"><span>${esc(day(r.result_date)) || 'Tanpa tanggal'}</span><span>${r.sample ? 'Contoh' : statusOf(r)}</span></span>`}</button>`).join('')
    || `<p class="railnote">${lib.reports.length ? 'Tidak ada riwayat yang cocok.' : 'Belum ada riwayat rekap.'}</p>`;
  $('#total').textContent = hit.length === lib.reports.length ? String(hit.length) : hit.length + ' / ' + lib.reports.length;
  $$('#rail [data-go]').forEach(b => b.toggleAttribute('aria-current', b.dataset.go === view));
}
/* Menu mengikuti peran pengguna. */
function drawMenu() {
  const p = user().peran, item = (go, ic, label, count) => `<button data-go="${go}">${icon(ic, 18)}<span>${label}</span>${count ? '<span class="count" hidden></span>' : ''}</button>`;
  let m = '';
  if (p === 'marketing') m = item('beranda', 'home', 'Beranda') + item('mine', 'clipboard', 'Pengajuan saya', 1);
  else if (p === 'spv') m = item('beranda', 'home', 'Beranda') + item('approve', 'check', 'Persetujuan', 1);
  else m = (isDb() ? item('beranda', 'home', 'Beranda') : '') + item('queue', 'inbox', 'Antrean iDeb', 1) + item('pengajuan', 'clipboard', 'Semua pengajuan', 1) + item('rekap', 'table', 'Rekap semua')
    + (isDb() && p === 'admin' ? item('pengguna', 'users', 'Pengguna') + item('log', 'shield', 'Log aktivitas') : '');
  if ($('#menu').dataset.role !== p + session.mode) {
    $('#menu').innerHTML = m; $('#menu').dataset.role = p + session.mode;
    $('#who').hidden = !isDb();
    $('#who').innerHTML = isDb() ? `<span class="avatar">${esc((user().nama || user().login).slice(0, 1).toUpperCase())}</span><span><b>${esc(user().nama)}</b><small>${esc(peranName(p))}${user().ao ? ' · AO ' + esc(user().ao) : ''}</small></span>` : '';
    $('#logout').hidden = !isDb();
    $('.listHead span').textContent = isStaff() ? 'Riwayat rekap' : 'Hasil SLIK saya';
  }
  const c = counts(), badge = { approve: c.wait, queue: c.queue + c.process, mine: c.ready };
  for (const [k, v] of Object.entries(badge)) { const el = $(`#menu [data-go="${k}"] .count`); if (el) { el.hidden = !v; el.textContent = v; } }
}

/* ---------- pages ---------- */
function draw(keepScroll) {
  const main = $('#main'), y = main.scrollTop;
  if (!cur()) id = null;
  $('#tip').hidden = true;
  drawList();
  const async = { pengguna: usersPage, log: logPage }[view];
  if (async) {
    main.innerHTML = '<p class="nil">Memuat…</p>';
    const want = view;
    async().then(html => { if (view !== want) return; main.innerHTML = html; main.scrollTop = keepScroll ? y : 0; const q = $('#logSearch'); if (q && document.activeElement !== q && logTyping) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }).catch(oops);
    return;
  }
  main.innerHTML = view === 'beranda' ? homePage() : ['pengajuan', 'queue', 'approve', 'mine'].includes(view) ? requestPage(view === 'pengajuan' ? 'all' : view) : view === 'rekap' ? pageAll() : view === 'atur' ? pageSettings() : cur() ? pageReport(cur()) : isStaff() ? pageEmpty() : homePage();
  figures();
  if (view === 'atur') applyAccent(); // warna contoh di pilihan Warna tema
  main.scrollTop = keepScroll ? y : 0;
}
let logTyping = false;
document.addEventListener('input', e => { logTyping = e.target.id === 'logSearch'; });
const pageEmpty = () => `<section class="empty" aria-label="Buka laporan">
  <div class="fileMark">${icon('upload',34)}</div>
  <h1><button class="btn main" data-do="open" title="Pilih file (Ctrl+O)">${icon('folder',21)} Buka file SLIK</button></h1>
  <p>Pilih satu atau beberapa file sekaligus,<br>atau seret dan lepas di sini.</p>
  <div class="fileTypes">PDF · TXT · JSON · IDEB</div>
  <small>${icon('lock',14)} File diproses di komputer ini</small></section>`;

function needsReopen(r) {
  return r.from_pdf && r.name === 'Tanpa nama' && !r.facilities.some(f => f.page);
}
function pageReport(r) {
  if (needsReopen(r)) return `<h1>Buka ulang laporan ini</h1>
    <p class="warn">Versi lama gagal membaca identitas dan rincian fasilitas. Pilih kembali <b>${esc(r.source)}</b> agar angkanya bisa diperiksa.</p>
    <div class="acts retry"><button data-do="open" class="btn main">${icon('folder')} Buka ulang PDF</button>
    <button class="btn" data-do="remove">Hapus entri lama</button></div>
    ${r.review.note ? `<p>Catatan analis · ${esc(r.review.note)}</p>` : ''}`;
  const body = { ringkasan: summary, riwayat: tabHistory, analisis: tabAnalysis, agunan: tabCollateral, identitas: tabIdentity }[tab](r);
  return `<header class="head"><div class="who"><h1>${esc(r.name)}</h1>
      <p class="ids">${r.id_no ? `${r.company ? 'No. identitas' : 'NIK'} ${esc(r.id_no)}` : 'Tanpa nomor identitas'}${r.data_position ? `<span>${r.recap ? 'Riwayat s.d.' : 'Data per'} ${esc(day(r.data_position))}</span>` : ''}${r.sample ? '<span>Data contoh</span>' : ''}</p></div>
    <div class="acts"><label class="status"><span class="sr">Status peninjauan</span><select data-rev="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === r.review.status ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      ${originals[r.id] ? `<button class="btn" data-do="original" title="${esc(originals[r.id])}">${icon('download',16)} File asli</button>` : ''}<button class="btn" data-do="excel">${icon('save',16)} Excel</button><button class="btn" data-do="print">${icon('print',16)} Cetak</button><button class="btn main" data-do="pdf">${icon('report',16)} Ekspor PDF</button></div></header>
  ${r.parts.length < r.total_parts ? `<p class="warn">Hasil ini baru ${r.parts.length} dari ${r.total_parts} bagian. Buka file bagian lainnya supaya angkanya lengkap.</p>` : ''}
  ${requestLinks(r)}
  <div class="readingInfo"><p class="verdict">${verdict(r)}</p>${pdfNote(r)}</div>
  <dl class="sums">${sums(r)}</dl>
  <div class="tabs" role="tablist">${Object.entries(TABS).map(([k, v]) => `<button role="tab" id="t-${k}" data-tab="${k}" aria-selected="${k === tab}" aria-controls="panel" tabindex="${k === tab ? 0 : -1}">${v}</button>`).join('')}</div>
  <section id="panel" role="tabpanel" aria-labelledby="t-${tab}">
    ${['ringkasan','riwayat'].includes(tab) && r.facilities.length ? facilityTools(r,loanFilters,tab === 'riwayat') : ''}${body}</section>`;
}

function chart(r, print) {
  const ms = months(r);
  const axis = `<span class="cells axis">${ms.map((m, i) => `<i>${m.endsWith('-01') || (i === 0 && !ms[1].endsWith('-01') && !ms[2].endsWith('-01')) ? `<b>${m.slice(0, 4)}</b>` : ''}${day(m).slice(0, print ? 1 : 3)}</i>`).join('')}</span>`;
  const cell = (f, m) => {
    const h = f.history.find(x => x.ym === m);
    const tip = `${day(m)}: ${h ? `Kol ${h.kol}, ${KOL[h.kol]}, ${h.days} hari` : 'tidak dilaporkan'}`;
    return bar(h?.kol || 0, print ? '' : `data-tip="${tip}"`);
  };
  const row = (f, i) => {
    const inner = `<span class="lend"><b>${esc(f.lender || 'Pelapor tidak tercatat')}</b><small>${esc([f.akad || f.nature || f.kind, f.active ? short(f.balance) : f.condition].filter(Boolean).join(', '))}</small></span>
      <span class="cells">${ms.map(m => cell(f, m)).join('')}</span>${badge(f.kol)}`;
    if (print) return `<div class="row">${inner}</div>`;
    const on = opened.has(i);
    return `<div class="fac ${f.active ? '' : 'done'}"><button class="row" data-fac="${i}" aria-expanded="${on}">${inner}</button>${on ? detail(f) : ''}</div>`;
  };
  const rows = print ? r.facilities.map(row).join('') : loanRows(r.facilities,loanFilters).map(({f,i}) => row(f,i)).join('');
  return `<div class="chart"><div class="row top"><span class="lend">Pelapor</span>${axis}<span class="now">Kol</span></div>${rows || '<p class="nil">Tidak ada fasilitas untuk pilihan ini.</p>'}</div>`;
}
function detail(f) {
  return `<div class="more">${facts([
    ['Pelapor', or(f.lender)], ['Cabang', or(f.branch)], ['Jenis', or(f.nature || f.kind)], ['Akad', or(f.akad)], ['Penggunaan', or(f.purpose)], ['No. rekening', or(f.account)],
    ['Plafon awal', rupiah(f.limit_initial)], ['Plafon', cur().recap ? 'Tidak tercantum' : rupiah(f.limit)], ['Baki debet', rupiah(f.balance)], ['Bunga / imbalan', pct(f.rate)],
    ...(f.installment != null ? [['Angsuran laporan', rupiah(f.installment)]] : []),
    ...(f.credit_info ? [['Info kredit', esc(f.credit_info)]] : []),
    ...(f.page ? [['Halaman PDF', f.page]] : []),
    ['Mulai', or(day(f.start))], ['Jatuh tempo', or(day(f.due))], ['Kondisi', or([f.condition, day(f.condition_date)].filter(Boolean).join(', '))], ['Hari tunggakan', `${f.days} hari`],
    ['Tunggakan pokok', cur().recap ? 'Tidak tercantum' : rupiah(f.arrears_principal)], ['Tunggakan imbalan', rupiah(f.arrears_margin)], ['Denda', rupiah(f.penalty)],
    ['Restrukturisasi', f.restructures ? `${f.restructures} kali${f.restructure_date ? `, terakhir ${esc(day(f.restructure_date))}` : ''}` : 'Tidak pernah'],
    ...(f.guarantors.length ? [['Penjamin', esc(f.guarantors.join(', '))]] : [])])}</div>`;
}
const legend = `<p class="legend">${[1, 2, 3, 4, 5].map(k => `<span>${bar(k)}${k} ${KOL[k]}</span>`).join('')}</p>`;
function tabHistory(r) {
  if (!r.facilities.length) return '<p class="nil">Belum ada riwayat untuk ditampilkan. Debitur ini mungkin belum pernah mendapat pembiayaan dari lembaga pelapor SLIK.</p>';
  return legend + chart(r);
}
function tabCollateral(r) {
  const rows = r.facilities.flatMap(f => f.collateral.map(a => [f, a]));
  if (!rows.length) return '<p class="nil">Tidak ada agunan yang dilaporkan.</p>';
  if (r.recap) return `<table><thead><tr><th>Agunan sesuai rekap</th><th>Pelapor</th></tr></thead><tbody>${rows.map(([f,a]) => `<tr><td>${or(a.kind)}</td><td>${or(f.lender)}</td></tr>`).join('')}</tbody></table>`;
  return `<table><thead><tr><th>Agunan</th><th>Dijaminkan di</th><th>Pemilik dan bukti</th><th>Pengikatan</th><th class="n">Nilai</th></tr></thead><tbody>${rows.map(([f, a]) =>
    `<tr><td>${or(a.kind)}<small>${esc(a.address)}</small></td><td>${or(f.lender)}<small>${f.active ? 'Fasilitas aktif' : esc(f.condition)}</small></td><td>${or(a.owner)}<small>${esc(a.proof)}</small></td><td>${or(a.binding)}<small>${a.rank ? `Peringkat ${esc(a.rank)}` : ''}</small></td><td class="n">${rupiah(a.value)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="4">Jumlah nilai</td><td class="n">${rupiah(rows.reduce((s, [, a]) => s + a.value, 0))}</td></tr></tfoot></table>`;
}
const bornRow = (r, p) => [r.company ? 'Pendirian' : 'Lahir', or([p.birth_place, day(p.birth_date)].filter(Boolean).join(', '))];
function tabIdentity(r) {
  return (r.identities.length ? r.identities : [{ name: r.name, id_no: r.id_no }]).map(p => `<div class="idcard"><h2>${or(p.reporter, 'Data pencarian')}</h2>${facts([
    ['Nama', or(p.name)], ['No. identitas', or(p.id_no)], ['NPWP', or(p.npwp)], [r.company ? 'Bentuk usaha' : 'Jenis kelamin', or(p.gender)], bornRow(r, p),
    [r.company ? 'Bidang usaha' : 'Pekerjaan', or(p.job)], ...(r.company ? [] : [['Tempat bekerja', or(p.workplace)]]), ['Alamat', or(p.address)]])}</div>`).join('')
    + `<div class="idcard"><h2>Tentang laporan ini</h2>${facts([['No. laporan', or(r.report_no)], ['Tanggal hasil', or(day(r.result_date))], ['Tujuan permintaan', or(r.purpose)], ['File', or(r.source)]])}
      ${isStaff() ? '<button class="btn danger" data-do="remove">Hapus debitur ini</button>' : ''}</div>`;
}

const money = n => n ? Math.round(n).toLocaleString('id-ID') : '';
const digits = s => s.replace(/\D/g, '');
function field(label, key, val, after) {
  const rp = !after;
  return `<label class="field"><span>${label}</span><span class="in">${rp ? '<u>Rp</u>' : ''}<input inputmode="decimal" autocomplete="off" data-num="${key}" ${rp ? 'data-money' : ''} value="${rp ? money(val) : val ? String(val).replace('.', ',') : ''}" placeholder="0">${after ? `<u>${after}</u>` : ''}</span></label>`;
}
function tabAnalysis(r) {
  const v = r.review, on = r.facilities.filter(f => f.active);
  const inst = f => {
    const e = estimate(r, f), k = keyOf(r, f), own = v.installments[k];
    return `<label class="field"><span>${esc(f.lender)}<small>${own != null ? 'angka Anda' : e.how}</small></span><span class="in"><u>Rp</u><input inputmode="numeric" autocomplete="off" data-inst="${esc(k)}" value="${own != null ? Math.round(own).toLocaleString('id-ID') : ''}" placeholder="${money(e.value) || '0'}"></span></label>`;
  };
  return `<div class="desk"><div class="inputs">
    <fieldset><legend>Penghasilan per bulan</legend>${field('Penghasilan utama', 'income', v.income)}${field('Penghasilan lain', 'other_income', v.other_income)}</fieldset>
    <fieldset><legend>Pembiayaan yang diajukan</legend>${field('Jumlah', 'ask_amount', v.ask_amount)}<div class="two">${field('Jangka waktu', 'ask_tenor', v.ask_tenor, 'bulan')}${field('Margin flat', 'ask_margin', v.ask_margin, '% / tahun')}</div></fieldset>
    ${on.length ? `<fieldset><legend>Angsuran yang sudah berjalan</legend><p class="hint">Angka awal mengikuti laporan atau estimasi bila angsuran kosong. Isi untuk menyesuaikan.</p>${on.map(inst).join('')}</fieldset>` : ''}
    </div><div class="result"><div id="figures"></div>
    <label class="note"><span>Catatan analis</span><textarea data-rev="note" rows="4" placeholder="Hal yang perlu dicek atau dibahas komite">${esc(v.note)}</textarea></label></div></div>`;
}
function gauge(a, s) {
  if (a.dsr === null) return '';
  const cap = Math.max(s.max_dsr * 1.5, a.dsr * 1.05), x = n => (n / cap * 100).toFixed(2);
  return `<svg class="gauge" viewBox="0 0 100 9" preserveAspectRatio="none" aria-hidden="true"><rect class="g0" width="100" height="9"/><rect class="g1" width="${x(a.before)}" height="9"/><rect class="${a.dsr > s.max_dsr ? 'gx' : 'g2'}" x="${x(a.before)}" width="${x(a.dsr - a.before)}" height="9"/><rect class="gl" x="${x(s.max_dsr)}" width=".5" height="9"/></svg>
    <p class="gk"><span>Berjalan ${pct(a.before)}</span><span>Dengan pengajuan ${pct(a.dsr)}</span><span>Batas ${pct(s.max_dsr)}</span></p>`;
}
const mark = c => c.ok === null ? 'Belum' : c.ok ? 'Sesuai' : 'Lewat';
function figures() {
  const el = $('#figures'); if (!el || !cur()) return;
  const s = lib.settings, a = assess(cur(), s), wait = t => `<span class="none">${t}</span>`;
  const say = a.failed ? `${a.failed} batas terlampaui` : a.waiting ? 'Isi penghasilan untuk melengkapi' : 'Semua batas terpenuhi';
  el.innerHTML = `<h2 class="say ${a.failed ? 'bad' : a.waiting ? '' : 'good'}">${say}</h2>${gauge(a, s)}
    <ul class="checks">${a.checks.map(c => `<li class="${c.ok === null ? 'wait' : c.ok ? 'ok' : 'no'}"><span class="mk">${mark(c)}</span><span>${c.name}<small>${c.limit}</small></span><b>${c.got}</b></li>`).join('')}</ul>
    ${facts([['Angsuran pengajuan', a.ask ? rupiah(a.ask) : wait('Isi jumlah dan jangka waktu')], ['Total angsuran nanti', rupiah(a.load)], ['Sisa ruang angsuran', a.income ? rupiah(a.room) : wait('Menunggu penghasilan')],
      ['Jumlah terbesar yang masih muat', a.income && cur().review.ask_tenor ? rupiah(Math.floor(a.most / 1e5) * 1e5) : wait('Menunggu isian')]])}
    <p class="hint">Alat bantu hitung, bukan keputusan. Batasnya bisa diubah di Pengaturan.</p>`;
}

const COLS = {
  name: ['Nama', r => r.name.toLowerCase()], result_date: ['Tanggal hasil', r => r.result_date], count: ['Aktif', r => totals(r).count, 1],
  balance: ['Baki debet', r => totals(r).balance, 1], inst: ['Angsuran / bulan', r => totals(r).installment, 1], worst: ['Terburuk', r => worst(r).kol], status: ['Status', statusOf],
};
function reportRows() {
  const val = COLS[sort.by][1], way = sort.up ? 1 : -1;
  return lib.reports.filter(r => !needsReopen(r)).sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * way; });
}
function pageAll() {
  const rows = reportRows();
  const line = r => { const t = totals(r); return `<tr data-row="${esc(r.id)}"><td><button class="link" data-id="${esc(r.id)}">${esc(r.name)}</button><small>${esc(r.id_no)}</small></td><td>${or(day(r.result_date))}</td><td class="n">${t.count}</td><td class="n">${rupiah(t.balance)}</td><td class="n">${rupiah(t.installment)}</td><td>${badge(worst(r).kol)}</td><td>${statusOf(r)}</td></tr>`; };
  const heads = Object.entries(COLS).map(([k, [l, , n]]) => `<th class="${n ? 'n' : ''}" aria-sort="${sort.by === k ? (sort.up ? 'ascending' : 'descending') : 'none'}"><button data-sort="${k}">${l}</button></th>`).join('');
  return `<header class="head"><div class="who"><h1>Rekap semua debitur</h1><p class="ids">${rows.length} hasil SLIK tersimpan ${isDb() ? 'di database kantor' : 'di komputer ini'}</p></div><div class="acts"><button class="btn" data-do="excelall" ${rows.length ? '' : 'disabled'}>${icon('save',16)} Simpan Excel</button><button class="btn main" data-do="pdfall" ${rows.length ? '' : 'disabled'}>${icon('report',16)} Ekspor PDF</button></div></header>
  ${lib.reports.length > rows.length ? `<p class="warn">${lib.reports.length - rows.length} PDF lama perlu dibuka ulang sebelum masuk rekap dan Excel.</p>` : ''}
  ${rows.length ? `<div class="scrollTable"><table class="all"><thead><tr>${heads}</tr></thead><tbody>${rows.map(line).join('')}</tbody></table></div>` : '<p class="nil">Buka file SLIK untuk memulai.</p>'}`;
}
function pageSettings() {
  const s = lib.settings, pick = (k, v) => `<select data-set="${k}">${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${n === v ? 'selected' : ''}>Kol ${n}, ${KOL[n]}</option>`).join('')}</select>`;
  const theme = `<fieldset><legend>Tampilan</legend><label class="field">Tema<select id="theme">${Object.entries({system:'Ikuti sistem',light:'Terang',dark:'Gelap'}).map(([key,name]) => `<option value="${key}" ${preference() === key ? 'selected' : ''}>${name}</option>`).join('')}</select></label></fieldset>`;
  const account = isDb() ? `<fieldset><legend>Akun</legend><p class="hint">Masuk sebagai <b>${esc(user().nama)}</b> (${esc(user().login)}, ${esc(peranName(user().peran))}).</p><button class="btn" data-akses="password">${icon('key',16)} Ganti sandi</button></fieldset>` : '';
  const database = isDb() ? (user().peran === 'admin' ? `<fieldset><legend>Database kantor</legend><p class="hint">${icon('database',14)} ${esc(session.conn)}</p><div class="acts"><button class="btn" data-akses="conn">Atur koneksi</button><button class="btn" data-akses="migrate">Pindahkan data lokal komputer ini</button></div></fieldset>` : '')
    : `<fieldset><legend>Database kantor</legend><p class="hint">Saat ini <b>mode lokal</b>: data hanya di komputer ini dan tanpa login. Hubungkan ke SQL Server kantor supaya marketing, SPV dan petugas iDeb memakai data yang sama.</p><button class="btn main" data-akses="conn">${icon('database',16)} Hubungkan ke database kantor</button></fieldset>`;
  if (!isStaff()) return `<header class="head"><div class="who"><h1>Pengaturan</h1></div></header><div class="settings">${account}${theme}${updateCard()}</div>`;
  return `<header class="head"><div class="who"><h1>Pengaturan</h1></div></header><div class="settings">${account}${database}
  ${officeFields(s)}
  <fieldset><legend>Kepala laporan</legend><label class="field"><span>Nama analis</span><span class="in"><input data-set="analyst" value="${esc(s.analyst)}" placeholder="Muncul di kolom tanda tangan"></span></label></fieldset>
  <fieldset><legend>Batas kelayakan</legend><p class="hint">Angka awal hanya contoh. Sesuaikan dengan kebijakan pembiayaan lembaga Anda.</p>
    <label class="field"><span>Angsuran paling tinggi dari penghasilan</span><span class="in"><input inputmode="decimal" data-set="max_dsr" value="${String(s.max_dsr).replace('.', ',')}"><u>%</u></span></label>
    <label class="field"><span>Kualitas terburuk saat ini</span>${pick('max_kol_now', s.max_kol_now)}</label><label class="field"><span>Kualitas terburuk dalam 24 bulan</span>${pick('max_kol_history', s.max_kol_history)}</label></fieldset>
  ${theme}
  <fieldset><legend>Data contoh</legend><p class="hint">Lima debitur rekaan untuk mencoba aplikasi. Data asli Anda tidak tersentuh.</p>${lib.reports.some(r => r.sample) ? '<button class="btn" data-do="unsample">Singkirkan data contoh</button>' : '<button class="btn" data-do="sample">Muat data contoh</button>'}</fieldset>
  ${updateCard()}</div>`;
}

/* Nama kantor dan warna tema: berlaku langsung, disimpan bersama pengaturan lain (mode database: hanya staf). */
function officeFields(s) {
  const a = accentName(s.accent);
  return `<fieldset class="office"><legend>Tampilan kantor</legend>
    <label class="field"><span>Nama kantor</span><span class="in"><input data-set="org" maxlength="100" value="${esc(s.org || '')}" placeholder="Muncul di menu samping dan kepala laporan"></span></label>
    <div class="field"><span id="accentLabel">Warna tema</span><div class="swatches" role="radiogroup" aria-labelledby="accentLabel">${Object.entries(ACCENTS).map(([k, v]) =>
      `<button type="button" role="radio" class="swatch" data-accent-pick="${k}" aria-checked="${k === a}" tabindex="${k === a ? 0 : -1}"><i aria-hidden="true"></i><span>${v.name}</span></button>`).join('')}</div></div></fieldset>`;
}
/** Menerapkan pengaturan bersama yang sudah dimuat/tersimpan ke tampilan. */
function applySettings(s) { applyAccent(accentName(s?.accent)); applyOffice((s?.org || '').trim()); }
async function saveSettings(s) {
  try { await flush(); lib = await call('save_settings', { settings: s }); applySettings(lib.settings); toast('Pengaturan tersimpan'); }
  catch (x) { applySettings(lib.settings); oops(x); }
}
function pickAccent(k) {
  if (!ACCENTS[k]) return;
  applyAccent(k); $(`[data-accent-pick="${k}"]`)?.focus();
  if (k !== accentName(lib.settings.accent)) saveSettings({ ...lib.settings, accent: k });
}
document.addEventListener('click', e => { const b = e.target.closest?.('[data-accent-pick]'); if (b) pickAccent(b.dataset.accentPick); });
document.addEventListener('keydown', e => {
  const b = e.target.closest?.('[data-accent-pick]'); if (!b) return;
  const keys = Object.keys(ACCENTS), i = keys.indexOf(b.dataset.accentPick);
  const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: keys.length - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault(); pickAccent(keys[(to + keys.length) % keys.length]);
});
document.addEventListener('input', e => { if (e.target.dataset?.set === 'org') applyOffice(e.target.value.trim().slice(0, 100)); });

/* ---------- paper ---------- */
function paper(r) {
  const s = lib.settings, v = r.review, a = assess(r, s), p = r.identities[0] || {}, t = a.t, blank = or('', 'Belum diisi');
  const due = f => f.arrears_principal + f.arrears_margin;
  const line = f => `<tr><td>${esc(f.lender)}<small>${esc(f.akad || f.nature)}${f.page ? ' · hlm. ' + f.page : ''}</small></td><td>${esc(day(f.due))}</td><td class="n">${rupiah(f.limit)}</td><td class="n">${rupiah(f.balance)}</td><td class="n">${rupiah(due(f))}</td><td class="n">${rupiah(f.penalty)}</td><td>${f.days}</td><td>${f.kol || '—'}</td><td>${esc(f.condition)}</td></tr>`;
  return `<header><div><b>${esc(s.org || s.institution || 'Laporan analisis')}</b><h1>Ringkasan hasil SLIK</h1></div><p>No. laporan ${or(r.report_no)}<br>Tanggal hasil ${or(day(r.result_date))}<br>Dicetak ${day(new Date().toLocaleDateString('sv'))}</p></header>
  ${r.sample ? '<p class="warn">Data contoh, bukan debitur sungguhan.</p>' : ''}${r.parts.length < r.total_parts ? `<p class="warn">Belum lengkap: ${r.parts.length} dari ${r.total_parts} bagian.</p>` : ''}
  <h2>${esc(r.name)}</h2>${facts([['No. identitas', or(r.id_no)], ['NPWP', or(p.npwp)], bornRow(r, p), [r.company ? 'Bidang usaha' : 'Pekerjaan', or(p.job)], ['Alamat', or(p.address)], ['Data per', or(day(r.data_position))]])}
  ${pdfNote(r)}
  <p class="verdict">${verdict(r)}</p>
  ${r.facilities.length ? `<h3>Fasilitas</h3><table><thead><tr><th>Pelapor / akad</th><th>Jatuh tempo</th><th class="n">Plafon${r.recap ? ' awal' : ''}</th><th class="n">Baki debet</th><th class="n">${r.recap ? 'Tgk. bunga' : 'Tunggakan'}</th><th class="n">Denda</th><th>Hari</th><th>Kol</th><th>Kondisi</th></tr></thead><tbody>${r.facilities.map(line).join('')}</tbody>
  <tfoot><tr><td colspan="2">Jumlah berjalan</td><td class="n">${rupiah(t.limit)}</td><td class="n">${rupiah(t.balance)}</td><td class="n">${rupiah(t.arrears)}</td><td class="n">${rupiah(t.penalty)}</td><td colspan="3"></td></tr></tfoot></table>
  <h3>Riwayat 24 bulan</h3>${chart(r, true)}${legend}` : ''}
  ${r.facilities.some(f => f.collateral.length) ? `<h3>Agunan</h3>${tabCollateral(r)}` : ''}
  <div class="keep"><h3>Analisis pembiayaan</h3>${facts([['Penghasilan per bulan', a.income ? rupiah(a.income) : blank], ['Pengajuan', v.ask_amount ? `${rupiah(v.ask_amount)}, ${v.ask_tenor || 0} bulan, margin ${pct(v.ask_margin)}` : blank], [r.recap ? 'Angsuran berjalan' : 'Angsuran berjalan (estimasi)', rupiah(t.installment)], ['Angsuran pengajuan', rupiah(a.ask)]])}
  <table><tbody>${a.checks.map(c => `<tr><td>${c.name}<small>${c.limit}</small></td><td>${c.got}</td><td>${mark(c)}</td></tr>`).join('')}</tbody></table>
  <p><b>Status:</b> ${statusOf(r)}</p>${v.note ? `<p class="pnote"><b>Catatan:</b> ${esc(v.note)}</p>` : ''}
  <div class="signs"><p>Analis<span>${esc(s.analyst)}</span></p><p>Menyetujui<span></span></p></div></div>`;
}

/* ---------- actions ---------- */
let toastTimer;
function toast(html, bad) {
  const el = $('#toast'); el.innerHTML = html; el.className = bad ? 'on bad' : 'on';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = ''; }, bad ? 9000 : 4000);
}
const oops = e => toast(esc(typeof e === 'string' ? e : 'Terjadi kesalahan. Coba sekali lagi.'), true);
function confirmed(title, text, yes) {
  const d = $('#ask'); $('h2', d).textContent = title; $('p', d).textContent = text; $('.main', d).textContent = yes; d.returnValue = 'no'; d.showModal();
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue === 'yes'), { once: true }));
}
// PDFs that still wait for their password keep a button in the side column.
let locked = [];
function drawLocked() {
  $('#locked').innerHTML = locked.map((f, i) => `<div><span>${esc(f.file)}<small>PDF berpassword</small></span><button data-unlock="${i}">Masukkan password</button></div>`).join('');
}
function askPassword(file, wrong) {
  const d = $('#pass'), inp = $('.in input', d), see = $('.see input', d);
  $('b', d).textContent = file; $('.wrong', d).textContent = wrong ? 'Password salah. Periksa huruf besar dan kecilnya, lalu coba lagi.' : '';
  if (!wrong) { inp.value = ''; see.checked = false; inp.type = 'password'; }
  d.returnValue = ''; d.showModal(); inp.focus(); inp.select();
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue === 'yes' ? inp.value : null), { once: true }));
}
$('#pass .see input').addEventListener('change', e => { $('#pass .in input').type = e.target.checked ? 'text' : 'password'; });
$('#pass [type=button]').addEventListener('click', () => $('#pass').close(''));
async function openPdfs(res) {
  if (!res?.pdfs.length) return res;
  let known; // files from one download often share a password; it is forgotten afterwards
  for (const [i,f] of res.pdfs.entries()) {
    const bad = message => res.results.push({ file: f.file, ok: false, message });
    locked = locked.filter(x => x.path !== f.path);
    try {
      const progress = (n, total) => {
        const el = $('#reading');
        el.hidden = false;
        const label = res.pdfs.length > 1 ? `PDF ${i+1} dari ${res.pdfs.length}` : 'Membaca PDF';
        $('span', el).textContent = `${label} · halaman ${n} dari ${total}`;
        $('progress', el).max = total;
        $('progress', el).value = n;
      };
      const bytes = new Uint8Array(await call('read_pdf', { path: f.path }));
      let got = await readPdf(bytes, known, progress), wrong = false;
      while (got.locked) {
        const p = await askPassword(f.file, wrong); if (p === null) break;
        got = await readPdf(bytes, p, progress); wrong = true; if (!got.locked) known = p;
      }
      if (got.locked) { locked.push(f); bad('masih terkunci. Tekan Masukkan password di kolom kiri untuk membukanya.'); }
      else if (got.error) bad(got.error);
      else { const r = await call('import_pdf', { file: f.file, path: f.path, data: got.data, notes: got.notes }); res.library = r.library; res.results.push(...r.results); }
    } catch (e) { bad(typeof e === 'string' ? e : 'PDF ini tidak bisa dibaca.'); }
    finally { $('#reading').hidden = true; }
  }
  $('#pass .in input').value = ''; drawLocked();
  return res;
}
async function unlock(f) {
  if (busy) return; busy = true;
  try { await flush(); imported(await openPdfs({ library: lib, results: [], pdfs: [f] })); } catch (e) { oops(e); } finally { busy = false; }
}
function imported(res) {
  if (!res) return;
  lib = res.library;
  const good = res.results.filter(x => x.ok), bad = res.results.filter(x => !x.ok);
  if (good.length) {
    for (const result of good) seen.add(result.id);
    resetHistory();
    show(good[0].id);
  } else drawList();
  const g = good.length > 3 ? `${good.length} hasil dibuka` : good.map(x => esc(x.message)).join('<br>');
  toast([g, ...bad.slice(0, 4).map(x => `<b>${esc(x.file)}</b>: ${esc(x.message)}`), bad.length > 4 ? `dan ${bad.length - 4} file lain gagal dibuka` : ''].filter(Boolean).join('<br>'), bad.length > 0);
}
// Edits save themselves; the queue is emptied before anything reads or replaces the library.
let pending = null, timer;
function touch(r) { if (pending && pending !== r.id) flush(); pending = r.id; clearTimeout(timer); timer = setTimeout(flush, 400); }
async function flush() {
  clearTimeout(timer);
  const r = lib.reports.find(x => x.id === pending); pending = null;
  if (r) {
    try { await call('save_review', { id: r.id, review: r.review }); }
    catch (e) { pending ??= r.id; oops(e); return false; }
  }
  return true;
}
function resetHistory() {
  query = $('#find').value = '';
  historyFilters = newFilters();
  $('#list').scrollTop = 0;
}
function clearSession() {
  seen.clear();
  resetRequests();
  resetHistory();
  sort = { by: 'result_date', up: false };
  locked = [];
  drawLocked();
  clearTimeout(toastTimer);
  $('#toast').className = '';
  $('#toast').replaceChildren();
  $('#pass .in input').value = '';
  $('#pass b').textContent = '';
  $('#drop').hidden = $('#reading').hidden = true;
  show(null);
  $('#main [data-do=open]').focus({preventScroll:true});
}
let busy = false;
async function act(name) {
  if (busy) return; busy = true;
  try {
    if (!await flush()) return;
    if (name === 'clear') { clearSession(); return; }
    const r = cur();
    if (name === 'open' && !isStaff()) return;
    if (name === 'open') imported(await openPdfs(await call('pick_files')));
    if (name === 'sample') { lib = await call('load_sample'); resetHistory(); show(lib.reports.find(x => x.sample)?.id); }
    if (name === 'unsample') { lib = await call('remove_sample'); draw(true); toast('Data contoh disingkirkan'); }
    if (name === 'original' && r) { const f = await call('download_original', { id: r.id }); if (f) toast(`${esc(f)} tersimpan`); }
    if (['print','pdf','pdfall'].includes(name)) {
      const all = name === 'pdfall';
      if (!all && (!r || needsReopen(r))) return;
      call('catat', { aksi: name === 'print' ? 'cetak' : 'ekspor-pdf', rincian: all ? 'Rekap semua debitur' : r.name }).catch(() => {});
      openReports({ report: all ? null : r, rows: reportRows(), settings: lib.settings, paper, statusOf, call, toast });
    }
    if (name === 'excel' || name === 'excelall') {
      const one = name === 'excel';
      const f = await call('export_excel', { ids: one ? [r.id] : lib.reports.filter(x => !needsReopen(x)).map(x => x.id), name: one ? `SLIK ${r.name}` : 'Rekap SLIK' });
      if (f) toast(`${esc(f)} tersimpan`);
    }
    if (name === 'remove' && await confirmed(`Hapus ${r.name}?`, 'Hasil SLIK dan catatan Anda untuk debitur ini akan dihapus dari aplikasi. File aslinya tetap ada.', 'Hapus debitur')) {
      lib = await call('remove_report', { id: r.id }); show(null); toast(`${esc(r.name)} dihapus`);
    }
  } catch (e) { oops(e); } finally { busy = false; }
}
function show(next, section='ringkasan') {
  flush(); id = next; view = 'baca'; tab = section;
  if (id) seen.add(id);
  loanFilters = newFilters(); opened.clear(); draw();
  $('#list [aria-current]')?.scrollIntoView({block:'nearest'});
}
function showFacilities(filters) {
  loanFilters = filters;
  tab = 'riwayat';
  opened.clear();
  draw(true);
  const focus = $('#panel [aria-pressed=true]') || $('#panel [data-options]');
  focus?.focus({preventScroll:true});
  if (focus && focus.getBoundingClientRect().bottom > innerHeight - 100) $('.tabs').scrollIntoView({block:'start'});
}
const parse = s => { const n = parseFloat(s.replace(/[^\d,]/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

document.addEventListener('click', e => {
  const b = e.target.closest('button, tr[data-row]'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'open') act('open');
  else if (b.id === 'historyReset') { historyFilters = newFilters(); drawList(); $('#historyFilter').focus(); }
  else if (d.options === 'history') chooseFilters(historyFilters,null, filters => {
    historyFilters = filters; drawList(); $('#list').scrollTop = 0;
  });
  else if (d.options === 'loans') chooseFilters(loanFilters,cur(),showFacilities);
  else if (d.mode) applyTheme(d.mode);
  else if (d.unlock) unlock(locked[+d.unlock]);
  else if (d.do) act(d.do);
  else if (d.id || d.row) show(d.id || d.row);
  else if (d.go) { flush(); view = d.go; draw(); if (d.phase !== undefined) { presetPhase(d.phase); draw(true); } }
  else if (d.lender) showFacilities({ ...newFilters(), scope:'active', lender:d.lender });
  else if (d.filter || d.clear) showFacilities({ ...newFilters(), scope:d.filter || 'all', order:d.clear ? 'original' : loanFilters.order });
  else if (d.tab) { tab = d.tab; draw(true); $(`#t-${tab}`).focus(); }
  else if (d.fac) { const i = +d.fac; if (!opened.delete(i)) opened.add(i); draw(true); $(`[data-fac="${i}"]`).focus(); }
  else if (d.sort) { sort = { by: d.sort, up: sort.by === d.sort ? !sort.up : d.sort === 'name' }; draw(true); $(`[data-sort="${d.sort}"]`).focus(); }
});
document.addEventListener('keydown', e => {
  if (e.target.dataset?.tab && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    const k = Object.keys(TABS); tab = k[(k.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : k.length - 1)) % k.length]; draw(true); $(`#t-${tab}`).focus();
  }
  if (e.ctrlKey && !e.repeat && !$('dialog[open]')) {
    const k = e.key.toLowerCase();
    if (k === 'o') { e.preventDefault(); if (isStaff()) act('open'); }
    if (k === 'p') {
      e.preventDefault();
      if (view === 'baca' && cur()) act('print');
      if (view === 'rekap' && reportRows().length) act('pdfall');
    }
    if (k === 'f' && (view === 'pengajuan' || lib.reports.length)) { e.preventDefault(); ($('#reqSearch') || $('#find')).select(); }
  }
});
document.addEventListener('input', e => {
  const el = e.target, d = el.dataset, r = cur();
  if (el.id === 'find') { query = el.value.trim(); drawList(); return; }
  if (d.set || !r) return;
  if ('money' in d || d.inst) { // keep the thousands dots while typing
    const right = el.value.length - el.selectionEnd, n = digits(el.value).slice(0, 15);
    el.value = n ? Number(n).toLocaleString('id-ID') : '';
    const at = Math.max(0, el.value.length - right); el.setSelectionRange(at, at);
  }
  if (d.num) r.review[d.num] = 'money' in d ? +digits(el.value) : parse(el.value);
  else if (d.inst) {
    const { [d.inst]: _, ...rest } = r.review.installments;
    r.review.installments = el.value ? { ...rest, [d.inst]: +digits(el.value) } : rest;
    const how = $('small', el.closest('.field')), f = r.facilities.find(x => keyOf(r, x) === d.inst);
    how.textContent = el.value ? 'angka Anda' : estimate(r, f).how;
  } else if (d.rev) r.review[d.rev] = el.value;
  else return;
  touch(r); figures();
  if (d.inst) $('.sums').innerHTML = sums(r);
  if (d.rev === 'status') drawList();
});
document.addEventListener('change', async e => {
  if (e.target.id === 'theme') { applyTheme(e.target.value); return; }
  const k = e.target.dataset.set; if (!k) return;
  const s = { ...lib.settings }, v = e.target.value;
  s[k] = k === 'max_dsr' ? Math.min(100, Math.max(1, parse(v) || 40)) : k.startsWith('max_kol') ? +v : v.trim();
  if (k === 'max_dsr') e.target.value = String(s[k]).replace('.', ',');
  if (k === 'org') { s.org = s.org.slice(0, 100); s.institution = s.org; e.target.value = s.org; }
  await saveSettings(s);
});
document.addEventListener('mouseover', e => {
  const c = e.target.closest?.('[data-tip]'), tip = $('#tip'); tip.hidden = !c; if (!c) return;
  tip.textContent = c.dataset.tip; const b = c.getBoundingClientRect(), w = tip.offsetWidth;
  tip.style.left = Math.min(innerWidth - w - 8, Math.max(8, b.left + b.width / 2 - w / 2)) + 'px'; tip.style.top = b.top - tip.offsetHeight - 6 + 'px';
});
window.addEventListener('blur', () => { if (pending) flush(); });

T.event.listen('tauri://drag-enter', () => { $('#drop').hidden = !isStaff() || !session.started || !!$('dialog[open]'); });
T.event.listen('tauri://drag-leave', () => { $('#drop').hidden = true; });
T.event.listen('tauri://drag-drop', async e => {
  $('#drop').hidden = true;
  if (busy || $('dialog[open]') || !e.payload.paths?.length || !isStaff() || !session.started) return;
  busy = true;
  try {
    await flush();
    const res = await openPdfs(await call('import_paths', { paths: e.payload.paths }));
    // Di antrean/beranda: hasil langsung ditautkan ke pengajuan yang No. ID-nya sama.
    if (['queue', 'beranda'].includes(view)) { lib = res.library; res.results.filter(x => x.ok).forEach(x => seen.add(x.id)); await refreshAll(); await linkResults(res.results); }
    else imported(res);
  } catch (x) { oops(x); } finally { busy = false; }
});

async function importForRequest() {
  if (busy || !await flush()) return;
  busy = true;
  try {
    const result=await openPdfs(await call('pick_files'));
    if(!result) return;
    lib=result.library;
    result.results.filter(item=>item.ok).forEach(item=>seen.add(item.id));
    resetHistory(); draw(true);
    return result.results;
  } finally { busy = false; }
}
async function refreshAll() {
  const s = await call('load'); lib = s.library; originals = s.originals || {}; applySettings(lib.settings);
  if (!cur()) id = null;
  draw(true);
}
const services = { call, toast, draw: () => draw(true), reports: () => reportRows(), settings: () => lib.settings, user, mode: () => session.mode,
  originals: () => originals, refresh: refreshAll, importResult: importForRequest, view: show, list: () => { view = 'pengajuan'; draw(); } };
function gate(html) {
  $('#app').classList.add('gate');
  $('#main').innerHTML = html;
  $('#main input')?.focus();
}
function showLogin(error) { session.started = false; gate(loginPage(session, error)); }
function showPassword(forced) { gate(passwordPage(forced)); passForced = forced; }
let passForced = false;
async function logout() {
  await flush();
  session = await call('logout'); lib = { reports: [], settings: {} }; originals = {}; id = null; session.started = false;
  clearTimeout(toastTimer); $('#toast').className = ''; $('#toast').replaceChildren(); seen.clear();
  $('#menu').dataset.role = '';
  showLogin('');
}
async function start() {
  if (isDb() && session.user?.ganti_sandi) { showPassword(true); return; }
  $('#app').classList.remove('gate');
  const s = await call('load'); lib = s.library; originals = s.originals || {}; applySettings(lib.settings);
  await initRequests(services);
  session.started = true;
  if (isDb()) view = 'beranda';
  if (START.view) {
    const [v, t, n] = START.view.split(':');
    if (v === 'rekap' || v === 'atur') view = v; else if (TABS[t]) tab = t;
    if (n || (START.shot && v !== 'kosong')) id = lib.reports[Number(n || 0)]?.id;
    if (v === 'rinci') { tab = 'riwayat'; opened.add(0); }
  }
  draw(); if (s.notice) toast(esc(s.notice), true);
}
document.addEventListener('submit', async e => {
  const f = e.target;
  if (f.id !== 'loginForm' && f.id !== 'passForm') return;
  e.preventDefault();
  const wrong = $('.wrong', f), go = $('button[type=submit]', f);
  wrong.textContent = ''; go.disabled = true;
  try {
    if (f.id === 'loginForm') {
      session = await call('login', { login: f.elements.login.value, sandi: f.elements.sandi.value });
      await start();
    } else {
      if (f.elements.new.value !== f.elements.again.value) throw 'Sandi baru dan ulangannya berbeda.';
      session = await call('change_password', { old: f.elements.old.value, new: f.elements.new.value });
      toast('Sandi diganti');
      if (passForced) await start(); else { $('#app').classList.remove('gate'); draw(); }
    }
  } catch (x) { wrong.textContent = typeof x === 'string' ? x : 'Belum berhasil. Coba lagi.'; f.elements.sandi && (f.elements.sandi.value = ''); }
  finally { go.disabled = false; }
});
$('#logout').addEventListener('click', () => logout().catch(oops));
initAkses({ call, toast, draw: () => draw(true), session: () => session, logout, refresh: refreshAll, showPassword, confirm: confirmed });
initUpdate({ toast, flush: () => flush().catch(() => false) });
(async () => {
  try {
    session = await call('session');
    if (isDb() && !session.user) showLogin('');
    else await start();
  } catch (e) { oops(e); }
  if (START.shot) { let n = 0; const tick = () => ++n < 120 ? requestAnimationFrame(tick) : call('frames_drawn'); requestAnimationFrame(tick); }
})();
