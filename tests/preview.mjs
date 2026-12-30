// Read-only test for the supplied register layout. No screenshots or row values.
import { data, start, wait, failed, check } from './desktop.mjs';
import path from 'node:path';
import fs from 'node:fs';
const source = path.resolve(process.argv[2]);
const a = await start();
try {
  await a.click('[data-go=pengajuan]');
  const {root}=(await a.send('DOM.getDocument')).result;
  const node=(await a.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#reqExcel'})).result;
  await a.send('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[source]});
  for (let i=0;i<35&&!await a.js("!!document.querySelector('[data-work=confirmImport]')");i++) await wait(180);
  const result=await a.js(`[document.querySelectorAll('.reqPreview tbody tr').length,document.querySelectorAll('.reqPreview .s4').length,document.querySelectorAll('.reqPreview .s1').length,document.querySelectorAll('#requestDialog .warn').length]`);
  console.log('Rows, delivered, recorded, warnings',result);
  check('register preview opens', result[0]>0 && a.errors.length===0);
  if (process.argv[3]) check('all nonempty rows',result[0]===+process.argv[3]);
  if(result[0]) await a.click('#requestDialog [data-work=close]');
  check('preview leaves local register untouched',!fs.existsSync(path.join(data,'pengajuan.json')));
} finally {await a.stop();}
process.exit(failed?1:0);

