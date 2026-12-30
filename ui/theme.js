const system = matchMedia('(prefers-color-scheme: dark)');
export function preference() {
  const mode = localStorage.getItem('theme');
  return ['dark', 'light'].includes(mode) ? mode : 'system';
}
export function applyTheme(value) {
  if (value) localStorage.setItem('theme', value);
  const mode = preference();
  document.documentElement.classList.toggle('dark', mode === 'dark' || (mode === 'system' && system.matches));
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  const select = document.getElementById('theme');
  if (select) select.value = mode;
}
system.addEventListener('change', () => applyTheme());
applyTheme();
