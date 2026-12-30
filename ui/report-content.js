import { KOL, day, estimate, keyOf, months, pct, rupiah, totals, worst, assess } from './calc.js';
import { esc, sourceNote } from './summary.js';

export const models = [
  { id: 1, name: 'Riwayat 24 bulan', paper: 'legal' },
  { id: 2, name: 'Rincian kredit', paper: 'legal' },
  { id: 3, name: 'Kredit dan agunan', paper: 'legal' },
  { id: 4, name: 'Rekap per pelapor', paper: 'a4' },
  { id: 5, name: 'Daftar agunan', paper: 'letter' },
  { id: 6, name: 'Rekap kolektibilitas', paper: 'letter' },
  { id: 7, name: 'Analisis lengkap', paper: 'a4' },
];
export const portfolio = { id: 0, name: 'Rekap semua debitur', paper: 'letter' };
const value = s => esc(s || '—');
const dateLabel = s => value(day(s));
const moneyCell = n => `<td class="amount">${n == null ? '—' : rupiah(n)}</td>`;
const heading = (labels, numbers = []) => `<thead><tr>${labels.map((label, i) =>
  `<th${numbers.includes(i) ? ' class="numeric"' : ''}>${label}</th>`).join('')}</tr></thead>`;
const join = strings => strings.filter(Boolean).map(esc).join(' · ') || '—';
const quality = k => k ? `${k} · ${KOL[k]}` : 'Tidak tercatat';
const label = r => r.recap ? 'bersaldo' : 'aktif';

function header(model, settings, r) {
  const today = day(new Date().toLocaleDateString('sv'));
  return `<header class="reportHead"><div><b>${esc(settings.org || settings.institution || 'Rekap SLIK & Ideb Management')}</b>
    <h1>${model.name}</h1></div><div class="reportStamp">${model.id ? 'Report ' + model.id + ' · ' : ''}Dicetak ${today}
    ${r ? `<br>No. laporan ${value(r.report_no)}<br>Tanggal hasil ${dateLabel(r.result_date)}` : ''}</div></header>`;
}

function debtor(r, includeClosed, role) {
  const p = r.identities[0] || {};
  const scope = includeClosed ? 'Semua fasilitas' : 'Fasilitas ' + label(r);
  const id = r.company ? 'Identitas' : 'NIK';
  return `<div class="reportIdentity"><div><h2>${role ? role + ' · ' : ''}${esc(r.name)}${r.sample ? ' (contoh)' : ''}</h2>
    <div>${id} ${value(r.id_no)} · ${r.company ? 'Badan usaha' : 'Perorangan'} · ${r.recap ? 'Riwayat s.d.' : 'Posisi data'} ${dateLabel(r.data_position)}</div>
    ${p.job || p.workplace ? `<div>${r.company ? 'Bidang usaha' : 'Pekerjaan'} · ${join([p.job,p.workplace])}</div>` : ''}</div>
    <div class="reportStamp">${role === 'Pasangan' ? `No. laporan ${value(r.report_no)} · ${dateLabel(r.result_date)}<br>` : ''}${scope}<br>${totals(r).count} ${label(r)} dari ${r.facilities.length} fasilitas</div></div>
    ${r.parts.length < r.total_parts ? `<p class="warn">Laporan belum lengkap. Tersedia ${r.parts.length} dari ${r.total_parts} bagian.</p>` : ''}
    ${sourceNote(r)}`;
}

function sumLoans(loans) {
  const sum = key => loans.reduce((n, f) => n + f[key], 0);
  return `<td class="amount">${loans.length}</td>${moneyCell(sum('limit_initial'))}${moneyCell(sum('balance'))}`;
}

function qualityTable(loans, compact = false) {
  const ranges = compact ? [[1],[2],[3,4,5]] : [[1],[2],[3],[4],[5]];
  if (loans.some(f => !f.kol)) ranges.push([0]);
  const rows = ranges.map(range => {
    const group = loans.filter(f => range.includes(f.kol));
    const caption = range.length > 1 ? '3–5 · NPL' : quality(range[0]);
    return `<tr><td>${caption}</td>${sumLoans(group)}</tr>`;
  }).join('');
  return `<section class="reportGroup"><h3>Kredit menurut kolektibilitas</h3>
    <table>${heading(['Kolektibilitas','Jumlah rekening','Plafon awal','Baki debet'],[1,2,3])}<tbody>${rows}
    <tr class="grand"><td>Total</td>${sumLoans(loans)}</tr></tbody></table></section>`;
}

function historyGrid(f, periods) {
  if (!periods.length || !f.history.length) return '<p>Riwayat bulanan tidak tersedia.</p>';
  const byMonth = new Map(f.history.map(h => [h.ym, h]));
  const year = slice => `<tr><th>Periode</th>${slice.map(m => `<th>${dateLabel(m)}</th>`).join('')}</tr>
    <tr><td>Kol / hari</td>${slice.map(m => {
      const h = byMonth.get(m);
      return `<td class="grade${h?.kol || 0}">${h ? h.kol + ' / ' + h.days : '—'}</td>`;
    }).join('')}</tr>`;
  return `<table class="historyGrid"><tbody>${year(periods.slice(0,12))}${year(periods.slice(12))}</tbody></table>`;
}

function collateral(f, r) {
  return f.collateral.map(item =>
    `${value(item.kind)}${!r.recap && item.value ? ' · ' + rupiah(item.value) : ''}`
  ).join('<br>') || '—';
}

function installment(r, f) {
  if (!f.active) return '—';
  const entered = r.review.installments[keyOf(r, f)];
  const origin = entered != null ? 'Analis' : f.installment != null ? 'Laporan' : 'Estimasi';
  return `${rupiah(entered ?? estimate(r, f).value)}<small>${origin}</small>`;
}

function tenor(f) {
  const start = /^(\d{4})-(\d\d)/.exec(f.start);
  const end = /^(\d{4})-(\d\d)/.exec(f.due);
  if (!start || !end) return '—';
  const n = (+end[1] - +start[1]) * 12 + Number(end[2]) - Number(start[2]);
  return n >= 0 ? n + ' bln' : '—';
}

function loanTable(r, loans, model) {
  const periods = model === 1 ? months(r) : [];
  const withCollateral = model === 3;
  const end = withCollateral ? ['Kolektibilitas / kondisi', 'Agunan dan informasi kredit']
    : ['Kol / hari tunggakan', 'Tgk. bunga / denda','Restruk.','Informasi kredit'];
  const cols = ['No.', 'Pelapor / fasilitas', 'Mulai / jatuh tempo','Plafon awal / baki debet',
    'Jangka / bunga','Angsuran per bulan', ...end];
  const rows = loans.map((f,i) => {
    const info = join([f.credit_info, f.purpose, f.akad]);
    const detail = withCollateral
      ? `<td>${quality(f.kol)}<small>${value(f.condition)} · ${f.days} hari</small></td>
         <td>${collateral(f,r)}<small>${info}</small></td>`
      : `<td>${quality(f.kol)}<small>${f.days} hari · ${value(f.condition)}</small></td>
         <td class="amount">${rupiah(f.arrears_margin)}<small>${rupiah(f.penalty)}</small></td>
         <td>${f.restructures} kali${f.restructure_date ? `<small>${dateLabel(f.restructure_date)}</small>` : ''}</td><td>${info}</td>`;
    return `<tbody class="facilityBlock"><tr><td>${i+1}</td>
      <td><b>${value(f.lender)}</b><small>${join([f.nature || f.kind, f.page && 'hlm. ' + f.page])}</small></td>
      <td>${dateLabel(f.start)}<small>${dateLabel(f.due)}</small></td>
      <td class="amount">${rupiah(f.limit_initial)}<small>${rupiah(f.balance)}</small></td>
      <td>${tenor(f)}<small>${pct(f.rate)}</small></td>
      <td class="amount">${installment(r,f)}</td>${detail}</tr>
      ${model === 1 ? `<tr><td colspan="${cols.length}" class="gridSlot">${historyGrid(f, periods)}</td></tr>` : ''}</tbody>`;
  }).join('');
  return `<table class="loans">${heading(cols,withCollateral ? [3,5] : [3,5,7])}${rows}</table>`;
}

function lenderTable(loans) {
  const groups = new Map();
  for (const f of loans) {
    const key = JSON.stringify([f.lender, f.kol, f.condition]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const sorted = [...groups.values()].sort(([a],[b]) => a.lender.localeCompare(b.lender,'id') || a.kol - b.kol);
  const rows = sorted.map((group, i) => {
    const [f] = group;
    return `<tr><td>${i+1}</td><td>${value(f.lender)}</td><td>${value(f.condition)}</td>
      <td>${quality(f.kol)}</td>${sumLoans(group)}</tr>`;
  }).join('');
  return `<table>${heading(['No.','Pelapor','Kondisi','Kolektibilitas','Rekening','Plafon awal','Baki debet'],[4,5,6])}
    <tbody>${rows}<tr class="grand"><td colspan="4">Total</td>${sumLoans(loans)}</tr></tbody></table>`;
}

function collateralTable(r, loans) {
  const rows = loans.map((f, i) => `<tr><td>${i+1}</td><td>${value(f.lender)}<small>${dateLabel(f.start)}</small></td>
    ${moneyCell(f.limit_initial)}${moneyCell(f.balance)}<td>${quality(f.kol)}<small>${value(f.condition)}</small></td>
    <td>${f.collateral.map(a => join([a.kind,a.proof])).join('<br>') || '—'}</td>
    <td class="amount">${f.collateral.map(a => !r.recap && a.value ? rupiah(a.value) : '—').join('<br>') || '—'}</td></tr>`).join('');
  const sum = key => loans.reduce((n, f) => n + f[key], 0);
  return `<table>${heading(['No.','Pelapor / mulai','Plafon awal','Baki debet','Kol / kondisi','Agunan / bukti','Nilai agunan'],[2,3,6])}
    <tbody>${rows}<tr class="grand"><td colspan="2">Total ${loans.length} fasilitas</td>
    ${moneyCell(sum('limit_initial'))}${moneyCell(sum('balance'))}<td colspan="3"></td></tr></tbody></table>`;
}

function analysis(r, settings, partner) {
  const a = assess(r, settings);
  const existing = a.t.installment + (partner ? totals(partner).installment : 0);
  const monthly = existing + a.ask;
  const v = r.review;
  const proposal = v.ask_amount ? rupiah(v.ask_amount) : '—';
  return `<section class="reportGroup"><h3>Pengajuan dan catatan analis</h3>
    <table>${heading(['Permohonan','Tenor / margin','Angsuran baru','Angsuran berjalan','Penghasilan pemohon','Sisa setelah angsuran','DSR'],[3,4,5])}
    <tbody><tr><td>${proposal}</td><td>${v.ask_tenor ? v.ask_tenor + ' bln · ' + pct(v.ask_margin) : '—'}</td>
    <td>${a.ask ? rupiah(a.ask) : '—'}</td>${moneyCell(existing)}${moneyCell(a.income || null)}
    ${moneyCell(a.income ? a.income - monthly : null)}<td>${a.income ? pct(monthly / a.income * 100) : '—'}</td></tr></tbody></table>
    ${partner ? '<p>Angsuran berjalan mencakup kewajiban pemohon dan pasangan. DSR memakai penghasilan yang diisi pada pemohon.</p>' : ''}
    <p class="pnote"><b>Deviasi dan catatan</b> · ${value(v.note)}</p></section>`;
}

function signature(settings, full) {
  const people = full ? ['Petugas SLIK','Pembuat','Pemeriksa','Mengetahui'] : ['Petugas SLIK'];
  return `<div class="signatures">${people.map(p => `<div>${p}<div>${p === 'Pembuat' || !full ? esc(settings.analyst) : ''}</div></div>`).join('')}</div>`;
}

function details(r, model, includeClosed, role) {
  const loans = r.facilities.filter(f => includeClosed || f.active);
  const start = debtor(r, includeClosed, role);
  if (!loans.length) return start + '<p>Tidak ada fasilitas untuk pilihan ini.</p>';
  if (model === 4) return start + lenderTable(loans);
  if (model === 5) return start + collateralTable(r,loans);
  if (model === 6) return start + qualityTable(loans);
  const w = worst(r), t = totals(r);
  return start + loanTable(r,loans,model) + `<div class="rollup">
    ${qualityTable(loans,model===3)}
    <section><h3>Ringkasan fasilitas</h3>
      <p>Baki debet ${label(r)} <b>${rupiah(t.balance)}</b></p>
      <p>Angsuran berjalan per bulan <b>${rupiah(t.installment)}</b></p>
      <p>Terburuk 24 bulan (semua fasilitas) <b>${quality(w.kol)} ${w.ym ? '(' + dateLabel(w.ym) + ')' : ''}</b></p>
      <p>Tunggakan ${r.recap ? 'bunga' : 'pokok dan bunga'} <b>${rupiah(t.arrears)}</b> · Denda <b>${rupiah(t.penalty)}</b></p>
    </section></div>`;
}

function allReports(rows, statusOf) {
  const body = rows.map((r, i) => {
    const t = totals(r);
    const check = r.parts.length < r.total_parts || r.notes.length ||
      (r.reported_balance != null && Math.abs(t.balance - r.reported_balance) >= .005);
    return `<tr><td>${i+1}</td><td><b>${value(r.name)}</b>${r.sample ? ' (contoh)' : ''}<small>${value(r.id_no)}</small></td>
      <td>${dateLabel(r.result_date)}<small>${value(r.report_no)}</small></td><td>${t.count}</td>
      ${moneyCell(t.balance)}${moneyCell(t.installment)}<td>${quality(worst(r).kol)}</td>
      <td>${statusOf(r)}${check ? '<small>Periksa sumber</small>' : ''}</td></tr>`;
  }).join('');
  return `<table>${heading(['No.', 'Debitur / identitas','Tanggal / laporan','Berjalan','Baki debet','Angsuran / bulan','Terburuk 24 bln','Status'],[4,5])}
    <tbody>${body}</tbody></table><p>Angsuran mengikuti input analis, nilai laporan, atau estimasi sesuai data yang tersedia.</p>`;
}

export function content(context, model, includeClosed, partner) {
  const { report, rows, settings, statusOf, paper } = context;
  if (!report) return header(model,settings) + allReports(rows,statusOf);
  if (model.id === 7) return paper(report);
  const full = model.id <= 3;
  let html = header(model,settings,report) + details(report,model.id,includeClosed,partner ? 'Pemohon' : '');
  if (partner) {
    html += details(partner,model.id,includeClosed,'Pasangan');
    html += `<p class="grand joint">Baki debet berjalan gabungan · ${rupiah(totals(report).balance + totals(partner).balance)}</p>`;
  }
  if (full) html += analysis(report,settings,partner);
  return html + signature(settings,full);
}
