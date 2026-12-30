// Reads the made-up PDFs with the app's own reader: node tests/pdf.mjs
import fs from 'node:fs'; import assert from 'node:assert/strict';
import { readPdf } from '../ui/pdf.js'; import { amount, date } from '../ui/pdfmap.js';
const open = (n, p) => readPdf(new Uint8Array(fs.readFileSync(new URL(`fixtures/${n}.pdf`, import.meta.url))), p);
for (const [s, v] of [['Rp 5.000.000,00', 5e6], ['5,000,000.00', 5e6], ['Rp. 500.000', 5e5], ['Rp 0', 0], ['12.345', 12345], ['1.250,5', 1250.5]]) assert.equal(amount(s), v, s);
for (const [s, v] of [['30 Juni 2019', '20190630'], ['03-05-1990', '19900503'], ['2026-11-30', '20261130'], ['November 2026', '202611'], ['tidak ada', '']]) assert.equal(date(s), v, s);
for (const n of ['kunci', 'kunci-lama']) {
  assert.deepEqual(await open(n), { locked: 'need' }); assert.deepEqual(await open(n, 'salah'), { locked: 'wrong' });
  const { data, notes } = await open(n, 'rahasia123'); if (process.argv[2]) console.log(JSON.stringify(data, null, 1), notes);
  const b = data.individual, p = b.dataPokokDebitur[0], [f, g, h] = b.fasilitas.kreditPembiayan;
  assert.deepEqual(notes, []); assert.equal(b.fasilitas.kreditPembiayan.length, 3);
  assert.equal(b.nomorLaporan, '77/IDEB/UJI/2026'); assert.equal(b.posisiDataTerakhir, '202611'); assert.equal(data.header.tanggalHasil, '20261201');
  assert.deepEqual([p.namaDebitur, p.noIdentitas, p.tanggalLahir, p.tempatLahir, p.alamat, p.pekerjaanKet, p.pelaporKet], ['Budi Uji', '0000000000000077', '19880412', 'Kota Uji', 'Jl. Percobaan Panjang No. 5 RT 01 RW 02', 'Wiraswasta', 'PT Bank Uji Nusantara']);
  assert.deepEqual([f.ljkKet, f.bakiDebet, f.plafon, f.kualitas, f.jumlahHariTunggakan, f.tunggakanPokok, f.sukuBungaImbalan, f.tanggalJatuhTempo, f.akadKreditPembiayaanKet], ['PT Bank Uji Nusantara', 74500000, 150000000, 2, 34, 1250000, 11.5, '20280915', 'Murabahah']);
  assert.deepEqual([f.tahunBulan01, f.tahunBulan01Kol, f.tahunBulan01Ht, f.tahunBulan05, f.tahunBulan05Kol, f.tahunBulan05Ht, f.tahunBulan24, f.tahunBulan24Kol], ['202611', '2', '34', '202607', '3', '97', '202412', '1']);
  assert.deepEqual([f.agunan[0].jenisAgunanKet, f.agunan[0].nilaiAgunanMenurutLJK, f.agunan[0].namaPemilikAgunan], ['Tanah dan Bangunan', 420000000, 'Budi Uji']);
  assert.deepEqual([g.ljkKet, g.bakiDebet, g.agunan, h.kondisiKet, h.sukuBungaImbalan], ['BPRS Uji Amanah', 500000, undefined, 'Lunas', 18.25]);
}
const b = await open('terbuka'), q = b.data.individual.fasilitas.kreditPembiayan[0]; if (process.argv[2]) console.log(JSON.stringify(b, null, 1));
assert.deepEqual([q.ljkKet, q.bakiDebet, q.kualitas, q.tahunBulan05, q.tahunBulan05Kol, q.tahunBulan06Ht, q.tanggalJatuhTempo], ['Bank Uji Syariah', 500000, 3, '202610', '3', '120', '20270630']);
assert.equal(b.data.individual.dataPokokDebitur[0].tanggalLahir, '19900503');
assert.deepEqual(b.notes, ['Jumlah baki debet yang terbaca berbeda dari ringkasan di PDF.']);
assert.match((await open('bukan-slik')).error, /bukan hasil/); assert.match((await open('gambar')).error, /pindai/);
assert.match((await readPdf(new TextEncoder().encode('%PDF-1.7 rusak'))).error, /rusak/);
console.log('pdf reader ok'); process.exit(0);
