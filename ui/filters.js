import { totals } from './calc.js';
import { esc, icon } from './summary.js';

export const newFilters = () => ({ scope: 'all', order: 'original', lender: '' });
export const lenderOf = f => f.lender || 'Pelapor tidak tercatat';

// A zero balance in a printed recap is not a statement of settlement.
export function isPaid(f) {
  if (f.active || f.written_off) return false;
  const s = (f.condition || '').trim().toLowerCase();
  if (/\b(belum|tidak|bukan)\b/.test(s)) return false;
  return /^(?:0?2\s*[-.:]?\s*)?(?:fasilitas\s+)?(?:lunas|dilunasi|pelunasan)\b/.test(s) || /^0?2$/.test(s);
}

const historyScopes = {
  all: 'Semua riwayat', session: 'Dibuka dalam sesi ini',
  active: 'Ada fasilitas aktif', paid: 'Ada fasilitas lunas',
  inactive: 'Tanpa fasilitas aktif', late: 'Kol 2–5 atau menunggak saat ini',
};
const historyOrders = {
  original: 'Terakhir ditambahkan', newest: 'Tanggal hasil terbaru', oldest: 'Tanggal hasil terlama',
  az: 'Nama A–Z', za: 'Nama Z–A', balance: 'Baki debet terbesar',
};
const loanScopes = {
  all: 'Semua', active: 'Aktif', paid: 'Lunas',
  closed: 'Semua nonaktif', late: 'Kol 2–5 atau menunggak',
};
const loanOrders = {
  original: 'Urutan laporan', az: 'Pelapor A–Z', za: 'Pelapor Z–A', balance: 'Baki debet terbesar',
  limit: 'Plafon awal terbesar', kol: 'Kolektibilitas terburuk', days: 'Hari tunggakan terbanyak',
  due: 'Jatuh tempo terdekat',
};

function matchesLoan(f, scope) {
  if (scope === 'active') return f.active;
  if (scope === 'paid') return isPaid(f);
  if (scope === 'closed') return !f.active;
  if (scope === 'late') return f.active && (f.kol > 1 || f.days > 0);
  return true;
}
const compareNames = new Intl.Collator('id', { numeric: true, sensitivity: 'base' }).compare;
const dateOrder = (a,b,dir=1) => a && b ? dir * a.localeCompare(b) : Number(!a) - Number(!b);

export function historyRows(reports, query, filters, session) {
  const q = query.trim().toLowerCase();
  const {scope,order} = filters;
  const rows = reports.filter(r => {
    if (q && ![r.name,r.id_no].some(v => (v || '').toLowerCase().includes(q))) return false;
    if (scope === 'all') return true;
    if (scope === 'session') return session.has(r.id);
    if (scope === 'inactive') return r.facilities.length > 0 && !r.facilities.some(f => f.active);
    return r.facilities.some(f => matchesLoan(f,scope));
  });
  if (order === 'original') return rows;
  if (order === 'balance') {
    const balances = new Map(rows.map(r => [r,totals(r).balance]));
    return rows.sort((a,b) => balances.get(b) - balances.get(a));
  }
  if (order === 'az' || order === 'za') return rows.sort((a,b) => compareNames(a.name,b.name) * (order==='az' ? 1 : -1));
  return rows.sort((a,b) => dateOrder(a.result_date,b.result_date,order==='newest' ? -1 : 1));
}

export function loanRows(facilities, {scope, order, lender}) {
  // Indices point into the original report even when rows are filtered or sorted.
  const rows = facilities.map((f,i) => ({ f, i })).filter(({f}) =>
    (!lender || lenderOf(f) === lender) && matchesLoan(f,scope));
  if (order === 'original') return rows;
  return rows.sort(({f:a},{f:b}) => {
    if (order === 'az' || order === 'za') return compareNames(lenderOf(a),lenderOf(b)) * (order==='az' ? 1 : -1);
    if (order === 'due') return dateOrder(a.due,b.due);
    const key = order === 'limit' ? 'limit_initial' : order;
    return b[key] - a[key];
  });
}

export function historyDescription({scope, order}) {
  return [scope !== 'all' && historyScopes[scope], order !== 'original' && historyOrders[order]].filter(Boolean).join(' · ');
}

export function facilityTools(r, filters, inHistory) {
  const {scope,order,lender} = filters;
  const loans = r.facilities;
  const group = [
    ['all','semua',loans.length],
    ['active','aktif',loans.filter(f => f.active).length],
    ['paid','lunas',loans.filter(isPaid).length],
  ];
  const buttons = group.map(([k,label,count]) =>
    `<button type="button" data-filter="${k}" aria-pressed="${inHistory && scope === k}">Tampilkan ${label} <span>${count}</span></button>`
  ).join('');
  const extra = [lender, !group.some(([k]) => k === scope) && (scope === 'closed' && r.recap ? 'Saldo nol' : loanScopes[scope]),
    order !== 'original' && loanOrders[order]].filter(Boolean).join(' · ');
  return `<div class="filters" role="group" aria-label="Tampilan fasilitas">
    ${buttons}
    <button data-options="loans" aria-haspopup="dialog">${icon('filter',16)} Filter &amp; urutkan</button>
    ${inHistory && extra ? `<button class="refinement" data-clear="yes" title="Atur ulang filter dan urutan fasilitas">${esc(extra)} ${icon('close',14)}</button>` : ''}
  </div>${inHistory && r.recap ? '<p class="hint origin">Aktif mengikuti saldo positif. Untuk melihat fasilitas bersaldo nol, pilih Filter &amp; urutkan lalu Saldo nol. Status lunas harus tercantum di laporan.</p>' : ''}`;
}

function select(name, label, items, current) {
  return `<label>${label}<select name="${name}">${items.map(([key, text]) =>
    `<option value="${esc(key)}"${key === current ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
}

export function chooseFilters(current, report, apply) {
  const dlg = document.getElementById('options');
  const title = document.getElementById('optionsTitle');
  const fields = document.getElementById('optionFields');
  const scopes = report ? { ...loanScopes } : historyScopes;
  if (report?.recap) {
    scopes.active = 'Aktif (bersaldo)';
    scopes.closed = 'Saldo nol';
  }
  const lenders = report ? [...new Set(report.facilities.map(lenderOf))].sort(compareNames) : [];
  title.textContent = report ? 'Filter dan urutkan fasilitas' : 'Filter dan urutkan riwayat';
  function fill(state) {
    fields.innerHTML = select('scope', report ? 'Kondisi fasilitas' : 'Riwayat rekap', Object.entries(scopes),state.scope) +
      (report ? select('lender','Pelapor',[['','Semua pelapor'],...lenders.map(x => [x,x])],state.lender) : '') +
      select('order','Urutkan menurut', Object.entries(report ? loanOrders : historyOrders), state.order);
  }
  fill(current);
  document.getElementById('resetOptions').onclick = () => fill(newFilters());
  document.getElementById('cancelOptions').onclick = () => dlg.close('cancel');
  dlg.returnValue = '';
  dlg.addEventListener('close', () => {
    const values = Object.fromEntries(new FormData(dlg.querySelector('form')));
    fields.replaceChildren();
    if (dlg.returnValue === 'apply') apply({ ...newFilters(), ...values });
  }, {once:true});
  dlg.showModal();
}

