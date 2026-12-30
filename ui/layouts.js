import { amount, date, mapPdf, toLines, norm, BY, HEADINGS, clean, monthRow, two, activeLabel } from './pdfmap.js';

const lineText = line => line.cells.map(c => c.s).join(' ');
const first = line => norm(line?.cells[0]?.s || '');
const between = (line, left, right) => (line?.cells || [])
  .filter(c => c.x >= left && c.x < right).map(c => c.s).join(' ').trim();

// Each month owns two boxes. Use the month centers to keep empty months empty,
// including when a row label shares the same baseline as the first pair.
function history(lines, facility) {
  let index = 0;
  for (const [i, line] of lines.entries()) {
    const months = monthRow(line);
    if (!months || months.length < 6) continue;
    const width = (months.at(-1).x - months[0].x) / (months.length - 1);
    const rows = lines.slice(i + 1, i + 4).filter(row =>
      row.p === line.p && row.y - line.y < line.h * 2.7 && !monthRow(row));
    for (const m of months) {
      const values = rows.flatMap(row => between(row, m.x - width / 2, m.x + width / 2)
        .split(/\s+/).filter(v => /^\d{1,5}$/.test(v)));
      if (values.length !== 2 || !/^[1-5]$/.test(values[0]) || index >= 24) continue;
      const prefix = 'tahunBulan' + two(++index);
      facility[prefix] = String(m.y) + two(m.m);
      facility[prefix + 'Kol'] = values[0];
      facility[prefix + 'Ht'] = values[1];
    }
  }
}

function finish(body, tanggalHasil, notes, company = false) {
  const facilities = Object.values(body.fasilitas).flat();
  if (!body.dataPokokDebitur.length && !facilities.length) {
    return { error: 'Nama dan fasilitas belum dapat dibaca. Coba file teks iDeb.' };
  }
  if (!body.dataPokokDebitur[0]?.namaDebitur) notes.push('Nama debitur tidak terbaca.');
  if (!body.nomorLaporan) notes.push('Nomor laporan tidak terbaca.');
  if (!facilities.length) notes.push('Rincian fasilitas tidak ditemukan.');
  if (body.ringkasanFasilitas.bakiDebetTotal == null) notes.push('Total baki debet sumber tidak ditemukan.');
  for (const [key, name] of Object.entries({ ljkKet: 'Pelapor', bakiDebet: 'Baki debet', kualitas: 'Kualitas', kondisiKet: 'Kondisi', plafonAwal: 'Plafon awal' })) {
    const count = facilities.filter(f => f[key] == null || f[key] === '').length;
    if (count) notes.push(name + ' tidak terbaca pada ' + count + ' fasilitas.');
  }
  const missing = facilities.filter(f => activeLabel(f.kondisiKet) && !f.tahunBulan01);
  if (missing.length) notes.push('Riwayat bulanan kosong pada ' + missing.length + ' fasilitas aktif.');
  return { data: { header: { tanggalHasil }, [company ? 'perusahaan' : 'individual']: body }, notes };
}

function readColumns(headers, rows) {
  return headers.cells.map((header, i) => {
    const right = headers.cells[i + 1]?.x ?? Infinity;
    return rows.map(line => between(line, header.x - 3, right - 3)).filter(Boolean).join(' ');
  });
}

function identity(lines, index) {
  const person = {};
  for (let i = index; i < lines.length; i++) {
    const row = lines[i];
    if (i > index && ['namasesuaiidentitas', 'namabadanusaha', 'ringkasanfasilitas'].includes(first(row))) break;
    if (row.p !== lines[index].p) break;
    if (i !== index && !['alamat', 'pekerjaan'].includes(first(row))) continue;
    let end = i + 1;
    while (end < lines.length && lines[end].p === row.p && lines[end].y - lines[end - 1].y < row.h * 2.2
      && !['alamat', 'pekerjaan', 'namasesuaiidentitas', 'namabadanusaha', 'ringkasanfasilitas'].includes(first(lines[end]))) end++;
    const values = readColumns(row, lines.slice(i + 1, end));
    row.cells.forEach((cell, k) => {
      const label = norm(cell.s), value = values[k];
      if (!value) return;
      if (label.startsWith('pelapor')) person.pelaporKet = value.replace(/\s*\/\s*\d{1,2} \w+ \d{4}$/, '').trim();
      else if (label.startsWith('jeniskelamin')) [person.jenisKelaminKet, person.npwp] = value.split(/\s*\/\s*/);
      else if (label.startsWith('tempat') && label.endsWith('lahir')) {
        person.tempatLahir = value.split('/')[0].trim();
        person.tanggalLahir = date(value);
      } else {
        const field = BY.identity[label];
        if (field) person[field] = clean(field, value);
      }
    });
    if (first(row) === 'pekerjaan') break;
  }
  return person;
}

// The small panel at top right is independent of the search fields on the left.
function panelValue(lines, label) {
  for (const [i, row] of lines.entries()) {
    const header = row.cells.find(c => norm(c.s) === label);
    if (!header) continue;
    for (const next of lines.slice(i + 1, i + 4)) {
      if (next.p !== row.p || next.y - row.y > row.h * 3) break;
      const value = next.cells.find(c => Math.abs(c.x - header.x) < 4);
      if (value) return value.s.trim();
    }
  }
  return '';
}

function officialSummary(lines) {
  const output = {};
  const start = lines.findIndex(l => first(l) === 'ringkasanfasilitas');
  if (start < 0) return output;
  for (const row of lines.slice(start + 1, start + 12)) {
    if (first(row) === 'jumlahkreditur') break;
    const key = first(row);
    if (!['plafonefektif', 'bakidebet'].includes(key)) continue;
    const values = row.cells.slice(1).map(c => c.s);
    const total = values.filter(s => /^(?:Rp\s*)?[\d.,]+$/i.test(s)).at(-1);
    if (total) output[key === 'bakidebet' ? 'bakiDebetTotal' : 'plafonEfektifTotal'] = amount(total);
    const pair = values.join(' ').match(/\b([1-5])\s*\/\s*([A-Za-z]+ \d{4})/);
    if (pair) {
      output.kualitasTerburuk = pair[1];
      output.kualitasBulanDataTerburuk = date(pair[2]);
    }
  }
  return output;
}

function officialFacility(block) {
  const header = block[0];
  const stop = block.findIndex((row, i) => i > 0 && (monthRow(row) || first(row) === 'norekening'));
  const values = readColumns(header, block.slice(1, stop < 0 ? 2 : stop));
  const f = { halaman: header.p + 1 };
  header.cells.forEach((c, i) => {
    const field = BY.facility[norm(c.s)];
    if (field) f[field] = clean(field, values[i]);
  });
  history(block, f);

  // Two independent label/value columns. A missing account must not take the
  // adjacent quality as its value. Column anchors follow the scaled header.
  const scale = (header.cells[1].x - header.cells[0].x) / 144;
  const x = offset => header.cells[0].x + offset * scale;
  let target = f, fields = BY.facility;
  for (const [i, line] of block.entries()) {
    const key = first(line);
    if (key === 'agunan' || key === 'penjamin') target = null;
    if (key === 'jenisagunan' || key === 'namapenjamin') {
      const collateral = key === 'jenisagunan';
      fields = collateral ? BY.collateral : BY.guarantor;
      target = {};
      (f[collateral ? 'agunan' : 'penjamin'] ??= []).push(target);
      const columns = readColumns(line, block.slice(i + 1, i + 2));
      line.cells.forEach((c, j) => {
        const field = fields[norm(c.s)];
        if (field) target[field] = clean(field, columns[j]);
      });
      continue;
    }
    if (!target || i === 0) continue;
    for (const [left, value, right] of [[-10, 119, 259], [259, 388, 545]]) {
      const label = norm(between(line, x(left), x(value)));
      const field = fields[label];
      if (!field || field === 'ljkKet' || field === 'bakiDebet') continue;
      const raw = between(line, x(value), x(right));
      if (raw) target[field] = clean(field, raw);
    }
  }
  return f;
}

function readOfficial(lines) {
  const body = {
    nomorLaporan: panelValue(lines, 'nomorlaporan'),
    posisiDataTerakhir: date(panelValue(lines, 'posisidataterakhir')).slice(0, 6),
    ringkasanFasilitas: officialSummary(lines), dataPokokDebitur: [], fasilitas: {},
  };
  const notes = [], blocks = [];
  let kind = 'kreditPembiayan', company = false;
  for (const [i, line] of lines.entries()) {
    const key = first(line);
    if (['namasesuaiidentitas', 'namabadanusaha'].includes(key) && line.cells.length > 1) {
      company ||= key === 'namabadanusaha';
      const person = identity(lines, i);
      if (person.namaDebitur) body.dataPokokDebitur.push(person);
    }
    const heading = HEADINGS[key];
    if (line.cells.length === 1 && ['kreditPembiayan', 'lc', 'suratBerharga', 'garansiYgDiberikan', 'fasilitasLain'].includes(heading)) kind = heading;
    if (key === 'pelapor' && norm(line.cells[1]?.s || '') === 'cabang' && line.cells.some(c => norm(c.s) === 'bakidebet')) {
      blocks.push({ start: i, kind });
    }
  }
  blocks.forEach(({ start, kind }, i) => {
    const block = lines.slice(start, blocks[i + 1]?.start);
    (body.fasilitas[kind] ??= []).push(officialFacility(block));
  });
  const accounts = lines.filter(row => ['norekening', 'nomorrekening'].includes(first(row))).length;
  if (accounts && accounts !== blocks.length) notes.push('Jumlah rincian rekening dan blok pelapor berbeda. Periksa kelengkapan fasilitas.');
  return finish(body, date(panelValue(lines, 'tanggalpermintaan')), notes, company);
}

// Landscape recap prints each facility on two lines followed by its own grid.
// Positions are offsets from the column titles, never from the borrower name.
function readRecap(lines, text) {
  const header = lines.find(row => row.cells.some(c => norm(c.s) === 'tglakad'));
  const anchor = key => header.cells.find(c => norm(c.s) === key)?.x;
  const scale = (anchor('jumlahharitgk') - anchor('tglakad')) / 311;
  if (!(scale > 0)) return { error: 'Kolom rekap tidak lengkap. Pilih file iDeb asli.' };
  const x = n => anchor('tglakad') + (n - 377) * scale;
  const cell = (row, a, b) => between(row, x(a), x(b));
  const idPattern = /^(\d{8,20})\s*[-–]\s*(.+?)\s*\(\s*[^()]+\s*\)\s*$/;
  const people = lines.map(row => lineText(row).trim().match(idPattern)).filter(Boolean);
  if (new Set(people.map(m => m[1])).size !== 1) return { error: 'Rekap ini memerlukan satu identitas debitur. Pilih laporan per debitur.' };
  const [, noIdentitas, namaDebitur] = people[0];
  const facilities = [], notes = [];
  for (const [i, row] of lines.entries()) {
    if (!/^\d+$/.test(cell(row, 22, 60)) || !date(cell(row, 361, 437))) continue;
    const second = lines[i + 1], third = lines[i + 2];
    const balance = amount(cell(second, 437, 505));
    const info = cell(row, 766, 1000);
    const f = {
      halaman: row.p + 1, ljkKet: cell(row, 60, 304),
      tanggalAkadAwal: date(cell(row, 361, 437)), tanggalJatuhTempo: date(cell(second, 361, 437)),
      plafonAwal: amount(cell(row, 437, 505)), bakiDebet: balance,
      angsuran: amount(cell(row, 554, 619)), kualitas: clean('kualitas', cell(second, 554, 619)),
      tunggakanBunga: amount(cell(row, 619, 679)), denda: amount(cell(second, 619, 679)),
      jumlahHariTunggakan: amount(cell(row, 679, 765)),
      frekuensiRestrukturisasi: amount(cell(second, 679, 765)),
      sukuBungaImbalan: clean('sukuBungaImbalan', cell(second, 505, 554)),
      jenisKreditPembiayaanKet: cell(third, 60, 360), infoKredit: [cell(row, 304, 361), info].filter(Boolean).join(' · '),
      kondisiKet: balance > 0 ? 'Saldo berjalan' : 'Saldo nol', kondisi: balance > 0 ? '00' : '',
    };
    const collateral = cell(second, 766, 1000);
    if (/^agunan\b/i.test(collateral)) f.agunan = [{ jenisAgunanKet: collateral }];
    const grid = lines.slice(i + 3, i + 7);
    history(grid, f);
    if (grid.filter(row => monthRow(row)).length !== 2) notes.push('Periksa riwayat fasilitas pada halaman ' + f.halaman + '.');
    facilities.push(f);
  }
  const total = key => {
    const line = lines.find(l => first(l) === key);
    return line ? amount(line.cells[1]?.s || '') : null;
  };
  const worst = text.match(/Kualitas Terburuk [^\n:]*:\s*([1-5])[^\n]*?(\d\d)\/(\d{4})/i);
  const lastMonth = facilities.flatMap(f => Object.entries(f).filter(([key]) => /^tahunBulan\d\d$/.test(key)).map(([, v]) => v)).sort().at(-1);
  const body = {
    nomorLaporan: text.match(/No\.?\s*Laporan IDEB\s*:\s*(\S+)/i)?.[1],
    posisiDataTerakhir: lastMonth, formatRekap: true,
    dataPokokDebitur: [{ namaDebitur, noIdentitas }],
    ringkasanFasilitas: {
      bakiDebetTotal: total('totalbakidebet') ?? total('grandtotalbakidebet'),
      plafonAwalTotal: total('totalplafondawal') ?? total('grandtotalplafondawal'),
      kualitasTerburuk: worst?.[1], kualitasBulanDataTerburuk: worst ? worst[3] + worst[2] : '',
    },
    fasilitas: { kreditPembiayan: facilities },
  };
  const sum = key => facilities.reduce((n, f) => n + (f[key] || 0), 0);
  const installment = lines.find(l => first(l) === 'totalplafondawal')?.cells[3];
  if (installment && Math.abs(sum('angsuran') - amount(installment.s)) > 1) notes.push('Total angsuran berbeda dari rekap.');
  if (body.ringkasanFasilitas.plafonAwalTotal != null && sum('plafonAwal') !== body.ringkasanFasilitas.plafonAwalTotal) notes.push('Total plafon awal berbeda dari rekap.');
  const printed = text.match(/Tgl Cetak Laporan [^:\n]*:\s*([^\n]+)/i)?.[1];
  return finish(body, date(printed || ''), notes);
}

export function mapDocument(pages) {
  const lines = pages.flatMap((page, p) => toLines(page).map(row => ({ ...row, p })));
  const text = lines.map(lineText).join('\n');
  if (/slik|ideb/i.test(text) && /tgl akad/i.test(text) && /bakidebet/i.test(text) && /nama bank/i.test(text)) return readRecap(lines, text);
  if (/ringkasan fasilitas/i.test(text) && /pelapor\s+cabang\s+baki debet\s+tanggal update/i.test(text)
    && /data pokok debitur/i.test(text) && /kualitas\s*\/\s*jumlah hari/i.test(text)) {
    return readOfficial(lines.filter(row => !/nomor laporan.*\|.*operator/i.test(lineText(row))));
  }
  return mapPdf(pages);
}
