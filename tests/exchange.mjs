// With REKAP_FIXTURE_DIR pointing at shots, run cargo test before this script.
import { start, data, wait, shots, failed, check } from './desktop.mjs';
import fs from 'node:fs';
import path from 'node:path';
async function preview(a,type) {
  const file=path.join(shots,'simulasi-'+type+'.xlsx');
  const {root}=(await a.send('DOM.getDocument')).result;
  const node=(await a.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#reqExcel'})).result;
  await a.send('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[file]});
  for(let i=0;i<30&&!await a.js("!!document.querySelector('[data-work=confirmImport]')");i++)await wait(150);
}
const a=await start();
try {
  await a.click('[data-go=pengajuan]');
  await preview(a,'form');
  check('form has one pending row',await a.js('document.querySelectorAll(".reqPreview .s0").length===1'));
  await a.click('#requestDialog [data-work=close]');
  await preview(a,'register');
  check('delivered stage from Excel',await a.js('document.querySelectorAll(".reqPreview .s4").length===1'));
  await a.click('[data-work=confirmImport]');
  const saved=JSON.parse(fs.readFileSync(path.join(data,'pengajuan.json'),'utf8')).rows[0];
  check('leading zeros preserved',saved.identity==='0000000000000077');
  check('Excel timestamps exact', saved.arrived==='2026-11-10T08:04:18' && saved.ready==='2026-11-10T08:07:22',saved.arrived);
  check('note, reference, serial and officer preserved',saved.note==='Catatan internal'&&saved.reference==='C4'&&saved.no===17&&saved.officer==='Uji');
  check('historical status does not invent linked report',!saved.report && saved.name==='Tes & Contoh');
  await preview(a,'register');
  check('duplicate disabled',await a.js("document.querySelector('[data-work=confirmImport]').disabled"));
  check('no page errors',a.errors.length===0,a.errors);
}finally{await a.stop();}
process.exit(failed?1:0);

