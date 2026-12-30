import { content, models, portfolio } from './report-content.js';
import { esc } from './summary.js';

const dialog = document.getElementById('reports');
const preview = document.getElementById('preview');
const output = document.getElementById('print');
const selector = document.getElementById('modelList');
const include = document.getElementById('includeClosed');
const partner = document.getElementById('partner');
const info = document.getElementById('reportState');
const save = document.getElementById('saveReport');
const print = document.getElementById('printReport');
const close = document.getElementById('closeReport');
const zoom = document.getElementById('zoomReport');
let fullSize = false;
const formats = {
  legal: { label: 'Legal · Mendatar', width: 14 * 96 },
  letter: { label: 'Letter · Mendatar', width: 11 * 96 },
  a4: { label: 'A4 · Tegak', width: 210 / 25.4 * 96 },
};

let context, model, running = false;
selector.insertAdjacentHTML('beforeend', models.map(m => `<label class="model">
  <input type="radio" name="model" value="${m.id}">
  <span>${m.id === 7 ? 'A4' : 'Report ' + m.id}</span><b>${m.name}</b></label>`).join(''));

function fitPreview() {
  if (!dialog.open) return;
  const width = formats[model.paper].width;
  preview.style.width = width + 'px';
  const scale = Math.min(1, (preview.parentElement.clientWidth - 36) / width);
  preview.style.zoom = fullSize ? 1 : scale;
  zoom.hidden = scale >= 1;
  zoom.textContent = fullSize ? 'Sesuaikan lebar' : 'Perbesar ke 100%';
}
zoom.addEventListener('click', () => { fullSize = !fullSize; fitPreview(); });
new ResizeObserver(fitPreview).observe(preview.parentElement);

function refresh() {
  const report = context.report;
  const combine = model.id === 3 && !report?.company && partner.options.length > 1;
  document.getElementById('partnerLine').hidden = !combine;
  document.getElementById('includeLine').hidden = !report || model.id === 7;
  const other = combine && partner.value ? context.rows[Number(partner.value)] : null;
  const format = formats[model.paper];
  const count = report ? [report,other].filter(Boolean).reduce((n,r) =>
    n + r.facilities.filter(f => include.checked || model.id === 7 || f.active).length, 0) : context.rows.length;
  document.getElementById('reportMeta').textContent =
    format.label + ' · ' + count + (report ? ' fasilitas' : ' laporan');
  info.textContent = '';
  preview.innerHTML = content(context, model, include.checked, other);
  preview.dataset.paper = model.paper;
  preview.parentElement.scrollTop = 0;
  preview.parentElement.scrollLeft = 0;
  fitPreview();
}

export function openReports(options) {
  if (dialog.open) return;
  context = options;
  const { report, rows } = context;
  selector.hidden = !report;
  model = report ? models.find(m => m.id === Number(localStorage.getItem('reportModel'))) || models[2] : portfolio;
  if (report) selector.querySelector(`[value="${model.id}"]`).checked = true;
  include.checked = false;
  fullSize = false;
  partner.innerHTML = '<option value="">Tanpa pasangan</option>' + rows.map((r,i) => {
    if (!report || r.company || r === report || r.sample !== report.sample || (report.id_no && report.id_no === r.id_no)) return '';
    return `<option value="${i}">${esc(r.name)} · ${esc(r.data_position || r.result_date)}</option>`;
  }).join('');
  document.getElementById('reportTitle').textContent = report ? 'Laporan · ' + report.name : 'Rekap semua debitur';
  dialog.showModal();
  refresh();
}

selector.addEventListener('change', event => {
  model = models.find(m => m.id === Number(event.target.value));
  localStorage.setItem('reportModel', String(model.id));
  refresh();
});
include.addEventListener('change', refresh);
partner.addEventListener('change', refresh);

function prepare() {
  output.innerHTML = preview.innerHTML;
  output.dataset.paper = model.paper;
}

function clearPaper() {
  output.replaceChildren();
  delete output.dataset.paper;
}

function setBusy(value) {
  running = value;
  for (const el of [close, save, print, selector, partner, include]) el.disabled = value;
  dialog.setAttribute('aria-busy', String(value));
}

save.addEventListener('click', async () => {
  if (running) return;
  setBusy(true);
  info.textContent = 'Menyiapkan PDF…';
  try {
    prepare();
    await document.fonts.ready;
    const name = context.report ? context.report.name + ' - ' + model.name : 'Semua debitur';
    const file = await context.call('export_pdf', { name, paper: model.paper });
    if (file) {
      context.toast(`PDF tersimpan · ${esc(file)}`);
      dialog.close();
    } else info.textContent = 'Penyimpanan dibatalkan.';
  } catch (error) {
    info.textContent = typeof error === 'string' ? error : 'Ekspor PDF gagal. Coba lagi.';
  } finally {
    clearPaper();
    setBusy(false);
  }
});

print.addEventListener('click', () => {
  if (running) return;
  prepare();
  window.print();
});
window.addEventListener('afterprint', () => { if (!running) clearPaper(); });
dialog.addEventListener('keydown', event => {
  if (event.ctrlKey && event.key.toLowerCase() === 'p') {
    event.preventDefault();
    print.click();
  }
});
dialog.addEventListener('cancel', event => { if (running) event.preventDefault(); });
close.addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  preview.replaceChildren();
  partner.replaceChildren();
  clearPaper();
  context = null;
});
