// Synthetic positioned text mirrors the two layouts, including empty monthly cells.
import assert from 'node:assert/strict';
import { mapDocument } from '../ui/layouts.js';
const row = (y, entries) => entries.map(([x, s]) => ({x, y, s, h: 7, w: s.length * 3}));
const grid = (y, year) => row(y, ['Jan','Feb','Mrt','Apr','Mei','Jun','Jul','Agt','Sep','Okt','Nov','Des']
  .map((m,i) => [105 + i*40, m + ' ' + year]));

const report = mapDocument([[
  ...row(30,[[31,'Data Pokok Debitur'],[436,'Nomor Laporan']]),
  ...row(40,[[436,'11/IDEB/UJI/2026']]),
  ...row(55,[[436,'Posisi Data Terakhir']]), ...row(66,[[436,'31 Maret 2026']]),
  ...row(80,[[31,'Nama Sesuai Identitas'],[150,'Identitas'],[235,'Jenis Kelamin / NPWP'],[319,'Tempat / Tgl Lahir'],[419,'Pelapor / Tanggal Update']]),
  ...row(92,[[31,'Dewi Uji'],[150,'NIK /'],[235,'PEREMPUAN /'],[319,'Kota Uji /'],[419,'Bank Uji /']]),
  ...row(101,[[150,'0000000000000011'],[319,'24 Maret 1996'],[419,'12 Maret 2026']]),
  ...row(144,[[31,'Ringkasan Fasilitas']]),
  ...row(160,[[31,'Plafon Efektif'],[105,'2.000.000,00'],[430,'2.000.000,00'],[504,'3 / Maret 2026']]),
  ...row(172,[[31,'Baki Debet'],[105,'500.000,00'],[430,'500.000,00']]),
  ...row(185,[[31,'Kredit/Pembiayaan']]),
  ...row(200,[[36,'Pelapor'],[180,'Cabang'],[368,'Baki Debet'],[464,'Tanggal Update']]),
  ...row(211,[[36,'001 - Bank Uji'],[180,'Pusat'],[368,'Rp 500.000,00'],[464,'27 Maret 2026']]),
  ...grid(230,26), ...row(237,[[32,'Kualitas / Jumlah Hari']]),
  ...row(242,[[32,'Tunggakan'],[103,'1'],[120,'0'],[183,'3'],[199,'105']]),
  ...row(265,[[31,'No Rekening'],[300,'Kualitas'],[427,'3 - Kurang Lancar']]),
  ...row(276,[[31,'Sifat Kredit/Pembiayaan'],[158,'Lainnya'],[300,'Jumlah Hari Tunggakan'],[427,'105']]),
  ...row(290,[[31,'Akad Kredit/Pembiayaan'],[158,'Konvensional'],[300,'Plafon Awal'],[427,'Rp 2.000.000,00']]),
  ...row(301,[[300,'Kondisi'],[427,'Fasilitas Aktif']]),
], [...row(29,[[31,'Agunan']]), ...row(50,[[31,'Penjamin']])]]);
assert.deepEqual(report.notes, []);
const b = report.data.individual;
assert.equal(b.dataPokokDebitur[0].namaDebitur, 'Dewi Uji');
assert.equal(b.dataPokokDebitur[0].noIdentitas, '0000000000000011');
assert.equal(b.ringkasanFasilitas.bakiDebetTotal,500000);
assert.equal(b.fasilitas.kreditPembiayan.length,1);
const [loan] = b.fasilitas.kreditPembiayan;
assert.equal(loan.tahunBulan02,'202603');
assert.equal(loan.tahunBulan02Ht,'105');
assert.equal(loan.kondisiKet,'Fasilitas Aktif');
assert.equal(loan.noRekening,undefined);

const recap = mapDocument([[
  ...row(20,[[40,'Rekap SLIK'],[461,'No Laporan IDEB : 22/IDEB/UJI/2026']]),
  ...row(39,[[40,'0000000000000022 - Nasabah Uji ( Calon Debitur )']]),
  ...row(55,[[377,'Tgl Akad'],[444,'Plafond Awal'],[564,'Angsuran'],[688,'Jumlah Hari Tgk']]),
  ...row(68,[[145,'Nama Bank'],[450,'Bakidebet']]),
  ...row(85,[[42,'1'],[63,'Bank Uji'],[373,'01-01-2025'],[462,'1,000,000'],[581,'80,000'],[642,'2,000'],[705,'45 hari']]),
  ...row(98,[[373,'01-01-2027'],[462,'500,000'],[510,'12% eff'],[576,'2 - DPK'],[650,'1,500']]),
  ...row(110,[[63,'Dana Tunai']]),
  ...grid(130,25), ...row(141,[[31,'Kualitas/Jml Hari Tgk']]),
  ...grid(158,26), ...row(169,[[31,'Kualitas/Jml Hari Tgk'],[143,'2'],[160,'45']]),
  ...row(190,[[351,'Total Bakidebet :'],[462,'500,000']]),
]]);
assert.deepEqual(recap.notes,[]);
const c = recap.data.individual;
assert.equal(c.dataPokokDebitur[0].namaDebitur,'Nasabah Uji');
assert.equal(c.posisiDataTerakhir,'202602');
assert.equal(c.fasilitas.kreditPembiayan[0].angsuran,80000);
assert.equal(c.fasilitas.kreditPembiayan[0].denda,1500);
console.log('Layout iDeb dan rekap cetak lulus');
