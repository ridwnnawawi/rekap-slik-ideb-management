import assert from 'node:assert/strict';
import { activeLabel } from '../ui/pdfmap.js';
import { historyRows, isPaid, loanRows, newFilters } from '../ui/filters.js';

const loans = [
  {lender:'B', active:true, balance:0, kol:1, days:0, condition:'Fasilitas Aktif'},
  {lender:'C', active:false, balance:0, kol:1, condition:'Lunas'},
  {lender:'D', active:false, balance:0, kol:0, condition:'Saldo nol'},
  {lender:'B', active:false, balance:50, kol:5, written_off:true, condition:'Dihapusbukukan'},
  {lender:'A', active:true, balance:20, kol:2, days:3, condition:'Aktif'},
];
for (const s of ['Nonaktif','Non-Aktif','Tidak Aktif','Non Aktif','Lunas']) assert.equal(activeLabel(s), false);
assert.equal(activeLabel('Fasilitas Aktif'),true);
for (const condition of ['Lunas','LUNAS','02','02 - Lunas','Fasilitas Lunas']) assert(isPaid({condition}));
for (const condition of ['Tidak Lunas','Belum lunas','Saldo nol','Nonaktif','Hapus Buku','']) assert(!isPaid({condition}));
const indices = options => loanRows(loans, {...newFilters(),...options}).map(x => x.i);
assert.deepEqual(indices({scope:'active'}), [0,4]);
assert.deepEqual(indices({scope:'paid'}), [1]);
assert.deepEqual(indices({scope:'late'}), [4]);
assert.deepEqual(indices({lender:'B', order:'kol'}), [3,0]);
assert.deepEqual(indices({scope:'closed', order:'balance'}), [3,1,2]);
assert.deepEqual(indices({}), [0,1,2,3,4]);

const reports = [
  {id:'1', name:'Uji B', id_no:'1000', result_date:'2025-01-01',facilities:loans},
  {id:'2', name:'Uji A', id_no:'2000', result_date:'2026-02-09',facilities:loans.slice(2,4)},
];
const names = (args,q='') => historyRows(reports,q,{...newFilters(),...args},new Set(['2'])).map(r => r.id);
assert.deepEqual(names({order:'az'}),['2','1']);
assert.deepEqual(names({order:'newest'}),['2','1']);
assert.deepEqual(names({scope:'paid'}),['1']);
assert.deepEqual(names({scope:'session'}),['2']);
assert.deepEqual(names({scope:'inactive'}),['2']);
assert.deepEqual(names({},'1000'),['1']);
assert.deepEqual(names({}),['1','2']);
console.log('Filter kondisi, urutan, dan riwayat sesi lulus');

