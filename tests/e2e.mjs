// Run after a build with node tests/e2e.mjs
import { app, shots, data, start, wait, failed, check } from './desktop.mjs';
import fs from 'node:fs';
import path from 'node:path';

const ideb = (over, head = {}) => JSON.stringify({
  header: { tanggalHasil: '20261201101500', nomorBagian: 1, totalBagian: 1, ...head },
  individual: {
    nomorLaporan: 'UJI/1', posisiDataTerakhir: '202611', dataPokokDebitur: [{ namaDebitur: 'Uji <img src=x onerror=window.bad=1>', noIdentitas: '123' }],
    fasilitas: { kreditPembiayan: [{ ljkKet: '<b>LJK</b> "A"', plafon: '10000000', bakiDebet: '6000000', sukuBungaImbalan: '12', kualitas: '2', kondisi: '00', kondisiKet: 'Fasilitas Aktif', tanggalJatuhTempo: '20270530', tahunBulan01: '202611', tahunBulan01Kol: '2', tahunBulan01Ht: '20' }] },
    ...over,
  },
});
const file = (n, s) => { const p = path.join(data, n); fs.writeFileSync(p, s); return p; };
const drop = async (a, list) => { await a.js(`window.__TAURI__.event.emit('tauri://drag-drop', { paths: ${JSON.stringify(list)} })`); await wait(600); };
const count = (a, q) => a.js(`document.querySelectorAll(${JSON.stringify(q)}).length`);
const value = (a, q) => a.js(`document.querySelector(${JSON.stringify(q)}).value`);

let a;
try {
  a = await start();
  check('first start is empty', (await a.text('h1')).includes('Buka file SLIK') && await count(a, '.item') === 0);
  await a.shot('kosong');
  await a.click('[data-go=atur]');
  await a.click('[data-do=sample]');
  check('sample loads', await count(a, '.item') === 5);
  check('summary groups lenders', await count(a,'.lenderLink') > 0);
  await a.click('[data-mode=dark]');
  check('quick dark mode', await a.js("document.documentElement.classList.contains('dark') && document.querySelector('[data-mode=dark]').ariaPressed==='true'"));
  await a.shot('ringkasan');
  await a.click('[data-mode=light]');
  check('quick light mode', await a.js("!document.documentElement.classList.contains('dark')"));
  await a.click('[data-mode=system]');
  await a.send('Emulation.setEmulatedMedia', { features: [{name:'prefers-color-scheme', value:'light'}] });
  await wait(320);
  check('light system theme', await a.js("!document.documentElement.classList.contains('dark')"));
  await a.shot('terang');
  for (const deviceScaleFactor of [1, 1.25, 1.5, 2]) {
    await a.send('Emulation.setDeviceMetricsOverride', {width: 1100, height: 720, deviceScaleFactor, mobile: false});
    await wait(160);
    check('layout at scale ' + deviceScaleFactor, await a.js("document.querySelector('#main').scrollWidth <= document.querySelector('#main').clientWidth"));
  }
  await a.send('Emulation.clearDeviceMetricsOverride');
  await wait(300);
  await a.click('[data-filter=paid]');
  check('only settled facilities', await count(a, '.fac') === 1 && (await a.text('.fac')).includes('Lunas'));
  await a.click('[data-filter=active]');
  check('only active facilities', await count(a, '.fac') === 3 && await count(a, '.fac.done') === 0);
  await a.click('[data-filter=all]');
  check('all facilities', await count(a, '.fac') === 4);
  await a.click('[data-options=loans]');
  await a.js("document.querySelector('#options [name=order]').value='az'");
  await a.shot('filter');
  await a.click('#options [value=apply]');
  check('sort does not change facility indices', await a.js(`document.querySelector('.fac:last-child button').dataset.fac === '1'`));
  await a.click('[data-clear]');
  await a.click('#t-ringkasan');
  await a.click('.lenderLink');
  check('selected lender', await count(a,'.fac') > 0 && await count(a,'[data-clear]') === 1);
  await a.click('[data-filter="all"]');
  await a.shot('riwayat');
  await a.click('[data-fac="0"]');
  check('facility opens', (await a.text('.more'))?.includes('Rp74.500.000'), await a.text('.more'));
  await a.click('[data-id="CONTOH/002/2026"]'); await a.click('[data-tab=analisis]');
  await a.type('[data-num=income]', '12000000');
  check('dots while typing', await value(a, '[data-num=income]') === '12.000.000', await value(a, '[data-num=income]'));
  await a.type('[data-num=ask_amount]', '24000000'); await a.type('[data-num=ask_tenor]', '24'); await a.type('[data-num=ask_margin]', '9,5');
  check('installment is right', (await a.text('#figures')).includes('Rp1.190.000'), await a.text('#figures'));
  const before = await a.text('.sums');
  await a.type('[data-inst]', '3000000');
  check('own installment changes totals', await a.text('.sums') !== before);
  await a.type('textarea', 'catatan uji'); await a.shot('isi');
  await a.click('#clear');
  check('clear starts over and retains history', await count(a, '#main .empty') === 1 && await count(a,'.item') === 5 && await count(a,'.item[aria-current]') === 0);
  await a.shot('awal');
  await a.click('#historyFilter');
  await a.js("document.querySelector('#options [name=order]').value='az'");
  await a.click('#options [value=apply]');
  check('sort history by name', (await a.text('.item .nm')).startsWith('Bagus'));
  await a.click('#historyFilter');
  await a.js("document.querySelector('#options [name=scope]').value='paid'");
  await a.click('#options [value=apply]');
  check('filter history by paid facilities', await count(a, '.item') === 1 && (await a.text('.item .nm')).startsWith('Nur'));
  await a.click('#historyReset');
  await a.click('[data-id="CONTOH/002/2026"]');
  await a.click('[data-tab=agunan]'); await a.shot('agunan');
  await a.click('[data-tab=identitas]'); await a.shot('identitas');
  await a.type('#find', 'hendra');
  check('search filters', await count(a, '.item') === 1);
  await a.click('#clear');
  check('clear resets search', await value(a, '#find') === '' && await count(a,'.item') === 5);
  await a.click('[data-go=atur]'); await a.type('[data-set=institution]', 'BPRS Contoh'); await a.js('document.activeElement.blur()'); await wait(300); await a.shot('atur');

  await a.stop(); a = await start();
  check('reopens clean with history', await count(a, '#main .empty') === 1 && await count(a,'.item') === 5 && await count(a,'.item[aria-current]') === 0);
  await a.click('[data-id="CONTOH/002/2026"]'); await a.click('[data-tab=analisis]');
  const kept = [await value(a, 'textarea'), await value(a, '[data-num=ask_margin]'), await value(a, '[data-inst]')].join('|');
  check('notes survive a restart', kept === 'catatan uji|9,5|3.000.000', kept);

  await drop(a, [file('uji.txt', '\ufeff' + ideb()), file('salah.txt', 'bukan json')]);
  check('file opens, bad one explained', (await a.text('#toast')).includes('salah.txt') && (await a.text('h1')).startsWith('Uji <img'), [await a.text('#toast'), await a.text('h1')]);
  check('file text stays text', !(await a.js(`!!window.bad || !!document.querySelector('#app img, .lend b b')`)));
  await a.shot('impor');
  const part = (n, l) => ideb({ nomorLaporan: 'UJI/2', fasilitas: { kreditPembiayan: [{ ljkKet: l, bakiDebet: 1e6, kualitas: '1', kondisi: '00' }] } }, { nomorBagian: n, totalBagian: 2 });
  await drop(a, [file('p1.txt', part(1, 'Satu'))]);
  check('missing part is announced', (await a.text('.warn'))?.includes('1 dari 2'));
  await drop(a, [file('p2.txt', part(2, 'Dua'))]);
  await a.click('#t-riwayat');
  check('parts join', await a.text('.warn') === null && await count(a, '.fac') === 2);
  await a.click('#clear');
  await drop(a, [file('first.txt', ideb()), file('second.txt', part(2, 'Dua'))]);
  await a.click('#historyFilter');
  await a.js("document.querySelector('#options [name=scope]').value='session'");
  await a.click('#options [value=apply]');
  check('multi-file session contains both reports only', await count(a, '.item') === 2);
  await a.click('#clear');
  check('full history after clearing a batch', await count(a, '.item') === 7 && await count(a, '#main .empty') === 1);

  const pdf0 = n => path.join(app, 'tests/fixtures', n + '.pdf'), slow = () => wait(1500);
  await drop(a, [pdf0('kunci')]); await slow();
  check('password is asked', await a.js(`document.querySelector('#pass').open`) && (await a.text('#pass')).includes('kunci.pdf'));
  await a.shot('password');
  await a.type('#pass .in input', 'salah'); await a.click('#pass [value=yes]'); await slow();
  check('wrong password is said', (await a.text('#pass .wrong')).includes('salah'));
  await a.shot('password-salah');
  await a.click('#pass [type=button]'); await wait(400);
  check('button stays for later', (await a.text('#locked')).includes('Masukkan password'), await a.text('#locked'));
  await a.shot('terkunci');
  await a.click('[data-unlock]'); await slow(); await a.type('#pass .in input', 'rahasia123');
  await a.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }); await slow();
  await a.click('#t-riwayat');
  check('locked PDF opens', (await a.text('h1')) === 'Budi Uji' && await count(a, '.fac') === 3 && (await a.text('.sums')).includes('Rp75.000.000') && await count(a, '#locked > *') === 0, [await a.text('h1'), await a.text('.sums')]);
  await a.click('[data-filter=paid]');
  check('paid condition read from PDF', await count(a,'.fac') === 1 && (await a.text('.fac')).includes('Lunas'));
  await a.click('[data-filter=all]');
  check('totals confirmed', (await a.text('.fine'))?.includes('cocok'));
  await a.shot('pdf');
  await drop(a, [pdf0('terbuka'), pdf0('gambar'), pdf0('bukan-slik')]); await slow();
  check('open PDF needs no password, mismatch is said', (await a.text('h1')) === 'Sari Uji' && (await a.text('.warn'))?.includes('berbeda'), await a.text('h1'));
  check('unreadable PDFs are explained', (await a.text('#toast')).includes('pindai') && (await a.text('#toast')).includes('bukan hasil'), await a.text('#toast'));
  await a.shot('pdf-beda');
  check('password is not stored', !fs.readFileSync(path.join(data, 'library.json'), 'utf8').includes('rahasia123'));

  await a.click('[data-tab=identitas]'); await a.click('[data-do=remove]'); await a.click('#ask [value=no]');
  check('cancel keeps the debtor', await count(a, '.item') === 9);
  await a.click('[data-do=remove]'); await a.click('#ask [value=yes]');
  check('confirming takes it off the list', await count(a, '.item') === 8);
  await a.click('[data-go=rekap]'); await a.click('[data-sort=balance]');
  check('sorting', (await a.text('.all tbody tr')).startsWith('CV Tirta'), await a.text('.all tbody tr'));

  const pdf = async name => {
    await a.click('#printReport');
    const result = await a.send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
    const bytes = Buffer.from(result.result.data, 'base64');
    check('print output ' + name, bytes.length > 10000);
    fs.writeFileSync(path.join(shots, name + '.pdf'), bytes);
  };
  await a.js('window.print = () => {}');
  await a.click('[data-do=pdfall]');
  check('combined PDF follows sorting and escapes text', (await a.text('#preview tbody tr')).includes('CV Tirta') &&
    await count(a, '#preview tbody tr') === 8 && await count(a, '#preview img') === 0);
  await pdf('semua');
  await a.click('#closeReport');
  await a.click('[data-id="CONTOH/001/2026"]'); await a.click('[data-do=pdf]');
  check('opens Report 3 by default', await value(a, '#modelList input:checked') === '3');
  await a.shot('laporan');
  const active = await count(a, '#preview .facilityBlock');
  await a.click('#includeClosed');
  check('option for closed facilities', await count(a, '#preview .facilityBlock') > active);
  await a.click('#includeClosed');
  await a.js("const mate=document.querySelector('#partner'); mate.selectedIndex=1; mate.dispatchEvent(new Event('change'))");
  check('partner report', await count(a, '#preview .reportIdentity') === 2 && (await a.text('#preview')).includes('gabungan'));
  await a.js("mate.selectedIndex=0; mate.dispatchEvent(new Event('change'))");
  for (const n of [1,2,3,4,5,6,7]) {
    await a.click(`#modelList input[value="${n}"]`);
    const titles = ['Riwayat 24 bulan','Rincian kredit','Kredit dan agunan','Rekap per pelapor','Daftar agunan','Rekap kolektibilitas','Ringkasan hasil SLIK'];
    check('preview ' + n, await a.text('#preview h1') === titles[n-1] &&
      await a.js('document.getElementById("preview").scrollWidth <= document.getElementById("preview").clientWidth+2'));
    if (n === 1) check('24 month history', await count(a, '#preview .historyGrid:first-child tr:nth-child(2) td') > 12);
    await pdf(n === 7 ? 'laporan' : 'report-' + n);
  }
  await a.click('#closeReport');
  await a.click('[data-do=print]');
  check('remembers last model', await value(a, '#modelList input:checked') === '7');
  await a.click('#closeReport');
  await a.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 600, deviceScaleFactor: 1, mobile: false });
  await wait(300); await a.shot('kecil');
  check('nothing spills sideways when small', await a.js(`document.querySelector('#main').scrollWidth <= document.querySelector('#main').clientWidth`));
  await a.click('[data-tab=analisis]'); await a.shot('kecil2');
  await a.click('[data-go=atur]');
  await a.js("const theme = document.getElementById('theme'); theme.value='dark'; theme.dispatchEvent(new Event('change',{bubbles:true}))");
  await a.click('[data-id="CONTOH/001/2026"]');
  check('dark theme', await a.js("document.documentElement.classList.contains('dark')"));
  await a.shot('gelap');
  await a.click('[data-do=pdf]');
  await a.click('#modelList input[value="1"]');
  check('white preview in dark mode', await a.js('getComputedStyle(document.querySelector("#preview")).backgroundColor==="rgb(255, 255, 255)"'));
  await a.shot('laporan-kecil');
  await a.click('#closeReport');
  check('no errors in the page', a.errors.length === 0, a.errors);
} catch (e) { check('test exception', false, e.message); } finally { await a?.stop(); }
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
