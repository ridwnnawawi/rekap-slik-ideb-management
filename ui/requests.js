import { day, rupiah, totals, worst } from './calc.js';
import { esc, icon } from './summary.js';
import { renderPdf } from './pdf.js';
import { stages, stage, stamp, now, masked, linkedMatch, issues, nextNo, duplicateKey, readWorkbook, REJECTED, ID_TYPES, idType, idLabel, normId, validId, GENDERS, dmy } from './register.js';

const $ = q=>document.querySelector(q);
const modal=$('#requestDialog'), viewer=$('#ktpDialog');
const T=window.__TAURI__;
const btn=(action,title,kind='',disabled=false,key='')=>`<button type="button" class="btn ${kind}" data-work="${action}" ${key?`data-key="${esc(key)}"`:''} ${disabled?'disabled':''}>${title}</button>`;
const options=(pairs,selected)=>pairs.map(([v,t])=>`<option value="${esc(v)}" ${String(selected)===String(v)?'selected':''}>${esc(t)}</option>`).join('');
const field=(key,title,value='',attrs='')=>`<label>${title}<input name="${key}" value="${esc(value)}" ${attrs}></label>`;
const clock=(key,title,value)=>field(key,title,value,'type="datetime-local" step="1"');
const when=s=>s ? day(s.slice(0,10))+' '+s.slice(11,16) : '—';
const duration=x=>x.ready && x.arrived ? Math.round((Date.parse(x.ready+'Z')-Date.parse(x.arrived+'Z'))/60000) : null;
const status=x=>`<span class="reqStage s${stage(x)}">${stages[stage(x)]}</span>`;
const stampInput=s=>s.length===16 ? s+':00' : s;
const emptyFilter=()=>({q:'',phase:'',month:'',ao:'',needs:false});
let api, register={revision:0,rows:[]}, filter=emptyFilter(), current, preview, pending=false, failed='', mode='all', spvs=[], formKind='';
const entry=id=>register.rows.find(x=>x.id===id);
const candidates=x=>api.reports().filter(r=>linkedMatch(x,r));
const linked=x=>x.report && candidates(x).find(r=>r.id===x.report);
const warnings=x=>[...issues(x),...(x.report&&!linked(x)&&staff()?['Periksa identitas laporan tertaut']:[])];
const formRows=x=>x.batch ? register.rows.filter(r=>r.batch===x.batch) : [x];
const me=()=>api.user();
const staff=()=>['admin','petugas'].includes(me().peran);
const isDb=()=>api.mode()==='database';

/* Tiap halaman pengajuan: judul, penjelasan, tahap yang ditampilkan. */
const MODES = {
  all: { title:'Semua pengajuan', sub:'Register pengajuan iDeb', phases:null },
  mine: { title:'Pengajuan saya', sub:'Pantau pengajuan iDeb Anda dan buka hasilnya', phases:null },
  approve: { title:'Persetujuan SPV', sub:'Pengajuan iDeb dari tim Anda', phases:null, start:'0' },
  queue: { title:'Antrean iDeb', sub:'Pengajuan yang sudah disetujui SPV, siap diproses di situs OJK', phases:[1,2] },
};

export async function initRequests(services) {
  api=services;
  try { register=await api.call('load_requests'); failed=''; }
  catch (e) { failed=typeof e==='string'?e:'Register pengajuan tidak tersedia.'; }
  if(isDb() && (me().peran==='admin' || me().peran==='petugas')) { try { spvs=(await api.call('users_list')).filter(u=>u.peran==='spv'&&u.aktif); } catch { spvs=[]; } }
  updateCount();
}
export function counts() {
  const rows=register.rows, n=s=>rows.filter(x=>stage(x)===s).length;
  return { wait:n(0), queue:n(1), process:n(2), ready:n(3), done:n(4), rejected:n(REJECTED), total:rows.length };
}
function updateCount() {
  const c=counts(), p=me().peran;
  const badge={ approve:c.wait, queue:c.queue+c.process, mine:c.ready, pengajuan: staff() && !isDb() ? c.wait+c.queue+c.process : 0 };
  for(const [k,v] of Object.entries(badge)) {
    const el=document.querySelector(`[data-go="${k}"] .count`);
    if(el) { el.hidden=!v; el.textContent=v; }
  }
}
export function resetRequests() { filter=emptyFilter(); }
export function requestLinks(r) {
  if(r.sample || !register.rows.length) return '';
  const matches=register.rows.filter(x=>linkedMatch(x,r) && (x.report===r.id || !x.report));
  if(!matches.length) return '';
  const tied=matches.filter(x=>x.report===r.id);
  return `<div class="reqLink">${icon('clipboard',16)}<span>${tied.length ? 'Tertaut ke '+tied.length+' pengajuan' : matches.length+' pengajuan dengan nomor identitas sama'}</span>
    <button class="link" data-work="${matches.length===1?'entry':'matches'}" data-key="${esc(matches[0].id)}">${matches.length===1?'Buka pengajuan':'Lihat daftar'} ${icon('arrow',15)}</button></div>`;
}
function inMode(x) {
  const m=MODES[mode];
  return !m.phases || m.phases.includes(stage(x));
}
function filtered() {
  const q=filter.q.toLowerCase().trim();
  return register.rows.filter(x=>inMode(x) && (!filter.month || stamp(x).slice(0,7)===filter.month) &&
    (!filter.ao || filter.ao===x.ao) && (!filter.needs || warnings(x).length) &&
    [x.identity,x.name,x.reference,x.ao,x.batch,x.officer,x.recipient,x.creator].some(v=>(v||'').toLowerCase().includes(q)))
    .sort((a,b)=>(mode==='queue' ? stamp(a).localeCompare(stamp(b)) : stamp(b).localeCompare(stamp(a))) || b.no-a.no);
}
const visible=()=>filtered().filter(x=>!filter.phase || stage(x)===+filter.phase);
const phaseList=()=>MODES[mode].phases || [0,1,2,3,4,REJECTED];
const phaseTabs=rows=>[['','Semua'],...phaseList().map(i=>[String(i),stages[i]])].map(([i,s])=>
  `<button data-work="phase" data-key="${i}" aria-pressed="${i===filter.phase}">${s} <b>${i===''?rows.length:rows.filter(x=>stage(x)===+i).length}</b></button>`).join('');

function rowActions(x) {
  const r=linked(x), out=[], st=stage(x);
  if(x.ktp) out.push(`<button class="link" data-work="ktpView" data-key="${esc(x.id)}">${icon('idcard',13)} Lihat KTP</button>`);
  if(me().peran==='spv' && st===0) out.push(btn('approve','Setujui','main small',false,x.id), btn('reject','Tolak','small',false,x.id));
  if(r) {
    out.push(`<button class="link" data-work="view" data-key="${esc(x.id)}">${me().peran==='marketing' && !x.received ? 'Buka hasil baru' : 'Lihat rekap'}</button>`);
    if(api.originals()[r.id]) out.push(`<button class="link" data-work="original" data-key="${esc(x.id)}">${icon('download',13)} File asli</button>`);
    if(st===4 && staff()) out.push(`<button class="link" data-work="analysis" data-key="${esc(x.id)}">Analisis ${icon('arrow',13)}</button>`);
  } else if(st===REJECTED) out.push(`<small class="issue">${esc(x.reason)}</small>`);
  else if(st>=2 && staff()) out.push('Belum tertaut');
  return out.join('') || '—';
}
function table(rows) {
  if (!rows.length) {
    const empty=register.rows.length, narrowed=!!(filter.q||filter.month||filter.ao||filter.needs);
    const hint=mode==='approve' ? 'Tidak ada pengajuan yang menunggu persetujuan.' : mode==='queue' ? 'Antrean kosong. Pengajuan muncul di sini setelah disetujui SPV.' :
      me().peran==='marketing' ? 'Ajukan iDeb untuk nasabah Anda. Pengajuan dikirim ke SPV untuk disetujui.' : 'Impor register dari Excel atau tunggu pengajuan marketing.';
    return `<div class="reqEmpty">${icon('clipboard',36)}
    <h2>${empty && narrowed ? 'Tidak ada pengajuan yang cocok' : filter.phase ? 'Tidak ada pengajuan di tahap ini' : 'Belum ada pengajuan di sini'}</h2>
    <p>${empty && narrowed ? 'Atur ulang filter untuk melihat semua pengajuan.' : hint}</p>
    ${empty && narrowed ? btn('reset','Atur ulang filter') : me().peran==='marketing' ? btn('new',icon('send',16)+' Ajukan iDeb','main') : ''}</div>`;
  }
  return `<div class="scrollTable"><table class="reqTable"><thead><tr><th>No.</th><th>Nasabah / No. ID</th>
    <th>AO / Wilayah</th><th>${mode==='approve'?'Diajukan':'Masuk / Diajukan'}</th><th>Kode reff</th><th>Tahap</th><th>Hasil SLIK</th></tr></thead>
    <tbody>${rows.map(x=>{
      const flagged=issues(x).some(s=>s.includes('mendahului'));
      return `<tr data-work="entry" data-key="${esc(x.id)}"><td>${x.no||'—'}</td>
      <td>${staff() ? `<button class="link">${esc(x.name)}</button>${copyBtn(x.name,'nama')}<small>${esc(idLabel(x))} <span class="idNo">${esc(x.identity)}</span>${copyBtn(x.identity,'No. ID')}</small>`
        : `<button class="link">${esc(x.name)}</button><small>${esc(idLabel(x))} ${esc(masked(x.identity))}</small>`}${x.purpose?`<small class="purposeCell" title="${esc(x.purpose)}">Keperluan: ${esc(x.purpose)}</small>`:''}</td>
      <td>${esc(x.ao)}<small>${esc(x.city)||'—'}</small></td><td>${esc(day(stamp(x).slice(0,10)))}<small>${x.arrived?'Masuk':'Diajukan'} ${stamp(x).slice(11,16)}</small></td>
      <td>${esc(x.reference)||'—'}</td><td>${status(x)}${staff()&&flagged?'<small class="issue">Periksa tanggal</small>':staff()&&!x.docs?'<small class="issue">Cek kelengkapan</small>':''}${staff()&&!x.ktp&&stage(x)!==REJECTED?'<small class="ktpMissing">KTP belum dilampirkan</small>':''}</td>
      <td class="acts2">${rowActions(x)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}
export function requestPage(which='all') {
  if(which!==mode) { mode=which; filter=emptyFilter(); if(MODES[mode].start) filter.phase=MODES[mode].start; }
  const m=MODES[mode];
  if (failed) return `<header class="head"><div class="who"><h1>${m.title}</h1></div></header><p class="warn">${esc(failed)}</p>${btn('retry','Muat ulang')}`;
  const aos=[...new Set(register.rows.map(x=>x.ao))].sort((a,b)=>a.localeCompare(b,'id'));
  const months=[...new Set(register.rows.map(x=>stamp(x).slice(0,7)))].sort().reverse();
  if(!aos.includes(filter.ao)) filter.ao='';
  if(!months.includes(filter.month)) filter.month='';
  const all=filtered(), rows=visible();
  const acts = me().peran==='marketing' ? btn('new',icon('send',16)+' Ajukan iDeb','main')
    : staff() && mode==='all' ? btn('import',icon('upload',16)+' Impor Excel')+btn('export',icon('save',16)+' Ekspor Excel','',!rows.length)+btn('manual','+ Catat manual','main')
    : staff() && mode==='queue' ? btn('upload',icon('upload',16)+' Unggah hasil iDeb','main') : '';
  return `<div class="requests"><header class="head"><div class="who"><h1>${m.title}</h1>
    <p class="ids">${m.sub}</p></div>
    <div class="acts">${btn('refresh',icon('reset',16)+' Muat ulang')}${acts}</div></header>
    <div class="reqPhases">${phaseTabs(all)}</div>
    <div class="reqSearch"><input type="search" id="reqSearch" aria-label="Cari pengajuan" placeholder="Nama, nomor ID, AO, kode reff" value="${esc(filter.q)}">
    <select id="reqMonth" aria-label="Bulan masuk atau diajukan">${options([['','Semua bulan'],...months.map(m=>[m,day(m)])],filter.month)}</select>
    ${me().peran==='marketing'?'':`<select id="reqAO" aria-label="AO pengaju">${options([['','Semua AO'],...aos.map(a=>[a,a])],filter.ao)}</select>`}
    ${staff()?`<label><input type="checkbox" id="reqNeeds" ${filter.needs?'checked':''}> Perlu diperiksa</label>`:''}
    <button class="link" data-work="reset">Atur ulang</button></div>
    <div id="reqTable">${table(rows)}</div>
    <p class="hint">${staff() ? 'Klik nama untuk memproses. Pemeriksaan iDeb dilakukan di situs OJK. Ekspor Excel mengikuti filter di atas dengan format DAFTAR OJK CHEKING.' : 'Klik nama untuk melihat perjalanan pengajuan.'}</p></div>`;
}

/* ---------- beranda ---------- */
export function homePage() {
  const c=counts(), u=me(), p=u.peran;
  const card=(k,label,n,sub,go,tone='')=>`<button class="stat ${tone}" data-go="${go}" data-phase="${k}"><span class="k">${label}</span><span class="v">${n}</span><span class="s">${sub}</span></button>`;
  let cards='', list='', title='', lead='';
  if(p==='marketing') {
    title='Halo, '+esc(u.nama); lead='Ajukan iDeb untuk nasabah, pantau persetujuan SPV dan proses petugas, lalu buka hasilnya di sini.';
    cards=card('0','Menunggu SPV',c.wait,'belum diputuskan','mine')+card('','Sedang diproses',c.queue+c.process,'antre atau proses iDeb','mine')+
      card('3','Hasil baru',c.ready,'belum Anda buka','mine',c.ready?'good':'')+card(String(REJECTED),'Ditolak SPV',c.rejected,'lihat alasannya','mine',c.rejected?'bad':'');
    mode='mine'; filter=emptyFilter(); filter.phase=c.ready?'3':'';
    list=`<div class="sectionHead"><h2>${c.ready?'Hasil yang siap dibuka':'Pengajuan terbaru'}</h2><button class="link" data-go="mine">Semua pengajuan ${icon('arrow',13)}</button></div>${table(visible().slice(0,8))}`;
  } else if(p==='spv') {
    title='Persetujuan iDeb'; lead='Setujui atau tolak pengajuan iDeb dari marketing tim Anda. Yang disetujui langsung masuk antrean petugas iDeb.';
    cards=card('0','Menunggu keputusan',c.wait,'pengajuan tim','approve',c.wait?'warn':'')+card('','Diproses petugas',c.queue+c.process,'setelah disetujui','approve')+
      card('3','Hasil tersedia',c.ready+c.done,'sudah selesai','approve')+card(String(REJECTED),'Ditolak',c.rejected,'oleh Anda','approve');
    mode='approve'; filter=emptyFilter(); filter.phase='0';
    list=`<div class="sectionHead"><h2>Menunggu keputusan Anda</h2><button class="link" data-go="approve">Semua pengajuan tim ${icon('arrow',13)}</button></div>${table(visible().slice(0,10))}`;
  } else {
    title='Proses iDeb'; lead='Antrean dari SPV diproses di situs OJK, lalu unggah file hasilnya. Hasil otomatis tertaut ke pengajuan dan tersedia untuk marketing.';
    cards=card('1','Antre iDeb',c.queue,'disetujui SPV, belum diproses','queue',c.queue?'warn':'')+card('2','Proses iDeb',c.process,'menunggu file hasil','queue')+
      card('3','Belum dibuka marketing',c.ready,'hasil sudah tersedia','pengajuan')+card('0','Menunggu SPV',c.wait,'belum masuk antrean','pengajuan');
    mode='queue'; filter=emptyFilter();
    list=`<div class="sectionHead"><h2>Antrean iDeb</h2><button class="link" data-go="queue">Buka antrean ${icon('arrow',13)}</button></div>${table(visible().slice(0,10))}`;
  }
  const acts = p==='marketing' ? btn('new',icon('send',16)+' Ajukan iDeb','main') : staff() ? btn('upload',icon('upload',16)+' Unggah hasil iDeb','main') : '';
  return `<div class="requests home"><header class="head"><div class="who"><h1>${title}</h1><p class="ids">${lead}</p></div><div class="acts">${btn('refresh',icon('reset',16)+' Muat ulang')}${acts}</div></header>
    ${failed?`<p class="warn">${esc(failed)}</p>`:''}
    <div class="homeStats">${cards}</div>${list}</div>`;
}
export function presetPhase(k) { filter.phase=k||''; }

function updateTable(){
  $('.reqPhases').innerHTML=phaseTabs(filtered());
  $('#reqTable').innerHTML=table(visible());
  const ex=$('[data-work=export]'); if(ex) ex.disabled=!visible().length;
}
function display(title,body,buttons,wide=false) {
  modal.classList.toggle('wide',wide);
  modal.innerHTML=`<div class="reqTop"><h2 id="reqTitle">${esc(title)}</h2>
    <button type="button" aria-label="Tutup" data-work="close">${icon('close')}</button></div>
    <form id="reqForm" autocomplete="off"><div class="reqBody">${body}</div>
    <footer><span id="reqError" role="alert"></span>${buttons}</footer></form>`;
  if(!modal.open) modal.showModal();
  $('.reqBody').scrollTop=0;
}
const idTypeSelect=(t)=>`<label>Jenis ID<select name="id_type" data-idtype>${options(Object.entries(ID_TYPES).map(([k,v])=>[k,v.label]),t)}</select></label>`;
const idAttrs=t=>`required inputmode="${ID_TYPES[t].mode}" placeholder="${ID_TYPES[t].hint}" maxlength="24" autocapitalize="characters"`;
/* Lampiran KTP per nasabah. File dipilih atau diseret ke baris, diperiksa aplikasi (JPG/PNG/PDF, maks. 5 MB), dititipkan di memori sampai pengajuan disimpan. */
export const ktpSize=n=>n>=1048576?(n/1048576).toFixed(1).replace('.',',')+' MB':Math.max(1,Math.round(n/1024))+' KB';
const KTP_ACCEPT='.jpg,.jpeg,.png,.pdf';
const ktpEmpty=need=>need?'Wajib. Pilih foto atau PDF KTP, atau seret file ke baris ini.':'Tidak wajib untuk formulir kertas, tetapi sebaiknya dilampirkan agar data bisa dicocokkan.';
const ktpBox=(x={},need=true)=>`<div class="ktpBox${x.ktp?' has':''}" data-ktp-box data-need="${need?1:''}">
  <input type="file" accept="${KTP_ACCEPT}" hidden data-ktp-file>
  <div class="ktpThumb">${icon('idcard',22)}</div>
  <div class="ktpInfo"><b>KTP${need?' <span class="req" title="Wajib">*</span>':''}</b><span data-ktp-label>${x.ktp?esc(x.ktp.name)+' · '+ktpSize(x.ktp.size)+' · tersimpan':ktpEmpty(need)}</span></div>
  <div class="ktpActs">${x.ktp?`<button type="button" class="btn small" data-work="ktpView" data-key="${esc(x.id)}">Lihat</button>`:''}
    <button type="button" class="btn small" data-ktp-pick>${x.ktp?'Ganti':icon('upload',14)+' Lampirkan KTP'}</button>
    <button type="button" class="btn small" data-ktp-clear hidden>Hapus</button></div></div>`;
const newLine=(x={})=>{ const t=x.identity?idType(x):'NIK'; return `<fieldset class="reqLine">
  ${idTypeSelect(t)}
  ${field('identity','No. identitas',x.identity||'',idAttrs(t))}
  ${field('name','Nama sesuai identitas',x.name||'','required maxlength="160"')}
  ${field('birth','Tempat lahir',x.birth||'','maxlength="100"') }
  ${birthFields(x)}
  ${field('city','Kab/Kota',x.city||'','maxlength="100"') }
  <label>Kelengkapan<select name="docs">${options([...new Set(['','KTP','NPWP','KTP + NPWP','SIM','Paspor',x.docs||''])].map(k=>[k,k||'Belum diisi']),x.docs||'')}</select></label>
  <button type="button" data-work="removeLine" aria-label="Hapus baris" title="Hapus baris">${icon('close',16)}</button>
  ${ktpBox(x,formKind==='mine')}</fieldset>`; };
const today=()=>now().slice(0,10);
const birthFields=x=>`${field('birth_date','Tanggal lahir',x.birth_date||'',`type="date" min="1900-01-01" max="${today()}"`)}
  <label>Jenis kelamin<select name="gender">${options([['','Pilih'],...Object.entries(GENDERS)],x.gender||'')}</select></label>`;
/* Tombol salin kecil; dipakai petugas saat mengisi formulir SLIK Web OJK. */
const copyBtn=(value,what)=>value?`<button type="button" class="copy" data-copy="${esc(value)}" title="Salin ${esc(what)}" aria-label="Salin ${esc(what)}">${icon('copy',13)}</button>`:'';
/* Data permintaan iDeb sesuai isian SLIK Web: nomor identitas, nama, tempat lahir. */
function slikPanel(x) {
  const rows=[['Jenis debitur','Perseorangan'],['Jenis identitas',idLabel(x)],['Nomor identitas',x.identity],['Nama sesuai identitas',x.name],
    ['Tempat lahir',x.birth],['Tanggal lahir',dmy(x.birth_date)],['Jenis kelamin',GENDERS[x.gender]],['Kab/Kota',x.city],['Kode reff',x.reference]].filter(([,v])=>v);
  const all=rows.map(([k,v])=>k+': '+v).join('\n');
  return `<div class="slikCopy"><div class="slikHead"><b>${icon('copy',15)} Data untuk SLIK Web OJK</b><button type="button" class="btn small" data-copy="${esc(all)}" data-label="Semua data">Salin semua</button></div>
    <dl>${rows.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd><span>${esc(v)}</span>${k==='Jenis debitur'?'':copyBtn(v,k.toLowerCase())}</dd></div>`).join('')}</dl></div>`;
}
/* Marketing: pengajuan iDeb di aplikasi (pengganti formulir kertas). */
const purposeField=v=>`<label class="purpose"><span>Keperluan pengajuan SLIK <span class="req" title="Wajib">*</span></span><textarea name="purpose" rows="2" minlength="10" maxlength="500" required autocomplete="off" spellcheck="false" placeholder="mis. Pembiayaan modal kerja Rp100 juta">${esc(v||'')}</textarea><small class="hint">Ketik sendiri, minimal 10 karakter. Dibaca SPV dan petugas SLIK.</small></label>`;
function marketingForm(x) {
  current=x||null; formKind='mine';
  display(x?'Ubah pengajuan iDeb':'Ajukan iDeb',`<p class="hint">Pengajuan dikirim ke SPV Anda untuk disetujui. Setelah disetujui, petugas iDeb memprosesnya di situs OJK.</p>
    <div class="reqSection"><h3>Nasabah yang diperiksa</h3>${x?'':btn('addLine','+ Tambah nasabah')}</div>
    <div id="reqLines">${newLine(x)}</div>
    ${purposeField(x?.purpose)}
    <p class="hint">Lampirkan KTP tiap nasabah (foto JPG/PNG atau PDF, maks. 5 MB) agar petugas bisa mencocokkan data. Pilih jenis ID sesuai dokumen: NIK 16 digit, NPWP 15/16 digit, SIM 12–14 digit, paspor huruf dan angka. AO pengaju: <b>${esc(me().ao)}</b>.</p>`,
    btn('close','Batal')+btn('submitMine',x?'Simpan perubahan':icon('send',16)+' Kirim ke SPV','main'),true);
  $('#reqForm [name=identity]').focus();
}
function readLines() {
  const seen=new Set();
  return [...document.querySelectorAll('.reqLine')].map((el,i)=>{
    const vals=formValues(el), t=vals.id_type, identity=normId(t,vals.identity);
    if(!vals.name) throw `Isi nama nasabah baris ${i+1}.`;
    if(vals.birth_date && (vals.birth_date<'1900-01-01' || vals.birth_date>today())) throw `Periksa tanggal lahir baris ${i+1}.`;
    if(!validId(t,identity)) throw `No. identitas baris ${i+1} belum sesuai: ${ID_TYPES[t].label} harus ${ID_TYPES[t].hint}.`;
    if (seen.has(identity)) throw `No. ID baris ${i+1} sudah ada di pengajuan ini.`;
    seen.add(identity);
    return {...vals,identity};
  });
}
const lineTokens=()=>[...document.querySelectorAll('.reqLine')].map(el=>el.querySelector('[data-ktp-box]')?.dataset.token||'');
function readPurpose() {
  const v=$('#reqForm [name=purpose]').value.trim();
  if(v.length<10) throw 'Isi keperluan pengajuan SLIK (minimal 10 karakter).';
  return v;
}
/* Petugas: mencatat pengajuan dari formulir kertas / jalur lama. */
function newForm(){
  formKind='manual';
  display('Catat pengajuan manual',`<p class="hint">Untuk pengajuan yang tidak lewat aplikasi (formulir kertas). Pengajuan langsung masuk antrean iDeb tanpa persetujuan SPV di aplikasi.</p><div class="reqGrid">
    ${field('ao','AO / marketing pengaju','','required maxlength="100"')}
    ${clock('arrived','Tanggal masuk',now())}</div>
    <div class="reqSection"><h3>Daftar nasabah</h3>${btn('addLine','+ Tambah nasabah')}</div>
    <div id="reqLines">${newLine()}</div>
    ${purposeField('')}
    <p class="hint">NIK 16 digit, NPWP 15/16 digit, SIM 12–14 digit, paspor huruf dan angka. Lampirkan KTP dari formulir kertas bila ada.</p>`,
    btn('close','Batal')+btn('submit','Catat pengajuan','main'),true);
  $('#reqForm [name=ao]').focus();
}
function formValues(container) {
  return Object.fromEntries([...container.querySelectorAll('[name]')].map(el=>[el.name,el.type==='datetime-local'?stampInput(el.value):el.value.trim()]));
}
function readNew() {
  const common=formValues($('.reqGrid'));
  if(!common.arrived || !common.ao) throw 'Isi nama AO dan tanggal masuk.';
  const lines=readLines(), purpose=readPurpose();
  const batch='F-'+common.arrived.slice(0,10).replaceAll('-','')+'-'+crypto.randomUUID().slice(0,8).toUpperCase();
  let no=nextNo(register.rows,common.arrived);
  return lines.map(vals=>({...vals,purpose,ao:common.ao,arrived:common.arrived,submitted:common.arrived,officer:me().nama||api.settings().analyst||'',id:crypto.randomUUID(),batch,no:no++,source:'Dicatat petugas'}));
}
async function reload() {
  register=await api.call('load_requests'); updateCount();
}
async function save(changes,ktp) {
  register=await api.call('save_requests',{revision:register.revision,changes,ktp:ktp||null});
  updateCount();
  api.draw();
}
async function exportFile(rows,form=false) {
  const name=await api.call('export_register',{ids:rows.map(x=>x.id),form});
  if(name) {
    if(modal.open) $('#reqError').textContent='Excel tersimpan.';
    else api.toast(esc(name)+' tersimpan');
  }
}

function reportSelect(x) {
  const matches=candidates(x);
  return `<label>Hasil dari riwayat<select id="reqReport" name="report">
    ${options([['',matches.length?'Pilih hasil SLIK':'Belum ada hasil dengan No. ID ini'], ...matches.map(r=>[r.id,[r.name,day(r.result_date),r.report_no || r.source].filter(Boolean).join(' / ')])],x.report)}
    </select></label>`;
}
function showReportSummary(){
  const r=candidates(current).find(x=>x.id===$('#reqReport').value);
  const box=$('#reqReportInfo');
  if(!r) {box.textContent='Hanya laporan dengan No. ID yang cocok yang bisa ditautkan. Periksa nama dan tanggal sebelum menyimpan.';return;}
  const t=totals(r), k=worst(r);
  box.innerHTML=`<b>${esc(r.name)}</b> · ${esc(day(r.result_date))} · ${t.count} aktif · Baki debet ${rupiah(t.balance)} · ${k.kol?'Kol terburuk '+k.kol:'Kol belum tersedia'}
    ${r.parts.length<r.total_parts || r.notes.length || r.reported_balance!=null && Math.abs(t.balance-r.reported_balance)>=.005?'<p class="issue">Periksa kelengkapan dan angka pada sumber sebelum digunakan.</p>':''}
    ${r.name.trim().toLowerCase()!==current.name.trim().toLowerCase()?'<p class="issue">Nama berbeda dari pengajuan. Periksa identitas pada laporan.</p>':''}
    ${r.result_date && r.result_date.slice(0,10)<stamp(current).slice(0,10)?'<p class="issue">Hasil ini lebih lama dari pengajuan. Periksa tanggal dan nomor laporan.</p>':''}`;
}
/* Perjalanan pengajuan, dipakai semua peran. */
function timeline(x) {
  const step=(done,label,time,extra='')=>`<li class="${done?'done':''}"><b>${label}</b><span>${done?esc(when(time)):'—'}${extra?' · '+extra:''}</span></li>`;
  const rej=stage(x)===REJECTED;
  return `<ol class="timeline">
    ${step(!!x.submitted||!!x.arrived,'Diajukan',x.submitted||x.arrived,esc(x.creator?x.creator+' / AO '+x.ao:'AO '+x.ao))}
    ${rej ? step(true,'Ditolak SPV',x.rejected,esc(x.approver)+' · <span class="issue">'+esc(x.reason)+'</span>') : step(!!x.arrived,'Disetujui SPV / masuk antrean',x.arrived,esc(x.approver||''))}
    ${rej?'':step(!!(x.started||x.reference),'Proses iDeb di OJK',x.started,x.reference?'kode reff '+esc(x.reference):'')}
    ${rej?'':step(!!x.ready,'Hasil tersedia',x.ready)}
    ${rej?'':step(!!x.received,'Diterima marketing',x.received,esc(x.recipient||''))}</ol>`;
}
function detail(x) {
  current=x;
  const st=stage(x), r=linked(x), mine=me().peran==='marketing';
  const buttons=[];
  if(mine && st===0 && x.creator===me().login) buttons.push(btn('editMine','Ubah pengajuan'));
  if(me().peran==='spv' && st===0) buttons.push(btn('reject','Tolak','',false,x.id),btn('approve','Setujui','main',false,x.id));
  if(r && api.originals()[r.id]) buttons.push(btn('original',icon('download',16)+' File asli OJK','',false,x.id));
  if(r) buttons.push(btn('view',mine&&!x.received?'Buka hasil':'Lihat rekap','main',false,x.id));
  if(!buttons.length) buttons.push(btn('close','Tutup','main'));
  display('Pengajuan iDeb',`<div class="reqSection"><h3>${esc(x.name)}</h3>${status(x)}</div>
    <p class="hint">${esc(idLabel(x))} ${esc(masked(x.identity))} · ${esc(x.docs||'Kelengkapan belum diisi')}${x.birth?' · '+esc(x.birth):''}${x.birth_date?', '+esc(dmy(x.birth_date)):''}${x.gender?' · '+esc(GENDERS[x.gender]):''}${x.city?' · '+esc(x.city):''}</p>
    ${x.purpose?`<p class="purposeView"><b>Keperluan:</b> ${esc(x.purpose)}</p>`:''}
    ${ktpRow(x)}
    ${timeline(x)}
    ${st===3&&mine?'<p class="fine">Hasil iDeb sudah tersedia. Membuka hasil dicatat sebagai serah terima.</p>':''}`, buttons.join(''));
}
/* Baris KTP di detail/proses: lihat, atau (petugas) lampirkan/ganti langsung. */
function ktpRow(x) {
  return `<div class="ktpRow" id="ktpRow">${icon('idcard',18)}<span>${x.ktp?`KTP: <b>${esc(x.ktp.name)}</b> · ${ktpSize(x.ktp.size)}`:'<span class="ktpMissing">Belum ada KTP</span>'+(staff()?' <small class="hint">Lampirkan dari berkas nasabah bila ada.</small>':'')}</span>
    ${x.ktp?btn('ktpView',icon('idcard',15)+' Lihat KTP','small main',false,x.id):''}
    ${staff()?`<input type="file" accept="${KTP_ACCEPT}" hidden data-ktp-attach data-key="${esc(x.id)}"><button type="button" class="btn small" data-ktp-attach-pick>${x.ktp?'Ganti KTP':icon('upload',14)+' Lampirkan KTP'}</button>`:''}</div>`;
}
function rejectForm(x) {
  current=x;
  display('Tolak pengajuan',`<h3>${esc(x.name)}</h3><p class="hint">AO ${esc(x.ao)} · diajukan ${esc(when(x.submitted))}</p>
    <label>Alasan penolakan (dibaca marketing)<textarea name="reason" rows="3" maxlength="500" required></textarea></label>`,
    btn('close','Batal')+btn('confirmReject','Tolak pengajuan','danger',false,x.id));
  $('#reqForm [name=reason]').focus();
}
function edit(x) {
  current=x;
  const step=stage(x), r=linked(x), notes=warnings(x), mins=duration(x);
  const next=['Catat masuk tanpa SPV','Mulai proses iDeb','Simpan hasil','Catat serah terima manual','',''][step];
  const hints=[
    isDb() ? 'Menunggu persetujuan SPV di aplikasi. Untuk pengajuan formulir kertas, petugas bisa mencatat masuk langsung.' : 'Petugas memeriksa formulir, mengisi nama petugas, lalu mencatat waktu masuk.',
    'Lakukan pemeriksaan di situs iDeb OJK di luar aplikasi. Catat kode reff bila tersedia.',
    'Unggah file hasil iDeb atau pilih hasil di riwayat. Hanya hasil dengan No. ID yang sama yang bisa ditautkan.',
    isDb() ? 'Hasil sudah tersedia untuk marketing. Serah terima tercatat otomatis saat marketing membuka hasil, atau catat manual bila hasil cetak diserahkan langsung.' : 'Catat AO penerima dan waktu penyerahan hasil setelah diterima marketing.',
    'Selesai. Hasil bisa dipakai marketing sebagai bahan pengajuan pembiayaan.',
    'Pengajuan ditolak SPV: '+(x.reason||'')
  ];
  display('Pengajuan SLIK',`<div class="reqSection"><h3>${esc(x.name)}</h3>${status(x)}</div>
    <p class="hint">${esc([x.batch,x.no && 'No. '+x.no,x.source,x.creator && 'Dari '+x.creator,x.approver && 'Disetujui '+x.approver].filter(Boolean).join(' · '))}</p>
    ${x.purpose?`<p class="purposeView"><b>Keperluan:</b> ${esc(x.purpose)}</p>`:''}
    ${ktpRow(x)}
    <div class="reqSteps">${stages.slice(0,5).map((s,i)=>`<span class="${i===step?'live':i<step&&step!==REJECTED?'past':''}">${i+1}. ${s}</span>`).join('')}</div>
    <p>${esc(hints[step])}</p>
    ${notes.length?`<p class="warn">${notes.map(esc).join('. ')}.</p>`:''}
    ${step!==REJECTED?slikPanel(x):''}
    <details class="reqIdentity"><summary>${esc(idLabel(x))} ${esc(x.identity)} · ${esc(x.ao)} · ${esc(x.docs || 'Kelengkapan belum diisi')} <b>Ubah data</b></summary>
    <div class="reqGrid three">
      ${idTypeSelect(idType(x))}
      ${field('identity','No. identitas',x.identity,idAttrs(idType(x))) }
      ${field('name','Nama',x.name,'required maxlength="160"')}
      ${field('ao','AO pengaju',x.ao,'required maxlength="100"')}
      ${field('birth','Tempat lahir',x.birth)}
      ${birthFields(x)}
      ${field('city','Kab/Kota',x.city)}
      <label>Kelengkapan<select name="docs">${options([...new Set(['','KTP','NPWP','KTP + NPWP','SIM','Paspor',x.docs])].map(k=>[k,k||'Belum diisi']),x.docs)}</select></label></div>
    </details>
    <div class="reqGrid three">
      ${field('officer','Petugas SLIK',x.officer || me().nama || api.settings().analyst || '','maxlength="100"')}
      ${clock('arrived','Tanggal masuk',x.arrived)}
      ${field('reference','Kode reff',x.reference,'maxlength="120"')}
    </div>
    <p class="hint">${x.started?'Mulai iDeb '+esc(when(x.started))+' · ':''}${mins!=null && mins>=0?'Dari masuk hingga jadi '+mins+' menit. ':''}Waktu yang masih kosong diisi saat mencatat tahap terkait.</p>
    <div class="reqMatch"><div id="reqChoice">${reportSelect(x)}</div>${btn('openResult',icon('upload',16)+' Unggah file hasil')}</div>
    <div class="hint" id="reqReportInfo"></div>
    <div class="reqGrid three">${clock('ready','Tanggal jadi',x.ready)}${field('recipient','AO penerima',x.recipient,'maxlength="100"') }${clock('received','Tanggal diterima',x.received)}</div>
    ${field('note','Catatan petugas',x.note,'maxlength="2000"')}
    <div class="reqExtras">
      ${r?btn('view','Lihat rekap','link')+btn('analysis','Analisis pembiayaan','link'):''}
    </div>`,
    (step===REJECTED?'':btn('save','Simpan perubahan',next?'':'main'))+(next?btn('advance',next,'main'):''),true);
  showReportSummary();
}
function updated(advance) {
  const step=stage(current);
  const x={...current,...formValues($('#reqForm'))};
  x.identity=normId(x.id_type,x.identity);
  const instant=now();
  if (!x.name || !x.ao) throw 'Periksa nama dan AO.';
  if (x.birth_date && (x.birth_date<'1900-01-01' || x.birth_date>today())) throw 'Periksa tanggal lahir.';
  if (!validId(x.id_type,x.identity)) throw `No. identitas belum sesuai: ${ID_TYPES[x.id_type].label} harus ${ID_TYPES[x.id_type].hint}.`;
  if(advance && step===0) x.arrived ||= instant;
  if(advance && step===1) x.started ||= instant;
  if((advance && step===2) || (x.report && !current.report && !x.ready)) x.ready ||= instant;
  if(advance && step===3) { x.received ||= instant; x.recipient ||= x.ao; }
  if(!x.arrived && (x.reference || x.started || x.ready || x.received || current.arrived)) throw 'Isi tanggal masuk lebih dulu.';
  if(x.arrived && !current.arrived && !x.officer) throw 'Isi nama petugas SLIK.';
  if(x.arrived && (!x.no || current.arrived.slice(0,7)!==x.arrived.slice(0,7))) x.no=nextNo(register.rows,x.arrived);
  if(x.report && !linked(x)) throw 'Nomor ID berbeda. Lepaskan tautan, simpan perubahan dan pilih laporan yang sesuai.';
  if(x.ready && !x.report && !current.ready) throw 'Pilih hasil SLIK yang cocok lebih dulu.';
  if(!x.ready && x.report) throw 'Isi tanggal jadi untuk hasil yang ditautkan.';
  if((x.received || x.recipient) && !(x.ready && x.received && x.recipient)) throw 'Lengkapi tanggal jadi, AO penerima, dan waktu diterima.';
  if(x.received && !current.received && !x.report) throw 'Tautkan hasil sebelum mencatat serah terima.';
  if(x.ready && x.ready<x.arrived || x.received && x.received<x.ready) throw 'Periksa urutan tanggal masuk, jadi dan diterima.';
  if(x.started && (x.started<x.arrived || x.ready && x.started>x.ready)) throw 'Periksa waktu proses iDeb, masuk dan jadi.';
  return x;
}

async function readFile(file) {
  if(!file || !/\.xlsx$/i.test(file.name) || file.size>8388608) throw 'Pilih file .xlsx hingga 8 MB.';
  const parts=await api.call('decode_register',{bytes:Array.from(new Uint8Array(await file.arrayBuffer()))});
  preview=readWorkbook(parts,file.name,register.rows);
  const {accepted,skipped,duplicates}=preview;
  const flags=accepted.filter(x=>issues(x).some(t=>t.includes('mendahului'))).length;
  display('Pratinjau impor pengajuan',`<h3>${esc(file.name)}</h3>
    <p><b>${accepted.length} pengajuan baru</b> · ${duplicates} sudah tercatat · ${skipped.length} dilewati</p>
    <p class="hint">Baris yang hanya berisi nomor urut diabaikan. Data yang sudah ada tetap dipertahankan. Hasil iDeb ditautkan terpisah setelah identitas diperiksa.</p>
    ${flags?`<p class="warn">${flags} pengajuan memiliki tanggal yang perlu diperiksa. Nilai asli dipertahankan.</p>`:''}
    ${skipped.length?`<details><summary>Alasan baris dilewati</summary>${skipped.map(x=>`<p>${esc(x)}</p>`).join('')}</details>`:''}
    <div class="reqPreview"><table><thead><tr><th>No.</th><th>Nasabah</th><th>Nomor ID</th><th>AO</th><th>Masuk / Diajukan</th><th>Tahap</th></tr></thead>
    <tbody>${accepted.map(x=>`<tr><td>${x.no||'—'}</td><td>${esc(x.name)}</td><td>${esc(idLabel(x))} ${masked(x.identity)}</td>
    <td>${esc(x.ao)}</td><td>${esc(when(stamp(x)))}</td><td>${status(x)}</td></tr>`).join('')}</tbody></table></div>`,
    btn('close','Batal')+btn('confirmImport','Impor '+accepted.length+' pengajuan','main',!accepted.length),true);
}

/* Petugas mengunggah beberapa hasil sekaligus: tautkan otomatis ke pengajuan yang No. ID-nya sama. */
async function uploadResults() {
  const result=await api.importResult();
  if(result) await linkResults(result);
}
export async function linkResults(result) {
  await reload();
  const ok=result.filter(x=>x.ok), bad=result.filter(x=>!x.ok);
  const changes=[], instant=now();
  for(const item of ok) {
    const r=api.reports().find(x=>x.id===item.id); if(!r) continue;
    const open=register.rows.filter(x=>!x.report && [1,2].includes(stage(x)) && linkedMatch(x,r)).sort((a,b)=>stamp(b).localeCompare(stamp(a)));
    if(open.length) changes.push({...open[0], report:r.id, ready:instant, started:open[0].started||open[0].arrived||instant, officer:open[0].officer||me().nama});
  }
  if(changes.length) await save(changes);
  api.draw();
  const msg=[changes.length?`${changes.length} hasil ditautkan ke pengajuan dan tersedia untuk marketing`:'Tidak ada pengajuan antrean dengan No. ID yang sama. Tautkan manual dari pengajuannya.',
    ...bad.slice(0,3).map(x=>esc(x.file)+': '+esc(x.message))];
  api.toast(msg.join('<br>'), !changes.length || bad.length>0);
}

async function action(op,key) {
  if(op==='new') { if(me().peran==='marketing') marketingForm(); else newForm(); }
  if(op==='ktpView') await openKtp(key?entry(key):current);
  if(op==='manual') newForm();
  if(op==='editMine') marketingForm(current);
  if(op==='close') modal.close();
  if(op==='reset') {resetRequests(); if(MODES[mode].start) filter.phase=MODES[mode].start; api.draw();}
  if(op==='retry' || op==='refresh') {await initRequests(api); await api.refresh(); api.toast('Data terbaru dimuat');}
  if(op==='matches') {resetRequests(); filter.q=entry(key).identity; api.list();}
  if(op==='phase') {filter.phase=filter.phase===key?'':key; updateTable();}
  if(op==='entry') { const x=entry(key); staff() ? edit(x) : detail(x); }
  if(op==='addLine') {
    $('#reqLines').insertAdjacentHTML('beforeend',newLine());
    $('.reqLine:last-child input').focus();
  }
  if(op==='submit') {
    const rows=readNew(), tokens=lineTokens(), ktp={};
    rows.forEach((x,i)=>{ if(tokens[i]) ktp[x.id]=tokens[i]; });
    await save(rows,ktp);
    modal.close(); api.toast(rows.length+' pengajuan dicatat dan masuk antrean iDeb');
  }
  if(op==='submitMine') {
    const lines=readLines(), purpose=readPurpose(), tokens=lineTokens();
    lines.forEach((v,i)=>{ if(!tokens[i] && !current?.ktp) throw `Lampirkan KTP ${v.name.toUpperCase()} (foto JPG/PNG atau PDF, maks. 5 MB).`; });
    const batch=current?current.batch:'F-'+now().slice(0,10).replaceAll('-','')+'-'+crypto.randomUUID().slice(0,8).toUpperCase();
    const rows=lines.map(v=>({...v,purpose,batch,id:current?current.id:''}));
    register=await api.call('submit_requests',{rows,ktp:tokens});
    updateCount(); modal.close(); api.draw();
    api.toast(current?'Pengajuan diperbarui':rows.length+' pengajuan dikirim ke SPV');
  }
  if(op==='approve') {
    register=await api.call('decide',{id:key,approve:true,reason:''});
    updateCount(); if(modal.open) modal.close(); api.draw(); api.toast('Disetujui, masuk antrean iDeb');
  }
  if(op==='reject') rejectForm(entry(key));
  if(op==='confirmReject') {
    const reason=$('#reqForm [name=reason]').value.trim();
    if(reason.length<5) throw 'Isi alasan penolakan.';
    register=await api.call('decide',{id:key,approve:false,reason});
    updateCount(); modal.close(); api.draw(); api.toast('Pengajuan ditolak');
  }
  if(op==='import') $('#reqExcel').click();
  if(op==='upload') await uploadResults();
  if(op==='confirmImport') {
    const n=preview.accepted.length;
    await save(preview.accepted);
    resetRequests(); modal.close(); api.draw();
    api.toast(n+' pengajuan diimpor');
  }
  if(op==='export') await exportFile(visible());
  if(op==='openResult') {
    const result=await api.importResult();
    if(!result) return;
    const choice=$('#reqReport').value;
    const fresh=candidates(current).filter(r=>result.some(item=>item.ok && item.id===r.id));
    $('#reqChoice').innerHTML=reportSelect({...current,report:fresh.length===1?fresh[0].id:choice});
    showReportSummary();
    const bad=result.filter(r=>!r.ok);
    $('#reqError').textContent=(fresh.length===1 ? 'Hasil cocok dan sudah dipilih. Klik Simpan hasil.' : fresh.length ? fresh.length+' hasil cocok. Pilih di daftar hasil.' : 'Tidak ada hasil baru yang cocok. Periksa nomor ID.')+
      (bad.length?' '+bad[0].message:'');
  }
  if(op==='save' || op==='advance') {
    const x=updated(op==='advance');
    await save([x]);
    if(op==='advance' && stage(x) < 4) edit(entry(x.id));
    else {modal.close();api.toast('Pengajuan tersimpan · '+stages[stage(x)]);}
  }
  if(op==='original') {
    const x=key?entry(key):current, r=linked(x);
    if(!r) throw 'Hasil belum tersedia.';
    const name=await api.call('download_original',{id:r.id});
    if(name) api.toast(esc(name)+' tersimpan');
  }
  if(op==='view'||op==='analysis') {
    const x=key?entry(key):current;
    if(!x?.report) throw 'Tautan hasil belum tersedia.';
    if(isDb()) {
      const rid=await api.call('open_result',{id:x.id});
      if(me().peran==='marketing' && !x.received) await reload();
      if(!api.reports().some(r=>r.id===rid)) await api.refresh();
    }
    const r=linked(x) || api.reports().find(r=>r.id===x.report);
    if(!r) throw 'Hasil belum bisa dibuka. Klik Muat ulang.';
    if(modal.open) modal.close();
    api.view(r.id,op==='analysis'?'analisis':'ringkasan');
  }
}
async function run(work){
  if(pending) return;
  pending=true;
  if($('#reqError')) $('#reqError').textContent='';
  modal.setAttribute('aria-busy','true');
  try {await work();}
  catch(e) {
    const message=typeof e==='string'?e:'Pengajuan belum diproses. Periksa data dan coba lagi.';
    if(modal.open && $('#reqError')) $('#reqError').textContent=message;
    else api.toast(esc(message),true);
  }
  finally {pending=false;modal.setAttribute('aria-busy','false');}
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const t=document.createElement('textarea'); t.value=text; t.style.position='fixed'; t.style.opacity='0';
    (modal.open?modal:document.body).append(t); t.select();
    const ok=document.execCommand('copy'); t.remove(); return ok;
  }
}
document.addEventListener('click',async event=>{
  const el=event.target.closest('[data-copy]');
  if(!el) return;
  event.preventDefault(); event.stopImmediatePropagation();
  const ok=await copyText(el.dataset.copy);
  el.classList.toggle('copied',ok);
  setTimeout(()=>el.classList.remove('copied'),1400);
  const what=el.dataset.label || el.dataset.copy;
  api.toast(ok ? 'Disalin: '+esc(what.length>60?what.slice(0,60)+'…':what) : 'Gagal menyalin. Pilih teks lalu tekan Ctrl+C.', !ok);
}, true);
document.addEventListener('click',event=>{
  const el=event.target.closest('[data-work]');
  if(!el || pending) return;
  const op=el.dataset.work;
  if(op==='removeLine') {
    if(document.querySelectorAll('.reqLine').length>1) el.closest('.reqLine').remove();
    return;
  }
  // Tombol di dalam baris tidak ikut membuka detail baris.
  if(op!=='entry') event.stopPropagation();
  run(()=>action(op,el.dataset.key));
}, true);
document.addEventListener('input',e=>{
  if(modal.contains(e.target) && $('#reqError')) $('#reqError').textContent='';
  const key={reqSearch:'q',reqAO:'ao',reqMonth:'month',reqNeeds:'needs'}[e.target.id];
  if(key) {filter[key]=key==='needs'?e.target.checked:e.target.value;updateTable();}
});
document.addEventListener('change',e=>{
  if(e.target.id==='reqReport') showReportSummary();
  if(e.target.matches('[data-idtype]')) {
    const t=ID_TYPES[e.target.value], box=e.target.closest('.reqLine, .reqGrid'), inp=box?.querySelector('[name=identity]');
    if(inp) { inp.placeholder=t.hint; inp.inputMode=t.mode; inp.focus(); }
  }
});
$('#reqExcel').addEventListener('change',e=>{
  const file=e.target.files[0]; e.target.value='';
  if(file) run(()=>readFile(file));
});
modal.addEventListener('cancel',e=>{if(pending)e.preventDefault();});
modal.addEventListener('submit',e=>e.preventDefault());
modal.addEventListener('close',()=>{
  // KTP yang dipilih tetapi tidak jadi dikirim dibuang dari memori aplikasi.
  for(const b of modal.querySelectorAll('[data-ktp-box]')) if(b.dataset.token) T.core.invoke('ktp_unstage',{token:b.dataset.token}).catch(()=>{});
  modal.replaceChildren(); current=null;preview=null;formKind='';
});

/* ---------- lampiran KTP ---------- */
const sniff=b=>b[0]===0xFF&&b[1]===0xD8 ? 'image/jpeg' : b[0]===0x89&&b[1]===0x50 ? 'image/png' : 'application/pdf';
const dataUrl=(bytes,type)=>new Promise((ok,no)=>{ const r=new FileReader(); r.onload=()=>ok(r.result); r.onerror=no; r.readAsDataURL(new Blob([bytes],{type})); });
async function showStaged(box,meta,bytes) {
  if(box.dataset.token && box.dataset.token!==meta.token) T.core.invoke('ktp_unstage',{token:box.dataset.token}).catch(()=>{});
  box.dataset.token=meta.token;
  box.classList.add('has','fresh');
  box.querySelector('[data-ktp-label]').textContent=meta.name+' · '+ktpSize(meta.size)+' · siap dikirim';
  const thumb=box.querySelector('.ktpThumb');
  if(meta.mime==='application/pdf') thumb.innerHTML=icon('report',22)+'<small>PDF</small>';
  else { const img=new Image(); img.alt='KTP terlampir'; img.src=await dataUrl(bytes,meta.mime); thumb.replaceChildren(img); }
  box.querySelector('[data-ktp-pick]').textContent='Ganti';
  box.querySelector('[data-ktp-clear]').hidden=false;
  if($('#reqError')) $('#reqError').textContent='';
}
function clearStaged(box) {
  if(box.dataset.token) T.core.invoke('ktp_unstage',{token:box.dataset.token}).catch(()=>{});
  delete box.dataset.token;
  box.classList.remove('fresh');
  const kept=box.querySelector('[data-work=ktpView]');
  box.classList.toggle('has',!!kept);
  box.querySelector('[data-ktp-label]').textContent=kept?'KTP lama tetap dipakai':ktpEmpty(!!box.dataset.need);
  box.querySelector('.ktpThumb').innerHTML=icon('idcard',22);
  box.querySelector('[data-ktp-pick]').innerHTML=kept?'Ganti':icon('upload',14)+' Lampirkan KTP';
  box.querySelector('[data-ktp-clear]').hidden=true;
}
/* File dari pemilih file: isi mentah dikirim ke aplikasi, yang memeriksa jenis (dari isi file) dan ukuran. */
async function stageFile(file) {
  if(file.size>5*1048576) throw `File KTP ${ktpSize(file.size)}. Maksimal 5 MB: perkecil foto atau pindai ulang.`;
  const bytes=new Uint8Array(await file.arrayBuffer());
  const meta=await T.core.invoke('ktp_stage',bytes,{headers:{'x-name':encodeURIComponent(file.name)}});
  return {meta,bytes};
}
async function stagePath(path) {
  const meta=await api.call('ktp_stage_path',{path});
  return {meta,bytes:new Uint8Array(await api.call('ktp_peek',{token:meta.token}))};
}
/* Petugas melampirkan/mengganti KTP pengajuan yang sudah tercatat. Isian lain di layar tidak hilang. */
async function attachTo(id,staged) {
  register=await api.call('attach_ktp',{id,token:staged.meta.token});
  updateCount();
  const x=entry(id);
  if(current?.id===id) { current={...current,ktp:x.ktp}; const row=$('#ktpRow'); if(row) row.outerHTML=ktpRow(current); }
  if(!modal.open) api.draw();
  api.toast('KTP tersimpan');
}
document.addEventListener('click',e=>{
  const pick=e.target.closest('[data-ktp-pick],[data-ktp-attach-pick],[data-ktp-clear]');
  if(!pick || pending) return;
  e.preventDefault(); e.stopPropagation();
  if(pick.matches('[data-ktp-clear]')) { clearStaged(pick.closest('[data-ktp-box]')); return; }
  const input=pick.matches('[data-ktp-pick]') ? pick.closest('[data-ktp-box]').querySelector('[data-ktp-file]') : pick.parentElement.querySelector('[data-ktp-attach]');
  input.click();
},true);
document.addEventListener('change',e=>{
  const el=e.target;
  if(!el.matches?.('[data-ktp-file],[data-ktp-attach]')) return;
  const file=el.files[0]; el.value='';
  if(!file) return;
  if(el.matches('[data-ktp-file]')) run(async()=>{ const st=await stageFile(file); await showStaged(el.closest('[data-ktp-box]'),st.meta,st.bytes); });
  else run(async()=>attachTo(el.dataset.key,await stageFile(file)));
});
/* Seret file KTP ke baris nasabah (atau ke dialog proses petugas). */
const boxAt=pos=>{
  if(!modal.open) return null;
  const el=pos && document.elementFromPoint(pos.x/devicePixelRatio,pos.y/devicePixelRatio);
  const line=el?.closest?.('.reqLine'), boxes=[...modal.querySelectorAll('[data-ktp-box]')];
  return line?.querySelector('[data-ktp-box]') || (boxes.length===1 ? boxes[0] : boxes.find(b=>!b.classList.contains('has')) || null);
};
T.event.listen('tauri://drag-over',e=>{
  const b=boxAt(e.payload?.position);
  for(const x of modal.querySelectorAll('.ktpBox.dropping')) if(x!==b) x.classList.remove('dropping');
  b?.classList.add('dropping');
});
T.event.listen('tauri://drag-leave',()=>{ for(const x of modal.querySelectorAll('.dropping')) x.classList.remove('dropping'); });
T.event.listen('tauri://drag-drop',e=>{
  if(!modal.open || !e.payload?.paths?.length) return;
  for(const x of modal.querySelectorAll('.dropping')) x.classList.remove('dropping');
  const path=e.payload.paths[0], box=boxAt(e.payload.position), attach=$('[data-ktp-attach]');
  if(box) run(async()=>{ const st=await stagePath(path); await showStaged(box,st.meta,st.bytes); });
  else if(attach) run(async()=>attachTo(attach.dataset.key,await stagePath(path)));
});

/* Penampil KTP: gambar dari memori (data: URL, tidak ditulis ke disk) di samping data yang diketik di formulir. */
async function openKtp(x) {
  if(!x?.ktp) throw 'KTP belum dilampirkan.';
  const bytes=new Uint8Array(await api.call('ktp_get',{id:x.id})), mime=sniff(bytes), pdf=mime==='application/pdf';
  const data=[['Jenis identitas',idLabel(x)],['Nomor identitas',x.identity,'idNo'],['Nama',x.name],['Tempat lahir',x.birth],['Tanggal lahir',dmy(x.birth_date)],
    ['Jenis kelamin',GENDERS[x.gender]],['Kab/Kota',x.city],['AO pengaju',x.ao],['Keperluan',x.purpose]];
  const mayEdit=staff() && stage(x)!==REJECTED;
  viewer.innerHTML=`<div class="reqTop"><h2 id="ktpTitle">${icon('idcard',18)} KTP · ${esc(x.name)}</h2><button type="button" aria-label="Tutup" data-ktp="close">${icon('close')}</button></div>
    <div class="ktpView"><div class="ktpImage" tabindex="0" aria-label="Gambar KTP, klik untuk perbesar">${pdf?'<div class="ktpPages"><p class="hint">Membuka PDF…</p></div>':`<img alt="KTP ${esc(x.name)}">`}</div>
    <aside class="ktpData"><h3>Data di formulir</h3>
      <dl>${data.map(([k,v,c])=>`<div><dt>${esc(k)}</dt><dd class="${c||''}">${v?esc(v):'<span class="none">Belum diisi</span>'}</dd></div>`).join('')}</dl>
      <p class="hint">Cocokkan dengan KTP: ejaan nama, NIK, tempat dan tanggal lahir, jenis kelamin.</p>
      ${mayEdit?`<button type="button" class="btn" data-ktp="edit" data-key="${esc(x.id)}">Ubah data</button>`:''}
      <p class="fine ktpMeta">${esc(x.ktp.name)} · ${ktpSize(bytes.length)}</p></aside></div>
    <footer><span class="hint">${pdf?'':'Klik gambar: 100% / pas lebar.'}</span><button type="button" class="btn" data-ktp="save" data-key="${esc(x.id)}">${icon('save',15)} Simpan salinan</button><button type="button" class="btn main" data-ktp="close">Tutup</button></footer>`;
  viewer.showModal();
  if(pdf) {
    try { await renderPdf(bytes,viewer.querySelector('.ktpPages')); }
    catch { viewer.querySelector('.ktpPages').innerHTML='<p class="warn">PDF tidak bisa ditampilkan. Gunakan Simpan salinan untuk membukanya.</p>'; }
  } else viewer.querySelector('img').src=await dataUrl(bytes,mime);
}
viewer.addEventListener('click',e=>{
  const z=e.target.closest('.ktpImage img, .ktpImage canvas');
  if(z) { z.closest('.ktpImage').classList.toggle('full'); return; }
  const b=e.target.closest('[data-ktp]'); if(!b) return;
  const op=b.dataset.ktp;
  if(op==='close') viewer.close();
  if(op==='save') T.core.invoke('ktp_save',{id:b.dataset.key}).then(n=>{ if(n) api.toast(esc(n)+' tersimpan'); },x=>api.toast(esc(String(x)),true));
  if(op==='edit') {
    viewer.close();
    const x=entry(b.dataset.key);
    if(!(modal.open && current?.id===x.id && $('.reqIdentity'))) edit(x);
    const d=$('.reqIdentity'); if(d) { d.open=true; d.scrollIntoView({block:'start'}); d.querySelector('[name=name]')?.focus(); }
  }
});
viewer.addEventListener('keydown',e=>{ if((e.key==='+'||e.key==='-') && viewer.querySelector('.ktpImage')) viewer.querySelector('.ktpImage').classList.toggle('full',e.key==='+'); });
viewer.addEventListener('close',()=>viewer.replaceChildren());
