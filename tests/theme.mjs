// Nama kantor dan warna tema. Jalankan setelah build: node tests/theme.mjs
import { app, start, wait, failed, check } from './desktop.mjs';
import fs from 'node:fs';
import path from 'node:path';

// [brand terang, brand gelap] per warna, sama dengan ui/theme.js.
const BRAND = { hijau: ['#006853', '#3FBF9A'], biru: ['#1D5B9E', '#6FA8E8'], merah: ['#B42318', '#F97066'], oranye: ['#B54708', '#F5A05A'], ungu: ['#6941C6', '#A78BFA'], grafit: ['#344054', '#98A2B3'] };
const DEFAULT = fs.readFileSync(path.join(app, 'ui/theme.js'), 'utf8').match(/DEFAULT_ACCENT = '(\w+)'/)[1];
const ORG = 'Kantor Uji Tema & Co <b>';
const prop = (a, sel, p) => a.js(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).getPropertyValue('${p}').trim().toUpperCase()`);
const brand = a => prop(a, 'html', '--brand');
const count = (a, q) => a.js(`document.querySelectorAll(${JSON.stringify(q)}).length`);
const key = async (a, k, code) => { for (const type of ['keyDown', 'keyUp']) await a.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code }); await wait(250); };

let a;
try {
  a = await start();
  const darkNow = await a.js("document.documentElement.classList.contains('dark')");
  check('default accent is ' + DEFAULT, await brand(a) === BRAND[DEFAULT][darkNow ? 1 : 0], await brand(a));
  check('no office name yet', await a.js("document.getElementById('office').hidden && document.title === 'Rekap SLIK & Ideb Management'"));
  await a.click('[data-go=atur]');
  await a.click('[data-do=sample]');
  await a.click('[data-go=atur]');
  check('six swatches in a radiogroup', await count(a, '[role=radiogroup] [role=radio][data-accent-pick]') === 6);
  check('each swatch has a visible label', await a.js("[...document.querySelectorAll('.swatch span')].every(s => s.offsetHeight > 0 && s.textContent.trim())"));
  check('one swatch checked and tabbable', await a.js(`document.querySelectorAll('.swatch[aria-checked=true]').length===1 && document.querySelectorAll('.swatch[tabindex="0"]').length===1 && document.querySelector('.swatch[aria-checked=true]').dataset.accentPick===${JSON.stringify(DEFAULT)}`));

  for (const [name, [light, dark]] of Object.entries(BRAND)) {
    await a.click(`[data-accent-pick=${name}]`);
    await a.click('[data-mode=light]');
    const l = await brand(a);
    await a.click('[data-mode=dark]');
    const d = await brand(a), paper = await prop(a, '#preview', '--brand');
    check(`${name}: light ${light}, dark ${dark}, report paper light`, l === light && d === dark && paper === light, [l, d, paper]);
    check(`${name}: radio state`, await a.js(`document.querySelector('[data-accent-pick=${name}]').getAttribute('aria-checked')==='true' && document.querySelectorAll('.swatch[aria-checked=true]').length===1`));
  }
  check('logo follows accent', await a.js("getComputedStyle(document.querySelector('#rail .logo .logoBg')).fill") === 'rgb(34, 43, 56)', await a.js("getComputedStyle(document.querySelector('#rail .logo .logoBg')).fill"));
  await a.click('[data-mode=light]');
  check('logo light uses brand', await a.js("getComputedStyle(document.querySelector('#rail .logo .logoBg')).fill") === 'rgb(52, 64, 84)');

  // Keyboard: panah kanan pindah ke warna berikutnya (grafit -> hijau berputar).
  await a.js("document.querySelector('[data-accent-pick=grafit]').focus()");
  await key(a, 'ArrowRight', 39);
  check('arrow key selects next accent', await a.js("document.activeElement.dataset.accentPick === 'hijau'") && await brand(a) === BRAND.hijau[0]);
  await key(a, 'ArrowLeft', 37);
  check('arrow left goes back', await brand(a) === BRAND.grafit[0]);
  await a.js("document.querySelector('[data-accent-pick=biru]').focus()");
  await key(a, ' ', 32);
  check('space selects focused accent', await brand(a) === BRAND.biru[0]);

  await a.type('[data-set=org]', ORG);
  check('office name previews while typing', await a.text('#office') === ORG);
  await a.js('document.activeElement.blur()'); await wait(400);
  check('office name in sidebar and title', await a.text('#office') === ORG && await a.js(`document.title === ${JSON.stringify('Rekap SLIK & Ideb Management · ' + ORG)}`));
  await a.shot('tema-atur-biru-terang');
  await a.click('[data-mode=dark]'); await a.shot('tema-atur-biru-gelap');
  await a.click('[data-mode=light]');

  for (const name of ['biru', 'merah', 'ungu']) {
    await a.click('[data-go=atur]'); await a.click(`[data-accent-pick=${name}]`);
    await a.click('[data-id="CONTOH/001/2026"]');
    await a.click('[data-mode=light]'); await a.shot(`tema-${name}-terang`);
    await a.click('[data-mode=dark]'); await a.shot(`tema-${name}-gelap`);
  }
  await a.click('[data-do=pdf]'); await wait(500);
  check('report header shows office name', (await a.text('#preview .reportHead b')) === ORG, await a.text('#preview .reportHead b'));
  check('report preview brand stays light in dark mode', await prop(a, '#preview', '--brand') === BRAND.ungu[0]);
  await a.shot('tema-laporan-ungu');
  await a.click('#closeReport');
  await a.click('[data-mode=light]');
  check('no page errors before restart', a.errors.length === 0, a.errors);

  await a.stop(); a = await start();
  await wait(500);
  check('accent persists after restart', await brand(a) === BRAND.ungu[0], await brand(a));
  check('office name persists after restart', await a.text('#office') === ORG && await a.js(`document.title === ${JSON.stringify('Rekap SLIK & Ideb Management · ' + ORG)}`));
  await a.click('[data-go=atur]');
  check('settings page shows saved values', await a.js(`document.querySelector('[data-set=org]').value === ${JSON.stringify(ORG)} && document.querySelector('[data-accent-pick=ungu]').getAttribute('aria-checked') === 'true'`));
  // Mengosongkan nama kantor: tidak ada nama pengganti.
  await a.js("(()=>{const e=document.querySelector('[data-set=org]'); e.value=''; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}))})()"); await wait(500);
  check('empty office name shows nothing', await a.js("document.getElementById('office').hidden && document.title === 'Rekap SLIK & Ideb Management'"));
  await a.stop(); a = await start(); await wait(500);
  check('empty office name persists', await a.js("document.getElementById('office').hidden"));
  check('no page errors', a.errors.length === 0, a.errors);
} catch (e) { check('test exception', false, e.message); } finally { await a?.stop(); }
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
