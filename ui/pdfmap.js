// Turns the text of a SLIK result PDF into the same shape as an iDeb text file.
// A PDF holds only words and positions, so values are found from the labels beside or above them.
// Layouts vary: anything that could not be read, or does not add up, is returned as a note.

const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const FIELDS = {
  head: {
    nomorLaporan: ['Nomor Laporan', 'No Laporan', 'No. Laporan'], posisiDataTerakhir: ['Posisi Data Terakhir', 'Posisi Data'],
    tanggalHasil: ['Tanggal Permintaan', 'Tanggal Hasil', 'Tanggal Cetak'], tujuan: ['Tujuan Permintaan', 'Tujuan Penggunaan'],
  },
  identity: {
    namaDebitur: ['Nama Sesuai Identitas', 'Nama Debitur', 'Nama Lengkap', 'Nama Badan Usaha', 'Nama'], noIdentitas: ['Nomor Identitas', 'No Identitas', 'Identitas', 'NIK', 'No KTP'],
    npwp: ['NPWP'], jenisKelaminKet: ['Jenis Kelamin'], bentukBuKet: ['Bentuk Badan Usaha', 'Bentuk BU'], lahir: ['Tempat/Tanggal Lahir', 'Tempat, Tanggal Lahir', 'Tempat dan Tanggal Lahir'],
    tempatLahir: ['Tempat Lahir', 'Tempat Pendirian'], tanggalLahir: ['Tanggal Lahir', 'Tanggal Pendirian', 'Tanggal Akta Pendirian'], pelaporKet: ['Pelapor'],
    alamat: ['Alamat'], kelurahan: ['Kelurahan'], kecamatan: ['Kecamatan'], kabKotaKet: ['Kabupaten/Kota', 'Kab/Kota'], kodePos: ['Kode Pos'],
    pekerjaanKet: ['Pekerjaan'], bidangUsahaKet: ['Bidang Usaha'], tempatBekerja: ['Tempat Bekerja'],
  },
  facility: {
    ljkKet: ['Pelapor', 'Kreditur/Pelapor', 'Nama Pelapor'], cabangKet: ['Cabang'], bakiDebet: ['Baki Debet'], noRekening: ['No Rekening', 'Nomor Rekening'],
    sifatKreditPembiayaanKet: ['Sifat Kredit/Pembiayaan', 'Sifat Kredit', 'Sifat Pembiayaan'], jenisKreditPembiayaanKet: ['Jenis Kredit/Pembiayaan', 'Jenis Kredit'],
    akadKreditPembiayaanKet: ['Akad Kredit/Pembiayaan', 'Akad Kredit', 'Akad Pembiayaan'], jenisPenggunaanKet: ['Jenis Penggunaan'], sektorEkonomiKet: ['Sektor Ekonomi'],
    tanggalAkadAwal: ['Tanggal Akad Awal'], tanggalAwalKredit: ['Tanggal Awal Kredit', 'Tanggal Awal Kredit/Pembiayaan'], tanggalMulai: ['Tanggal Mulai'], tanggalJatuhTempo: ['Tanggal Jatuh Tempo', 'Jatuh Tempo'],
    plafonAwal: ['Plafon Awal'], plafon: ['Plafon'], nominal: ['Nominal'], sukuBungaImbalan: ['Suku Bunga/Imbalan', 'Suku Bunga', 'Imbalan'],
    kualitas: ['Kualitas', 'Kolektibilitas', 'Kualitas Kredit'], jumlahHariTunggakan: ['Jumlah Hari Tunggakan', 'Hari Tunggakan'],
    tunggakanPokok: ['Tunggakan Pokok'], tunggakanBunga: ['Tunggakan Bunga/Imbalan', 'Tunggakan Bunga', 'Tunggakan Imbalan'], denda: ['Denda'],
    frekuensiRestrukturisasi: ['Frekuensi Restrukturisasi'], tanggalRestrukturisasiAkhir: ['Tanggal Restrukturisasi Akhir'], kondisiKet: ['Kondisi'], tanggalKondisi: ['Tanggal Kondisi'],
  },
  collateral: {
    jenisAgunanKet: ['Jenis Agunan'], nilaiAgunanMenurutLJK: ['Nilai Agunan Menurut LJK', 'Nilai Agunan Pelapor', 'Nilai Agunan'], nilaiAgunanNjop: ['Nilai Agunan NJOP', 'Nilai Agunan (NJOP)', 'Nilai Agunan (NJOP)/ Nilai Wajar'],
    buktiKepemilikan: ['Bukti Kepemilikan', 'No Bukti Kepemilikan'], namaPemilikAgunan: ['Nama Pemilik Agunan', 'Pemilik Agunan'], alamatAgunan: ['Alamat Agunan', 'Lokasi Agunan'],
    jenisPengikatanKet: ['Jenis Pengikatan', 'Pengikatan'], peringkatAgunan: ['Peringkat Agunan'],
  },
  guarantor: { namaPenjamin: ['Nama Penjamin'] },
};
// Labels that carry nothing we show, but mark where a neighbouring value ends.
const OTHER = ['Tanggal Update', 'Tanggal Pembaruan', 'Operator', 'Status Agunan', 'Nomor Agunan', 'No Agunan', 'Nomor Penjamin', 'Nomor Identitas Penjamin', 'Alamat Penjamin', 'Tanggal Pengikatan', 'Negara', 'Kode Gelar Debitur', 'Status Gelar Debitur',
  'Bidang Usaha Tempat Bekerja', 'Nama Gadis Ibu Kandung', 'Jenis Identitas', 'Frekuensi Perpanjangan Kredit/Pembiayaan', 'Frekuensi Perpanjangan', 'No Akad Awal', 'No Akad Akhir', 'Nomor Akad Awal', 'Nomor Akad Akhir', 'Tanggal Akad Akhir',
  'Kategori Debitur', 'Kredit Program Pemerintah', 'Lokasi Proyek', 'Kab/Kota Lokasi Proyek', 'Kabupaten/Kota Lokasi Proyek', 'Valuta', 'Jenis Suku Bunga/Imbalan', 'Jenis Suku Bunga', 'Keterangan', 'Nilai Proyek', 'Realisasi/Pencairan Bulan Berjalan', 'Nilai dalam Mata Uang Asal',
  'Sebab Macet', 'Tanggal Macet', 'Frekuensi Tunggakan', 'Cara Restrukturisasi', 'Kode Cara Restrukturisasi', 'Tanggal Restrukturisasi Awal', 'Takeover Dari', 'Plafon Efektif', 'Kualitas Terburuk', 'Tanggal Penilaian', 'Nama Penilai Independen', 'Penilai Independen', 'Tanggal Penilaian Pelapor', 'Nilai Agunan Independen',
  'Persentase Paripasu', 'Paripasu', 'Asuransi', 'Status Kredit Join', 'Golongan Penjamin', 'Email', 'Nomor Telepon', 'No Telepon', 'Telepon', 'Tempat Akta', 'No Akta', 'Sandi LJK', 'Halaman', 'Dana Bergulir', 'Kode Referensi Pengguna'];
const LABELS = [...new Set([...Object.values(FIELDS).flatMap(f => Object.values(f).flat()), ...OTHER].map(norm))].sort((a, b) => b.length - a.length);
const BY = Object.fromEntries(Object.entries(FIELDS).map(([c, f]) => [c, Object.fromEntries(Object.entries(f).flatMap(([k, l]) => l.map(x => [norm(x), k])))]));
const HEADINGS = {
  datapokokdebitur: 'identity', datapokok: 'identity', informasidebitur: 'head', parameterpencarian: 'head', ringkasanfasilitas: 'summary', ringkasan: 'summary',
  kreditpembiayaan: 'kreditPembiayan', kredit: 'kreditPembiayan', pembiayaan: 'kreditPembiayan', irrevocablelc: 'lc', garansiyangdiberikan: 'garansiYgDiberikan', bankgaransi: 'garansiYgDiberikan',
  suratberharga: 'suratBerharga', fasilitaslain: 'fasilitasLain', fasilitaslainnya: 'fasilitasLain', agunan: 'collateral', penjamin: 'guarantor', pengurus: 'skip', pemilikpengurus: 'skip', pengurusdanpemilik: 'skip', pemilik: 'skip',
};
const MONEY = new Set(['bakiDebet', 'plafonAwal', 'plafon', 'nominal', 'tunggakanPokok', 'tunggakanBunga', 'denda', 'nilaiAgunanMenurutLJK', 'nilaiAgunanNjop']);
const WHOLE = new Set(['jumlahHariTunggakan', 'frekuensiRestrukturisasi']);
const TEXTUAL = new Set(['namaDebitur', 'alamat', 'ljkKet', 'pelaporKet', 'cabangKet', 'alamatAgunan', 'namaPemilikAgunan', 'buktiKepemilikan', 'jenisAgunanKet', 'sektorEkonomiKet', 'tempatBekerja', 'pekerjaanKet', 'akadKreditPembiayaanKet', 'jenisPenggunaanKet', 'jenisPengikatanKet', 'namaPenjamin', 'nomorLaporan']);

/* ---------- values ---------- */
const MONTHS = { jan: 1, feb: 2, peb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, ags: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, nop: 11, des: 12, dec: 12 };
const two = n => String(n).padStart(2, '0');
MONTHS.mrt = 3;
export { norm, BY, HEADINGS, clean, monthRow, two };
const year = y => +y < 100 ? 2000 + +y : +y;
/** Money as printed: "Rp 5.000.000,00", "5,000,000.00", "Rp. 500.000". Null when there is no figure. */
export function amount(s) {
  const m = /-?\d[\d.,]*/.exec(s.replace(/rp\.?/i, '')); if (!m) return null;
  const t = m[0].replace(/[.,]+$/, ''), cents = /[.,]\d{1,2}$/.exec(t);
  const whole = (cents ? t.slice(0, cents.index) : t).replace(/[.,]/g, '');
  return Number(whole + (cents ? '.' + cents[0].slice(1) : ''));
}
export function date(s) {
  let m = /(\d{4})-(\d\d)-(\d\d)/.exec(s); if (m) return m[1] + m[2] + m[3];
  m = /(\d{1,2})[\s\-\/.]+([A-Za-z]{3,9}|\d{1,2})[\s\-\/.]+(\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) { const mo = +m[2] || MONTHS[m[2].slice(0, 3).toLowerCase()]; if (mo >= 1 && mo <= 12 && +m[1] <= 31) { let y = year(m[3]); return `${y}${two(mo)}${two(m[1])}`; } }
  m = /([A-Za-z]{3,9})[\s\-\/]+(\d{4})/.exec(s); if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return m[2] + two(MONTHS[m[1].slice(0, 3).toLowerCase()]);
  m = /^\s*(\d{6}|\d{8})\b/.exec(s); return m ? m[1] : '';
}
const NAMES = [[/lancar/i, 1], [/perhatian/i, 2], [/kurang/i, 3], [/diragukan/i, 4], [/macet/i, 5]];
function quality(s) {
  const d = /(?:^|\D)([1-5])(?!\d)/.exec(s); if (d) return +d[1];
  let k = 0; for (const [re, n] of NAMES) if (re.test(s)) k = n; // "Kurang Lancar" ends on 3
  return k;
}
function clean(field, raw) {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!s || /^[-–:]+$/.test(s)) return null;
  if (MONEY.has(field)) return amount(s);
  if (WHOLE.has(field)) { const m = /\d+/.exec(s); return m ? +m[0] : null; }
  if (field === 'sukuBungaImbalan') { const m = /\d+(?:[.,]\d+)?/.exec(s); return m ? +m[0].replace(',', '.') : null; }
  if (field === 'kualitas') return quality(s) || null;
  if (field.startsWith('tanggal') || field === 'posisiDataTerakhir') return date(s) || null;
  if (field === 'noIdentitas') return (/\d[\d.\- ]{6,}\d/.exec(s) || [s])[0];
  if (field === 'ljkKet' || field === 'pelaporKet') return s.replace(/^\d{3,6}\s*[-–]\s*/, '');
  return s;
}

/* ---------- lines and cells ---------- */
/** items: {s, x, y, w, h}, y growing downwards. */
export function toLines(items) {
  const lines = [];
  for (const it of items.filter(i => i.s.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const l = lines.findLast(l => Math.abs(l.y - it.y) < Math.max(2, it.h * .4));
    if (l) l.items.push(it); else lines.push({ y: it.y, h: it.h, items: [it] });
  }
  return lines.map(l => {
    const cells = [];
    for (const it of l.items.sort((a, b) => a.x - b.x)) {
      const c = cells.at(-1), gap = c ? it.x - (c.x + c.w) : 0;
      if (c && gap < it.h * .75) { c.s += (gap > it.h * .12 && !c.s.endsWith(' ') ? ' ' : '') + it.s; c.w = it.x + it.w - c.x; } else cells.push({ s: it.s, x: it.x, w: it.w });
    }
    return { y: l.y, h: l.h, cells: cells.map(c => ({ ...c, s: c.s.trim() })) };
  }).sort((a, b) => a.y - b.y);
}
function label(s) {
  const n = norm(s);
  for (const l of LABELS) {
    if (!n.startsWith(l)) continue;
    let i = 0, seen = 0; while (seen < l.length) if (/[a-z0-9]/i.test(s[i++])) seen++;
    if (i < s.length && /[a-z0-9]/i.test(s[i])) continue; // part of a longer word
    return { l, rest: s.slice(i).replace(/^[\s:.)\/]+/, '') };
  }
  return null;
}
/** Words with an estimated position, for tight grids where cells run together. */
function words(line) {
  return line.cells.flatMap(c => [...c.s.matchAll(/\S+/g)].map(m => { const u = c.w / c.s.length; return { s: m[0], x: c.x + u * (m.index + m[0].length / 2) }; }));
}

/* ---------- the 24-month grid ---------- */
function monthRow(line, above) {
  const w = words(line), out = [];
  for (let i = 0; i < w.length; i++) {
    let m = /^([A-Za-z]{3,9})[-\/'.]?(\d{4}|\d{2})?$/.exec(w[i].s);
    if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) {
      let y = m[2], x = w[i].x;
      if (!y && /^'?(\d{2}|\d{4})$/.test(w[i + 1]?.s || '')) { y = w[i + 1].s.replace("'", ''); x = (x + w[++i].x) / 2; }
      out.push({ m: MONTHS[m[1].slice(0, 3).toLowerCase()], y: y ? year(y) : 0, x });
    } else if ((m = /^(\d{1,2}(?=[-\/]20\d\d$)|0\d|1[0-2])[-\/](20\d\d|\d\d)$/.exec(w[i].s)) && +m[1] >= 1 && +m[1] <= 12) out.push({ m: +m[1], y: year(m[2]), x: w[i].x });
    else if ((m = /^(20\d\d)[-\/]?(0[1-9]|1[0-2])$/.exec(w[i].s))) out.push({ m: +m[2], y: +m[1], x: w[i].x });
  }
  if (out.length < 3) return null;
  if (out.some(o => !o.y)) { // the year stands on the line above
    const y = above && words(above).map(q => /^20\d\d$/.exec(q.s)?.[0]).find(Boolean); if (!y) return null;
    let now = +y; const up = (out[1].m - out[0].m + 12) % 12 < 6;
    out.forEach((o, i) => { if (i) { if (up && o.m < out[i - 1].m) now++; if (!up && o.m > out[i - 1].m) now--; } o.y = now; });
  }
  return out;
}
/** Reads the figures under a row of months. Returns how many lines were used. */
function grid(lines, at, months, into) {
  const step = Math.min(...months.slice(1).map((m, i) => Math.abs(m.x - months[i].x))) || 20, rows = [];
  let used = 0;
  for (const line of lines.slice(at + 1, at + 4)) {
    if (monthRow(line)) break;
    const w = words(line), got = months.map(() => null);
    for (const q of w) {
      if (!/^\(?\d{1,4}(?:[\/\-|(]\d{1,4}\)?)?\)?$/.test(q.s)) continue;
      const i = months.reduce((b, m, j) => Math.abs(m.x - q.x) < Math.abs(months[b].x - q.x) ? j : b, 0);
      if (Math.abs(months[i].x - q.x) < step * .6) got[i] = (got[i] ? got[i] + ' ' : '') + q.s;
    }
    const text = norm(line.cells[0].s), named = /^(kualitas|kol)/.test(text) ? 'kol' : /hari|tunggakan/.test(text) ? 'days' : '';
    if (!got.some(Boolean)) { if (label(line.cells[0].s) || HEADINGS[text]) break; used++; continue; }
    if (!named && label(line.cells[0].s)) break;
    rows.push({ got, named }); used++;
    if (rows.length === 2) break;
  }
  if (!rows.length) return used;
  const both = rows[0].got.some(g => /\d\D+\d/.test(g || ''));
  let kolRow = rows.find(r => r.named === 'kol') || (rows[0].named === 'days' ? rows[1] : rows[0]);
  let dayRow = rows.find(r => r !== kolRow);
  const odd = r => r?.got.some(g => g && (+g < 1 || +g > 5));
  if (!both && !rows.some(r => r.named) && odd(kolRow) && dayRow && !odd(dayRow)) [kolRow, dayRow] = [dayRow, kolRow];
  months.forEach((m, i) => {
    const [k, d] = both ? (rows[0].got[i] || '').match(/\d+/g) || [] : [kolRow?.got[i], dayRow?.got[i]];
    if (+k >= 1 && +k <= 5) into.push({ ym: `${m.y}${two(m.m)}`, kol: +k, days: +d?.match?.(/\d+/)?.[0] || 0 });
  });
  return used;
}

/* ---------- the whole document ---------- */
export function mapPdf(pages) {
  const lines = pages.flatMap((items, p) => toLines(items).map(l => ({ ...l, p })));
  const all = lines.map(l => l.cells.map(c => c.s).join(' ')).join('\n');
  if (!all.trim()) return { error: 'PDF ini berisi gambar hasil pindai, bukan teks, jadi belum bisa dibaca. Unduh ulang PDF aslinya dari SLIK.' };
  if (!/data pokok|informasi debitur|ideb|slik|sistem layanan informasi keuangan/i.test(all)) return { error: 'PDF ini sepertinya bukan hasil iDeb SLIK.' };

  const head = {}, person = {}, groups = {}, history = new Map(), sums = [];
  let ctx = 'head', group = 'kreditPembiayan', fac = null, col = null, gua = null, tail = [];
  const near = (a, b, k) => b && a.p === b.p && b.y - a.y < a.h * k;
  const newFac = () => { fac = {}; history.set(fac, []); (groups[group] ??= []).push(fac); col = gua = null; };
  // Decides which record a label belongs to, opening a new one where the report starts one.
  function place(l) {
    const starts = l === 'pelapor' || l === 'krediturpelapor' || l === 'namapelapor';
    if (['facility', 'collateral', 'guarantor'].includes(ctx)) {
      if (starts) { ctx = 'facility'; if (!fac || fac.ljkKet !== undefined || fac.noRekening !== undefined) newFac(); }
      else if (BY.collateral[l] && !(ctx === 'facility' && BY.facility[l])) {
        ctx = 'collateral'; if (!fac) newFac();
        if (!col || (l === 'jenisagunan' && col.jenisAgunanKet !== undefined)) { col = {}; (fac.agunan ??= []).push(col); }
      } else if (l === 'namapenjamin') { ctx = 'guarantor'; if (!fac) newFac(); gua = {}; (fac.penjamin ??= []).push(gua); }
      else if (ctx === 'facility' && !fac) newFac();
      else if (ctx === 'facility' && BY.facility[l] === 'noRekening' && fac.noRekening !== undefined) newFac();
    } else if (ctx !== 'skip' || starts) {
      if (['norekening', 'nomorrekening', 'plafonawal', 'sifatkreditpembiayaan'].includes(l)) { ctx = 'facility'; newFac(); }
      else if (ctx === 'head' && ['namasesuaiidentitas', 'namadebitur', 'namabadanusaha'].includes(l)) ctx = 'identity';
    }
    const c = BY.head[l] && ctx === 'identity' && !BY.identity[l] ? 'head' : ctx, field = BY[c]?.[l];
    return field ? { rec: { head, identity: person, facility: fac, collateral: col, guarantor: gua }[c], field } : null;
  }
  const put = (to, raw) => { if (!to?.rec || to.rec[to.field] !== undefined) return false; const v = clean(to.field, raw); if (v === null) return false; to.rec[to.field] = v; return true; };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], cells = line.cells, one = cells.length === 1 ? norm(cells[0].s).replace(/^\d+/, '') : '';
    if (/^(halaman|hal|page)\.?\s*\d+\s*(dari|of|\/)\s*\d+$/i.test(cells.at(-1).s)) cells.pop();
    if (!cells.length) continue;
    const h = HEADINGS[one];
    if (h) {
      tail = [];
      if (['identity', 'summary', 'skip', 'head'].includes(h)) ctx = h;
      else if (h === 'collateral' || h === 'guarantor') { if (fac) ctx = h; col = null; }
      else { ctx = 'facility'; group = h; fac = null; }
      continue;
    }
    if (ctx === 'summary') {
      const at = cells.findIndex(c => /^(?:total)?bakidebet/.test(norm(c.s)));
      if (at >= 0) {
        const values = cells.slice(at).map(c => c.s.replace(/^(?:(?:total\s+)?baki\s*debet)?\s*:?/i, '').trim());
        const printed = values.filter(v => /^(?:Rp\.?\s*)?[\d.,]+$/i.test(v)).at(-1);
        if (printed) sums.push(amount(printed));
      }
    }
    const ms = ctx !== 'summary' && fac && monthRow(line, lines[i - 1]);
    if (ms) { i += grid(lines, i, ms, history.get(fac)); tail = []; continue; }

    const marks = cells.map(c => label(c.s));
    if (!marks.some(Boolean)) { // a long value running on to the next line
      for (const c of cells) { const t = tail.find(t => Math.abs(t.x - c.x) < 4 && near(t, line, 1.7)); if (t) { t.to.rec[t.to.field] += ' ' + c.s; t.y = line.y; t.h = line.h; t.p = line.p; } }
      continue;
    }
    const next = lines[i + 1], bare = marks.every(m => m && !m.rest);
    // a row of values may hold one that opens like a label ("NIK / 3201…"), but never mostly labels
    const under = l => { const m = l.cells.map(c => label(c.s)).filter(Boolean); return !m.length || (cells.length > 1 && m.every(x => x.rest) && m.length * 2 <= l.cells.length); };
    if (bare && near(line, next, cells.length > 1 ? 3 : 2.2) && under(next) && !HEADINGS[norm(next.cells[0].s)] && (cells.length > 1 || Math.abs(next.cells[0].x - cells[0].x) < 6)) {
      // labels on top, values underneath
      const to = marks.map(m => place(m.l)), text = cells.map(() => '');
      let j = i + 1;
      for (; j < lines.length && near(lines[j - 1], lines[j], j === i + 1 ? 3 : 1.6) && (j === i + 1 || !lines[j].cells.some(c => label(c.s))) && !HEADINGS[norm(lines[j].cells[0].s)]; j++)
        for (const c of lines[j].cells) {
          const far = k => Math.max(0, cells[k].x - (c.x + c.w), c.x - (cells[k].x + cells[k].w));
          const k = cells.reduce((b, _, n) => far(n) < far(b) ? n : b, 0); text[k] += ' ' + c.s;
        }
      to.forEach((t, k) => put(t, text[k])); i = j - 1; tail = [];
      continue;
    }
    tail = [];
    for (let k = 0; k < cells.length; k++) {
      const m = marks[k]; if (!m) continue;
      const to = place(m.l), after = []; let x = null, n = k + 1;
      if (m.rest) x = cells[k].x + cells[k].w * (1 - m.rest.length / cells[k].s.length);
      for (; n < cells.length && !marks[n]; n++) { if (x === null && !/^:$/.test(cells[n].s)) x = cells[n].x + (/^:\s/.test(cells[n].s) ? cells[n].w * 2 / cells[n].s.length : 0); after.push(cells[n].s); }
      if (put(to, [m.rest, ...after].join(' ').replace(/^[\s:]+/, '')) && TEXTUAL.has(to.field)) tail.push({ to, x, y: line.y, h: line.h, p: line.p });
      k = n - 1;
    }
  }

  if (person.lahir) { person.tanggalLahir ??= date(person.lahir); person.tempatLahir ??= person.lahir.split(/\s*[\/,]\s*|\s+\d/)[0]; }
  const facs = Object.values(groups).flat();
  if (!person.namaDebitur && !facs.length) return { error: 'Susunan PDF ini belum dikenali, jadi tidak ada data yang diambil.' };

  /* ---------- what a person should double-check ---------- */
  const notes = [], live = f => !f.kondisiKet || activeLabel(f.kondisiKet), bal = f => f.bakiDebet ?? f.nominal ?? 0;
  if (!person.namaDebitur) notes.push('Nama debitur tidak terbaca.');
  if (!facs.length) notes.push(sums.some(s => s > 0) ? 'Ringkasan PDF memuat fasilitas, tetapi rinciannya tidak terbaca.' : 'Tidak ada fasilitas yang terbaca. Pastikan PDF aslinya memang tanpa fasilitas.');
  const miss = (name, bad) => { const n = facs.filter(bad).length; if (n) notes.push(`${name} tidak terbaca pada ${n} dari ${facs.length} fasilitas.`); };
  miss('Nama pelapor', f => !f.ljkKet); miss('Baki debet', f => f.bakiDebet === undefined && f.nominal === undefined);
  miss('Kualitas', f => !f.kualitas); miss('Riwayat bulanan', f => !history.get(f).length); miss('Kondisi', f => !f.kondisiKet);
  if (facs.length) {
    const total = facs.filter(live).reduce((a, f) => a + bal(f), 0);
    if (!sums.length) notes.push('Jumlah baki debet tidak bisa dicocokkan karena ringkasan di PDF tidak terbaca.');
    else if (Math.abs(sums[0] - total) >= .005) notes.push('Jumlah baki debet yang terbaca berbeda dari ringkasan di PDF.');
  }

  const company = person.bentukBuKet !== undefined || /nama badan usaha/i.test(all);
  for (const f of facs) history.get(f).slice(0, 24).forEach((m, n) => { const b = `tahunBulan${two(n + 1)}`; f[b] = m.ym; f[b + 'Kol'] = String(m.kol); f[b + 'Ht'] = String(m.days); });
  const { tujuan, tanggalHasil, ...rest } = head;
  return {
    notes,
    data: { header: { tanggalHasil, kodeTujuanPermintaanKet: tujuan }, [company ? 'perusahaan' : 'individual']: { ...rest, ringkasanFasilitas: { bakiDebetTotal: sums[0] }, dataPokokDebitur: [person], fasilitas: groups } },
  };
}

export function activeLabel(text) {
  return /\baktif\b/i.test(text) && !/\b(?:tidak|non)\b/i.test(text);
}
