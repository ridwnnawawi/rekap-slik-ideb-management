// Makes made-up SLIK-style PDFs for the tests: node tests/make-pdf.mjs <folder that has pdfkit installed>
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const PDF = createRequire(path.join(path.resolve(process.argv[2]), 'x.js'))('pdfkit');
const out = path.join(import.meta.dirname, 'fixtures');
fs.mkdirSync(out, { recursive: true });
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const rp = n => 'Rp ' + n.toLocaleString('id-ID') + ',00';

function make(name, options, draw) {
  const doc = new PDF({ size: 'A4', margin: 0, ...options });
  doc.pipe(fs.createWriteStream(path.join(out, name)));
  const at = (s, x, y, size = 8) => doc.fontSize(size).text(s, x, y, { lineBreak: false });
  draw(doc, at);
  doc.end();
}
const facs = [
  { lender: '014 - PT Bank Uji Nusantara', branch: 'Kota Uji', bal: 74500000, limit: 150000000, acc: '00123', akad: 'Murabahah', due: '15 September 2028', rate: '11,5', kol: '2 - Dalam Perhatian Khusus', days: 34, late: 1250000, cond: 'Fasilitas Aktif', row: [2, 1, 1, 1, 3, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], owner: 'Budi Uji' },
  { lender: '600123 - BPRS Uji Amanah', branch: 'Kota Uji', bal: 500000, limit: 9000000, acc: '00456', akad: 'Qardh', due: '20 Maret 2027', rate: '0', kol: '1 - Lancar', days: 0, late: 0, cond: 'Fasilitas Aktif', row: Array(24).fill(1) },
  { lender: '777 - Multifinance Uji', branch: 'Kota Lain', bal: 0, limit: 20000000, acc: '00789', akad: 'Pembiayaan Multiguna', due: '01 Juli 2026', rate: '18.25', kol: '1 - Lancar', days: 0, late: 0, cond: 'Lunas', row: Array(24).fill(1) },
];
// Layout A: tables with labels on top, two columns of details, months in two rows of twelve.
function styleA(doc, at) {
  at('INFORMASI DEBITUR', 240, 30, 12);
  at('Nomor Laporan', 40, 60); at('77/IDEB/UJI/2026', 130, 60); at('Posisi Data Terakhir', 320, 60); at('November 2026', 430, 60);
  at('Operator', 40, 72); at('uji01', 130, 72); at('Tanggal Permintaan', 320, 72); at('01 Desember 2026', 430, 72);
  at('DATA POKOK DEBITUR', 40, 95, 10);
  [['Nama Sesuai Identitas', 40], ['Identitas', 190], ['Jenis Kelamin', 330], ['Pelapor', 430]].forEach(([s, x]) => at(s, x, 112));
  [['Budi Uji', 40], ['NIK / 0000000000000077', 190], ['Laki-laki', 330], ['014 - PT Bank Uji Nusantara', 430]].forEach(([s, x]) => at(s, x, 124));
  at('Tempat/Tanggal Lahir', 40, 142); at('Kota Uji / 12 April 1988', 140, 142); at('Alamat', 320, 142); at('Jl. Percobaan Panjang No. 5', 400, 142); at('RT 01 RW 02', 400, 152);
  at('Pekerjaan', 40, 156); at('Wiraswasta', 140, 156);
  at('RINGKASAN FASILITAS', 40, 180, 10);
  at('Plafon Efektif', 40, 196); at(rp(179000000), 140, 196); at('Baki Debet', 320, 196); at(rp(75000000), 430, 196);
  at('Kualitas Terburuk', 40, 208); at('3 - Kurang Lancar / Jul 2026', 140, 208);
  at('Kredit/Pembiayaan', 40, 230, 10);
  let y = 250;
  for (const f of facs) {
    if (y > 560) { at('Halaman 1 dari 2', 500, 815); doc.addPage(); y = 40; }
    [['Pelapor', 40], ['Cabang', 230], ['Baki Debet', 340], ['Tanggal Update', 460]].forEach(([s, x]) => at(s, x, y));
    [[f.lender, 40], [f.branch, 230], [rp(f.bal), 340], ['30 November 2026', 460]].forEach(([s, x]) => at(s, x, y + 12));
    y += 30;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 12; c++) {
        const n = r * 12 + c, m = 2026 * 12 + 10 - n, x = 44 + c * 43, k = f.row[n];
        at(`${MON[m % 12]} ${String(Math.floor(m / 12)).slice(2)}`, x, y, 7); at(String(k), x + 9, y + 10, 7); at(String([0, 0, 34, 97][k]), x + 9, y + 20, 7);
      }
      y += 34;
    }
    const pairs = [['No Rekening', f.acc, 'Kualitas', f.kol], ['Sifat Kredit/Pembiayaan', 'Lainnya', 'Jumlah Hari Tunggakan', String(f.days)], ['Akad Kredit/Pembiayaan', f.akad, 'Plafon Awal', rp(f.limit)],
      ['Tanggal Mulai', '15 Januari 2024', 'Plafon', rp(f.limit)], ['Tanggal Jatuh Tempo', f.due, 'Tunggakan Pokok', rp(f.late)], ['Suku Bunga/Imbalan', f.rate + ' %', 'Tunggakan Bunga', rp(0)],
      ['Jenis Penggunaan', 'Modal Kerja', 'Denda', rp(0)], ['Sebab Macet', '', 'Tanggal Macet', ''], ['Keterangan', '', 'Kondisi', f.cond]];
    for (const [a, b, c, d] of pairs) { at(a, 40, y); if (b) at(b, 160, y); at(c, 320, y); if (d) at(d, 430, y); y += 12; }
    if (f.owner) {
      at('Agunan', 40, y + 4, 9); y += 18;
      for (const [a, b, c, d] of [['Jenis Agunan', 'Tanah dan Bangunan', 'Nilai Agunan Menurut LJK', rp(420000000)], ['Bukti Kepemilikan', 'SHM UJI 1', 'Nama Pemilik Agunan', f.owner], ['Alamat Agunan', 'Jl. Percobaan 5', 'Jenis Pengikatan', 'Hak Tanggungan']]) { at(a, 40, y); at(b, 160, y); at(c, 320, y); at(d, 450, y); y += 12; }
    }
    y += 16;
  }
}
// Layout B: every line "label : value", months written as numbers, quality and days in one cell.
function styleB(doc, at) {
  let y = 40; const line = (a, b) => { at(a, 40, y, 9); at(': ' + b, 200, y, 9); y += 13; };
  at('Sistem Layanan Informasi Keuangan', 40, y, 11); y += 20;
  line('No. Laporan', '88/IDEB/UJI/2026'); line('Tanggal Permintaan', '02/12/2026'); y += 8;
  at('Data Pokok Debitur', 40, y, 10); y += 16;
  line('Nama Debitur', 'Sari Uji'); line('No Identitas', '0000000000000088'); line('Tempat Lahir', 'Kota Uji'); line('Tanggal Lahir', '03-05-1990'); y += 8;
  at('Ringkasan Fasilitas', 40, y, 10); y += 16; line('Baki Debet', 'Rp 9.999.000'); y += 8;
  at('Kredit/Pembiayaan', 40, y, 10); y += 16;
  line('Pelapor', 'Bank Uji Syariah'); line('Baki Debet', 'Rp. 500.000'); line('No Rekening', '555'); line('Plafon', 'Rp 2.000.000'); line('Tanggal Jatuh Tempo', '30/06/2027'); line('Kualitas', 'Kurang Lancar'); line('Kondisi', 'Fasilitas Aktif'); y += 6;
  for (let c = 0; c < 6; c++) { at(`${String(6 + c).padStart(2, '0')}/2026`, 44 + c * 60, y, 8); at(['1/0', '1/0', '2/15', '2/45', '3/95', '3/120'][c], 50 + c * 60, y + 12, 8); }
}
make('kunci.pdf', { userPassword: 'rahasia123', ownerPassword: 'pemilik', pdfVersion: '1.7ext3' }, styleA);
make('kunci-lama.pdf', { userPassword: 'rahasia123', ownerPassword: 'pemilik', pdfVersion: '1.4' }, styleA);
make('terbuka.pdf', {}, styleB);
make('bukan-slik.pdf', {}, (doc, at) => at('Undangan rapat bulanan', 40, 40));
make('gambar.pdf', {}, doc => doc.rect(40, 40, 300, 300).fill('#888'));
