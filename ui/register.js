export const stages = ['Menunggu SPV', 'Antre iDeb', 'Proses iDeb', 'Hasil tersedia', 'Diterima marketing', 'Ditolak SPV'];
export const REJECTED = 5;
export const stage = x => x.rejected ? 5 : x.received && x.recipient ? 4 : x.ready ? 3 :
  x.started || x.reference ? 2 : x.arrived ? 1 : 0;
export const stamp = x => x.arrived || x.submitted;
export const now = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset()*60000).toISOString().slice(0,19);
};
export const digits = v => String(v || '').replace(/[\s.\-]/g,'');
export const masked = v => '•••• ' + v.slice(-4);
/* Jenis identitas debitur perseorangan. Aturan nomor: NIK 16 digit, NPWP 15/16 digit (NPWP 16 = format baru),
   SIM 12–14 digit, paspor huruf+angka tanpa tanda baca (SEOJK 3/2021: karakter selain huruf dan angka tidak disertakan). */
export const ID_TYPES = {
  NIK:    { label:'NIK (KTP)', rule:/^\d{16}$/, hint:'16 digit angka', mode:'numeric' },
  NPWP:   { label:'NPWP', rule:/^\d{15,16}$/, hint:'15 atau 16 digit angka', mode:'numeric' },
  SIM:    { label:'SIM', rule:/^\d{12,14}$/, hint:'12–14 digit angka', mode:'numeric' },
  PASPOR: { label:'Paspor', rule:/^(?=.*\d)[A-Z0-9]{6,20}$/, hint:'huruf dan angka, misal A1234567', mode:'text' },
};
/* Data lama tanpa jenis: 16 digit dianggap NIK, 15 digit NPWP. */
export const idType = x => ID_TYPES[x.id_type] ? x.id_type : String(x.identity||'').length===15 ? 'NPWP' : 'NIK';
export const idLabel = x => ID_TYPES[idType(x)].label;
export const normId = (type, v) => type==='PASPOR' ? String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'') : String(v||'').replace(/\D/g,'');
export const validId = (type, v) => !!ID_TYPES[type] && ID_TYPES[type].rule.test(v);
/* Jenis ID dari Excel lama (tanpa kolom jenis). */
export const guessType = v => /[A-Za-z]/.test(v) ? 'PASPOR' : (v=normId('NIK',v)).length===16 ? 'NIK' : v.length===15 ? 'NPWP' : v.length>=12 && v.length<=14 ? 'SIM' : 'NIK';
export const GENDERS = { L:'Laki-laki', P:'Perempuan' };
export const genderCode = v => /^(L|LAKI)/i.test(String(v||'').trim()) ? 'L' : /^(P|PEREMPUAN|W)/i.test(String(v||'').trim()) ? 'P' : '';
/* Tanggal lahir yyyy-mm-dd ditampilkan dd-mm-yyyy (format isian SLIK Web). */
export const dmy = v => /^\d{4}-\d{2}-\d{2}$/.test(v||'') ? v.slice(8,10)+'-'+v.slice(5,7)+'-'+v.slice(0,4) : '';
export function linkedMatch(x,r) {
  const t=idType(x);
  return !r.sample && validId(t,x.identity) &&
    [r.id_no,...r.identities.flatMap(p=>[p.id_no,p.npwp])].some(v => normId('PASPOR',v) === x.identity);
}
export function issues(x) {
  const notes=[];
  if (!x.docs) notes.push('Kelengkapan belum diisi');
  if (x.ready && x.arrived && x.ready < x.arrived) notes.push('Tanggal jadi mendahului tanggal masuk');
  if (x.received && x.ready && x.received < x.ready) notes.push('Tanggal diterima mendahului tanggal jadi');
  if ((x.received || x.recipient) && !(x.received && x.recipient && x.ready)) notes.push('Data serah terima belum lengkap');
  if (x.ready && !x.report) notes.push('Hasil belum ditautkan');
  return notes;
}
export function nextNo(rows,date) {
  const month = date.slice(0,7);
  return rows.reduce((n,x)=>x.arrived.startsWith(month) ? Math.max(n,x.no || 0) : n,0)+1;
}
export const duplicateKey = x => x.identity + '/' + stamp(x);
const HEAD = ['NO','NO ID','NAMA','TEMPAT LAHIR','KAB/KOTA','AO','TANGGAL MASUK','KODE REFF',
  'TANGGAL JADI','AO PENERIMA','TANGGAL DITERIMA','KELENGKAPAN'];
function xml(s) {
  const doc = new DOMParser().parseFromString(s,'application/xml');
  if (doc.querySelector('parsererror')) throw 'Struktur lembar Excel rusak.';
  return doc;
}
function dateTime(value, base1904) {
  if (!value) return '';
  if (/^\d+(\.\d+)?$/.test(value) && Number(value) > 0 && Number(value) < 2958466) {
    const origin = base1904 ? Date.UTC(1904,0,1) : Date.UTC(1899,11,30);
    return new Date(origin + Math.round(Number(value)*86400)*1000).toISOString().slice(0,19);
  }
  const s=value.trim().replace(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/,(_,d,m,y)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0')).replace(' ','T');
  const iso=s.length===10 ? s+'T00:00:00' : s.length===16 ? s+':00' : s;
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(iso) || !Number.isFinite(Date.parse(iso+'Z')) ||
    new Date(iso+'Z').toISOString().slice(0,19)!==iso) throw 'Tanggal tidak terbaca';
  return iso;
}

export function readWorkbook(parts, source, existing) {
  const base1904 = ['1','true'].includes(xml(parts.book).querySelector('workbookPr')?.getAttribute('date1904'));
  const strings = parts.strings ? [...xml(parts.strings).querySelectorAll('si')].map(si=>si.textContent) : [];
  const doc = xml(parts.sheet);
  const accepted=[], skipped=[], seen=new Set(existing.map(duplicateKey)), ids=new Set(existing.map(x=>x.id));
  let header, duplicates=0;
  for (const row of doc.querySelectorAll('sheetData > row')) {
    const line=row.getAttribute('r');
    const values=Array(22).fill('');
    let numericId=false;
    for(const c of row.querySelectorAll('c')) {
      const col=/^([A-V])\d+$/.exec(c.getAttribute('r'))?.[1];
      if(!col) continue;
      const n=col.charCodeAt(0)-65, t=c.getAttribute('t');
      const v=c.querySelector('v')?.textContent || '';
      values[n]=String(t==='s' ? strings[Number(v)] ?? '' : t==='inlineStr' ? c.querySelector('is')?.textContent ?? '' : v).trim();
      if(n===1 && (!t || t==='n')) numericId=true;
    }
    if(!header) {
      const h=values.map(s=>s.trim().toUpperCase().replace(/\s+/g,' '));
      if(HEAD.every((v,i)=>h[i]===v)) header=h;
      continue;
    }
    if(!values.slice(1,12).some(Boolean)) continue;
    const field=(i,name)=>header[i]===name ? values[i] : '';
    const d=v=>dateTime(v,base1904);
    try {
      const kind=field(21,'JENIS ID').toUpperCase(), id_type=ID_TYPES[kind]?kind:guessType(values[1]), identity=normId(id_type,values[1]);
      if(!validId(id_type,identity) || (numericId && identity.length>15)) throw 'Periksa nomor identitas. Simpan sebagai teks.';
      if(!values[2] || !values[5]) throw 'Nama atau AO kosong';
      const id=field(18,'ID PENGAJUAN') || crypto.randomUUID();
      const x={ id, no:/^\d{1,8}$/.test(values[0]) ? Number(values[0]) : 0,
        identity, id_type, birth_date:(()=>{ try { return d(field(19,'TANGGAL LAHIR')).slice(0,10); } catch { return ''; } })(), gender:genderCode(field(20,'JENIS KELAMIN')), name:values[2], birth:values[3], city:values[4], ao:values[5], arrived:d(values[6]),
        reference:values[7], ready:d(values[8]), recipient:values[9], received:d(values[10]), docs:values[11],
        note:field(12,'CATATAN'), batch:field(14,'NO FORMULIR'), officer:field(15,'PETUGAS SLIK'),
        submitted:d(field(16,'DIAJUKAN PADA')), started:d(field(17,'DIPROSES PADA')), report:'', source:source+' • baris '+line };
      if(!stamp(x)) throw 'Tanggal masuk kosong';
      if(seen.has(duplicateKey(x)) || ids.has(id)) { duplicates++; continue; }
      seen.add(duplicateKey(x)); ids.add(id);
      accepted.push(x);
    } catch(err) { skipped.push('Baris '+line+' — '+(typeof err==='string'?err:'Periksa isi sel')); }
  }
  if(!header) throw 'Judul kolom A–L belum sesuai. Gunakan lembar daftar SLIK dengan kolom NO, NO ID, NAMA hingga KELENGKAPAN.';
  return {accepted, skipped, duplicates};
}

