// All figures shown on screen and on paper come from here.
export const KOL = ['Tidak dilaporkan', 'Lancar', 'Dalam Perhatian Khusus', 'Kurang Lancar', 'Diragukan', 'Macet'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const rupiah = n => 'Rp' + Math.round(n || 0).toLocaleString('id-ID');
export function short(n) {
  for (const [d, u] of [[1e12, 'triliun'], [1e9, 'miliar'], [1e6, 'juta']])
    if (Math.abs(n) >= d) return `Rp${(n / d).toLocaleString('id-ID', { maximumFractionDigits: n / d < 100 ? 1 : 0 })} ${u}`;
  return rupiah(n);
}
export function day(s) {
  const m = /^(\d{4})-(\d\d)(?:-(\d\d))?/.exec(s || '');
  if (!m || !MON[m[2] - 1]) return s || '';
  return `${m[3] ? +m[3] + ' ' : ''}${MON[m[2] - 1]} ${m[1]}`;
}
const index = s => { const m = /^(\d{4})-(\d\d)/.exec(s || ''); return m ? m[1] * 12 + +m[2] - 1 : null; };
const ym = i => `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;

/** The 24 months ending at the newest one reported. */
export function months(r) {
  const seen = r.facilities.flatMap(f => f.history.map(h => index(h.ym))).filter(x => x !== null);
  const end = index(r.data_position) ?? (seen.length ? Math.max(...seen) : index(r.result_date));
  return end === null ? [] : Array.from({ length: 24 }, (_, i) => ym(end - 23 + i));
}
export const keyOf = (r, f) => `${r.facilities.indexOf(f)}|${f.account}|${f.lender}`;

/** Estimated monthly installment: principal left over months left, plus margin on what is left. */
export function estimate(r, f) {
  if (f.active && f.installment != null) return { value: f.installment, how: 'angka pada laporan' };
  if (!f.active || f.balance <= 0) return { value: 0, how: '' };
  const now = index(r.data_position) ?? index(r.result_date), due = index(f.due);
  if (due === null || now === null) return { value: f.balance * .05, how: 'tanpa jatuh tempo: 5% dari baki debet' };
  const left = due - now;
  if (left < 1) return { value: f.balance, how: 'sudah jatuh tempo: seluruh baki debet' };
  return { value: f.balance / left + f.balance * f.rate / 1200, how: `sisa ${left} bulan` };
}
export function worst(r) {
  if (r.reported_worst) return { kol: r.reported_worst, ym: r.reported_month };
  let w = { kol: 0 };
  for (const f of r.facilities) {
    for (const h of f.history) if (h.kol > w.kol || (h.kol === w.kol && w.ym && h.ym > w.ym)) w = { kol: h.kol, ym: h.ym, f };
    if (f.active && f.kol > w.kol) w = { kol: f.kol, ym: r.data_position, f };
  }
  return w;
}
export function totals(r) {
  const on = r.facilities.filter(f => f.active), sum = g => on.reduce((a, f) => a + g(f), 0);
  return {
    count: on.length, closed: r.facilities.length - on.length, lenders: new Set(on.map(f => f.lender)).size,
    limit: sum(f => f.limit), balance: sum(f => f.balance), arrears: sum(f => f.arrears_principal + f.arrears_margin),
    penalty: sum(f => f.penalty), overdue: sum(f => f.days > 0 ? 1 : 0), maxDays: Math.max(0, ...on.map(f => f.days)),
    kolNow: Math.max(0, ...on.map(f => f.kol)), unread: on.filter(f => !f.kol).length, writtenOff: r.facilities.filter(f => f.written_off).length,
    installment: sum(f => r.review.installments[keyOf(r, f)] ?? estimate(r, f).value),
  };
}
/** Flat margin, as commonly quoted for murabahah. */
export const flat = (p, tenor, margin) => tenor > 0 ? p / tenor + p * margin / 1200 : 0;

export const pct = n => n.toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%';

export function assess(r, s) {
  const v = r.review, t = totals(r), w = worst(r), income = v.income + v.other_income;
  const ask = flat(v.ask_amount, v.ask_tenor, v.ask_margin), load = t.installment + ask;
  const room = Math.max(0, income * s.max_dsr / 100 - t.installment);
  const most = v.ask_tenor > 0 ? room / (1 / v.ask_tenor + v.ask_margin / 1200) : 0;
  const dsr = income > 0 ? load / income * 100 : null;
  const checks = [
    { ok: t.kolNow > s.max_kol_now ? false : t.unread ? null : true, name: 'Kualitas saat ini', got: t.unread && t.kolNow <= s.max_kol_now ? `${t.unread} fasilitas tidak tercatat` : t.kolNow ? `Kol ${t.kolNow}` : 'Tidak ada fasilitas aktif', limit: `paling buruk Kol ${s.max_kol_now}` },
    { ok: w.kol ? w.kol <= s.max_kol_history : null, name: 'Kualitas terburuk 24 bulan', got: w.kol ? `Kol ${w.kol}` : 'Tidak ada riwayat', limit: `paling buruk Kol ${s.max_kol_history}` },
    { ok: !t.writtenOff, name: 'Hapus buku', got: t.writtenOff ? `${t.writtenOff} fasilitas` : 'Tidak ada', limit: 'tidak boleh ada' },
    { ok: dsr === null ? null : dsr <= s.max_dsr, name: 'Angsuran terhadap penghasilan', got: dsr === null ? 'Isi penghasilan dulu' : pct(dsr), limit: `paling tinggi ${pct(s.max_dsr)}` },
  ];
  return {
    t, w, income, ask, load, dsr, room, most, checks,
    before: income > 0 ? t.installment / income * 100 : null,
    failed: checks.filter(c => c.ok === false).length, waiting: checks.some(c => c.ok === null),
  };
}
