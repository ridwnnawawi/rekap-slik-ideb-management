import { KOL, rupiah, day, worst, totals, estimate, keyOf } from './calc.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const shapes = {
  clipboard: 'M9 5H5v16h14V5h-4M9 3h6v4H9zM8 11h8M8 15h6',
  reset: 'M3 4v6h6M3 10a9 9 0 1 1 2.4 8',
  filter: 'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
  monitor: 'M3 4h18v13H3zM12 17v3m-4 0h8',
  close: 'M6 6l12 12M18 6 6 18',
  folder: 'M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v2M3 6v12a2 2 0 0 0 2 2h14l3-9H6l-3 8',
  search: 'M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 16l5 5',
  table: 'M3 4h18v16H3z M3 9h18M3 14h18M9 9v11',
  settings: 'M3 6h6m4 0h8M3 12h12m4 0h2M3 18h3m4 0h11M9 4h4v4H9zM15 10h4v4h-4zM6 16h4v4H6z',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1',
  save: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  check: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  report: 'M6 3h9l4 4v14H5V3zM14 3v5h5M8 12h8M8 16h6',
  arrow: 'M9 5l7 7-7 7',
  home: 'M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5',
  users: 'M16 20v-1.5A3.5 3.5 0 0 0 12.5 15h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.2a3.5 3.5 0 0 1 0 6.6',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM9 12l2 2 4-4',
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11',
  send: 'M21 3 10 14M21 3l-7 18-4-7-7-4z',
  inbox: 'M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 19h16',
  key: 'M14 7a4 4 0 1 1-3.5 6H8v2H6v2H3v-3l7.1-5.5A4 4 0 0 1 14 7m2.5-1.5v.01',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3m0 0v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  plus: 'M12 5v14M5 12h14',
  x: 'M15 9l-6 6M9 9l6 6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  idcard: 'M3 5h18v14H3zM7 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 16c.5-1.5 1.7-2.2 3-2.2s2.5.7 3 2.2M14 9h4M14 13h4',
};
export const icon = (name, size = 18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[name]}"/></svg>`;

export function sourceNote(r) {
  const t = totals(r);
  const notes = [...r.notes];
  let verified = false;
  if (r.reported_balance != null && r.parts.length === r.total_parts) {
    verified = Math.abs(t.balance - r.reported_balance) < .005;
    if (!verified) notes.push(`Baki debet sumber ${rupiah(r.reported_balance)}. Total rincian berjalan ${rupiah(t.balance)}.`);
  }
  if (notes.length) return `<div class="warn"><b>Periksa kembali laporan sumber</b><ul>${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>`;
  if (!verified) return '';
  return `<p class="fine">${icon('check',16)} Baki debet cocok dengan ringkasan ${r.recap ? 'rekap cetak' : r.from_pdf ? 'PDF' : 'iDeb'}</p>`;
}

export function summary(r) {
  const t = totals(r), w = worst(r);
  const on = r.facilities.filter(f => f.active);
  const lenders = new Map();
  for (const f of on) {
    const key = f.lender || 'Pelapor tidak tercatat';
    if (!lenders.has(key)) lenders.set(key, { count: 0, limit: 0, balance: 0, days: 0, kol: 0, late: 0 });
    const group = lenders.get(key);
    group.count++;
    group.limit += f.limit;
    group.balance += f.balance;
    group.late += f.arrears_principal + f.arrears_margin;
    group.days = Math.max(group.days, f.days);
    group.kol = Math.max(group.kol, f.kol);
  }
  const byBalance = [...lenders].sort((a,b) => b[1].balance - a[1].balance);
  const rows = byBalance.map(([name, g]) => `<tr>
    <td><button class="link lenderLink" data-lender="${esc(name)}">${esc(name)}${icon('arrow',14)}</button></td>
    <td class="n">${g.count}</td><td class="n">${rupiah(g.limit)}</td><td class="n"><b>${rupiah(g.balance)}</b></td>
    <td class="n">${rupiah(g.late)}</td><td class="n">${g.days}</td>
    <td class="n"><span class="kol k${g.kol}">${g.kol ? 'Kol ' + g.kol : '—'}</span></td></tr>`).join('');
  const bars = [1,2,3,4,5,...(t.unread ? [0] : [])].map(k => {
    const count = on.filter(f => f.kol === k).length;
    return `<div class="qualityRow"><span class="dot k${k}"></span><span>${k ? k + ' · ' : ''}${KOL[k]}</span>
      <div class="track"><i class="k${k}" style="width:${count * 100 / (on.length || 1)}%"></i></div><b>${count}</b></div>`;
  }).join('');
  const entry = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
  return `<div class="overview">
    <section><h2>Kolektibilitas ${r.recap ? 'bersaldo' : 'aktif'}</h2>${bars}</section>
    <section><h2>Riwayat dan tunggakan</h2><dl class="reviewFacts">
    ${entry('Terburuk 24 bulan', w.kol ? `Kol ${w.kol} · ${KOL[w.kol]} ${w.ym ? '(' + esc(day(w.ym)) + ')' : ''}` : 'Belum tercatat')}
    ${entry('Hari tunggakan terlama saat ini', t.maxDays + ' hari')}
    ${entry('Tunggakan pokok', r.recap ? 'Tidak tercantum' : rupiah(on.reduce((n,f) => n + f.arrears_principal,0)))}
    ${entry('Tunggakan bunga / imbalan', rupiah(on.reduce((n,f) => n + f.arrears_margin,0)))}
    ${entry('Denda', rupiah(t.penalty))}
    </dl></section></div>
    <div class="sectionHead"><h2>Rekap per pelapor</h2><button class="link" data-filter="all">Lihat semua fasilitas ${icon('arrow',15)}</button></div>
    ${rows ? `<div class="scrollTable"><table><thead><tr><th>Pelapor</th><th class="n">Jumlah</th><th class="n">Plafon${r.recap ? ' awal' : ''}</th><th class="n">Baki debet</th><th class="n">${r.recap ? 'Tgk. bunga' : 'Tunggakan'}</th><th class="n">Hari maks.</th><th class="n">Kol maks.</th></tr></thead>
    <tbody>${rows}</tbody><tfoot><tr><td>Total</td><td class="n">${t.count}</td><td class="n">${rupiah(t.limit)}</td><td class="n">${rupiah(t.balance)}</td><td class="n">${rupiah(t.arrears)}</td><td colspan="2"></td></tr></tfoot></table></div>` : '<p class="nil">Tidak ada fasilitas berjalan yang terbaca.</p>'}
    ${r.recap ? '<p class="hint origin">Rekap cetak hanya memuat plafon awal. Status berjalan mengikuti baki debet positif. Bulan data mengikuti riwayat terakhir yang terisi.</p>' : ''}
    ${r.reported_limit != null && !r.recap ? `<p class="hint origin">Plafon efektif pada ringkasan iDeb ${rupiah(r.reported_limit)}. Tabel menjumlahkan plafon pada rincian fasilitas aktif.</p>` : ''}`;
}

export function metrics(r) {
  const t = totals(r);
  const on = r.facilities.filter(f => f.active);
  const manual = on.some(f => r.review.installments[keyOf(r, f)] != null);
  const estimated = on.some(f => f.installment == null && r.review.installments[keyOf(r, f)] == null && estimate(r, f).value);
  const installmentLabel = estimated ? 'Estimasi angsuran' : manual ? 'Angsuran disesuaikan' : 'Angsuran per bulan';
  return [
    ['Baki debet', rupiah(t.balance), t.lenders + ' pelapor ' + (r.recap ? 'bersaldo' : 'aktif')],
    [r.recap ? 'Plafon awal' : 'Plafon aktif', rupiah(t.limit), 'Dari rincian fasilitas'],
    [installmentLabel, rupiah(t.installment), estimated ? 'Per bulan' : manual ? 'Termasuk input analis' : 'Sesuai laporan'],
    [r.recap ? 'Tunggakan bunga' : 'Tunggakan', rupiah(t.arrears), r.recap ? 'Di luar denda' : 'Pokok dan bunga'],
    ['Fasilitas', t.count + (r.recap ? ' bersaldo' : ' aktif'), (r.facilities.length - t.count) + (r.recap ? ' saldo nol' : ' nonaktif')],
  ].map(([key, value, hint]) => `<div><dt>${key}</dt><dd>${value}</dd><small>${hint}</small></div>`).join('');
}
