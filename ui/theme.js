const system = matchMedia('(prefers-color-scheme: dark)');

/* Warna tema kantor. Urutan tiap varian: brand, brand-hover, brand-soft, brand-soft-on, brand-on (kontras WCAG AA).
   Kode warna ditulis tanpa '#' supaya penggantian palet saat ekspor publik tidak mengubah isinya. */
export const DEFAULT_ACCENT = 'biru';
/** Nama produk (judul jendela, layar masuk). Nama kantor hanya dari Pengaturan, tidak pernah ditulis di kode. */
export const APP_NAME = 'Rekap SLIK & Ideb Management';
export const ACCENTS = {
  hijau: { name: 'Hijau', light: ['006853', '005543', 'E3F1EC', '00513F', 'FFFFFF'], dark: ['3FBF9A', '5ED1AE', '0F3A2F', 'A9EBD5', '032B21'] },
  biru: { name: 'Biru', light: ['1D5B9E', '174C84', 'E5EEF8', '16477C', 'FFFFFF'], dark: ['6FA8E8', '93BFF0', '132F4F', 'C4DBF6', '0A2340'] },
  merah: { name: 'Merah', light: ['B42318', '912018', 'FDECEA', '8A1C13', 'FFFFFF'], dark: ['F97066', 'FDA29B', '3D1411', 'FECDCA', '3A0A06'] },
  oranye: { name: 'Oranye', light: ['B54708', '93370D', 'FEF0E6', '8A3A0B', 'FFFFFF'], dark: ['F5A05A', 'F8B57A', '3B2410', 'FED7AA', '3A1A04'] },
  ungu: { name: 'Ungu', light: ['6941C6', '53389E', 'F1ECFB', '4A2F8F', 'FFFFFF'], dark: ['A78BFA', 'C4B5FD', '2A1E4A', 'DDD6FE', '1E1240'] },
  grafit: { name: 'Grafit', light: ['344054', '1D2939', 'EEF1F5', '263042', 'FFFFFF'], dark: ['98A2B3', 'B8C0CC', '222B38', 'D0D5DD', '101828'] },
};
const TOKENS = ['--brand', '--brand-hover', '--brand-soft', '--brand-soft-on', '--brand-on'];
export const accentName = a => (ACCENTS[a] ? a : DEFAULT_ACCENT);
export const accentColors = (a, dark) => ACCENTS[accentName(a)][dark ? 'dark' : 'light'].map(c => '#' + c);
const tokens = (a, dark) => {
  const c = accentColors(a, dark), t = Object.fromEntries(TOKENS.map((k, i) => [k, c[i]]));
  return { ...t, '--info': t['--brand'], '--info-foreground': t['--brand-on'] };
};
const decls = (t, important = '') => Object.entries(t).map(([k, v]) => `${k}:${v}${important}`).join(';');

/* Varian terang untuk pratinjau/cetak laporan (selalu kertas putih) lewat lembar gaya CSSOM, bukan atribut style. */
let paperSheet = null;
function paintPaper(a) {
  if (!('adoptedStyleSheets' in document)) return;
  if (!paperSheet) { paperSheet = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, paperSheet]; }
  const light = tokens(a, false);
  paperSheet.replaceSync(`#preview,#print{${decls(light)}} @media print{:root{${decls(light, ' !important')}}}`);
}

export function preference() {
  const mode = localStorage.getItem('theme');
  return ['dark', 'light'].includes(mode) ? mode : 'system';
}
export const currentAccent = () => accentName(localStorage.getItem('accent'));
export const officeName = () => localStorage.getItem('org') || '';

/** Pasang warna tema; dipanggil setiap ganti terang/gelap juga. */
export function applyAccent(value) {
  if (value !== undefined) localStorage.setItem('accent', accentName(value));
  const a = currentAccent(), dark = document.documentElement.classList.contains('dark'), root = document.documentElement.style;
  for (const [k, v] of Object.entries(tokens(a, dark))) root.setProperty(k, v);
  document.documentElement.dataset.accent = a;
  paintPaper(a);
  for (const b of document.querySelectorAll('[data-accent-pick]')) {
    const on = b.dataset.accentPick === a;
    b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1;
    b.style.setProperty('--chip', accentColors(b.dataset.accentPick, dark)[0]);
  }
}
/** Nama kantor tampil di bawah nama aplikasi; kosong = tidak tampil apa-apa. */
export function applyOffice(org) {
  if (org !== undefined) localStorage.setItem('org', org || '');
  const name = officeName(), el = document.getElementById('office');
  if (el) { el.textContent = name; el.hidden = !name; }
  document.title = name ? `${APP_NAME} · ${name}` : APP_NAME;
}
export function applyTheme(value) {
  if (value) localStorage.setItem('theme', value);
  const mode = preference();
  document.documentElement.classList.toggle('dark', mode === 'dark' || (mode === 'system' && system.matches));
  applyAccent();
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  const select = document.getElementById('theme');
  if (select) select.value = mode;
}
system.addEventListener('change', () => applyTheme());
applyTheme();
applyOffice();
