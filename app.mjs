import { bounds } from './geometry.mjs';
import { calculate, defaultValues } from './templates.mjs';
import { defaultLayers, makePdf, makeSvg, number, pathData, productionLayers, roles } from './export.mjs';
import { importSvg } from './supplier-svg.mjs';
import { activeTemplates, catalogItems as items, validPreset } from './catalog-items.mjs';
import { corrugatedFamily } from './corrugated.mjs';

const $ = id => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';
const defaultTemplate = items[0];
const stateKey = 'razvorot.workspace.v1', presetsKey = 'razvorot.presets.v1';
const drawingsKey = 'razvorot.supplier-drawings.v1';
// Project sites on GitHub Pages share storage with other projects of the account.
const useDeviceStorage = !location.hostname.endsWith('.github.io');
const ownFamily = 'Мои чертежи', vendorFilter = 'Ассортимент ABC Pack';
const fmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const normalise = str => str.toLocaleLowerCase('ru').replace(/ё/g, 'е').trim();
const searchCode = str => normalise(str).replace(/[\s.:-]/g, '');

let active = defaultTemplate, values = defaultValues(active), current;
let allTypes = false, scale = 1, feedbackTimer, importSession;
let saved = readStorage(presetsKey, []);
const cachedDrawings = new WeakMap();
const uploadedForCard = new Map();
const storedDrawings = readStorage(drawingsKey, []);
let drawings = Array.isArray(storedDrawings) ? storedDrawings.filter(record =>
  typeof record?.id === 'string' && record.id.startsWith('drawing-') &&
  typeof record.name === 'string' && record.name.length <= 160 &&
  typeof record.xml === 'string' && record.xml.length <= 1000000).slice(0, 20).map(asDrawing) : [];

function readStorage(key, fallback) {
  if (!useDeviceStorage) return fallback;
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

function persist(key, value) {
  if (!useDeviceStorage) return true;
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

function asDrawing({ id, name, xml, role, catalogId }) {
  const validCard = items.find(item => item.id === catalogId && item.mode === 'По чертежу');
  return { id, name, xml, role: role === 'cut' ? 'cut' : 'guide', catalogId: validCard?.id,
    family: ownFamily, isSupplier: true, mode: 'SVG поставщика',
    note: 'Физический размер страницы взят из SVG. Сверь контрольный размер с поставщиком.' };
}

function drawingMatchesFamily(item, family) {
  if (!family) return true;
  return family === vendorFilter ? item.supplier === 'ABC Pack' : family === item.family || item.alsoIn?.includes(family);
}

function text(id, value) { $(id).textContent = value; }

function message(id, value) {
  const box = $(id); box.textContent = value; box.hidden = !value;
}

function notify(value) {
  message('feedback', value);
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => message('feedback', ''), 3300);
}

function showError(error) {
  return typeof error?.message === 'string' ? error.message : 'Не удалось обработать файл.';
}

function create(tag, className = '', value = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (value) el.textContent = value;
  return el;
}

function svg(tag, attributes = {}) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k,v] of Object.entries(attributes)) el.setAttribute(k, String(v));
  return el;
}

function renderCatalog() {
  const family = $('family-filter').value;
  const query = normalise($('catalog-search').value);
  const completeFamily = family === corrugatedFamily;
  $('catalog-modes').hidden = completeFamily;
  const hits = [...items, ...drawings].filter(item => (completeFamily || allTypes || item.make || item.isSupplier) && drawingMatchesFamily(item, family) &&
    (!query || normalise([item.name, item.code, item.supplier, item.aliases].filter(Boolean).join(' ')).includes(query) ||
      (searchCode(query) && item.code && searchCode(item.code).includes(searchCode(query)))));
  if (completeFamily) hits.sort((a, b) => (a.order ?? 1) - (b.order ?? 1));
  const list = $('catalog-list');
  list.replaceChildren();
  text('catalog-count', String(hits.length));
  if (!hits.length) list.append(create('li', 'no-results', 'По этому запросу ничего нет.'));
  for (const entry of hits) {
    const row = create('li');
    const btn = create('button', 'catalog-item');
    btn.type = 'button';
    btn.dataset.template = entry.id;
    btn.setAttribute('aria-current', String(entry.id === active.id));
    btn.append(create('span', '', entry.name), create('span', 'measure',
      (entry.code ? entry.code + ' · ' : '') + (entry.make ? 'Расчёт' : entry.mode)));
    row.append(btn);
    list.append(row);
  }
  $('only-ready').setAttribute('aria-pressed', String(!allTypes));
  $('show-all').setAttribute('aria-pressed', String(allTypes));
}

function templateField(field) {
  const row = create('div', 'field');
  const label = create('label', '', field.label);
  const control = create(field.choices ? 'select' : 'input');
  control.id = 'param-' + field.key;
  control.name = field.key;
  label.htmlFor = control.id;
  if (field.choices) {
    for (const [value, title] of field.choices) {
      const option = create('option', '', title);
      option.value = value;
      control.append(option);
    }
  } else {
    control.type = 'number';
    control.min = field.min;
    control.max = field.max;
    control.step = field.step === 1 ? 1 : 'any';
    control.inputMode = field.step === 1 ? 'numeric' : 'decimal';
    if (field.unit) label.append(document.createTextNode(' ' + field.unit));
  }
  control.value = values[field.key];
  row.append(label, control);
  if (field.hint) {
    const hint = create('small', '', field.hint);
    hint.id = control.id + '-hint';
    control.setAttribute('aria-describedby', hint.id);
    row.append(hint);
  }
  return row;
}

function select(item, state) {
  active = item;
  values = item.make ? (state ?? defaultValues(item)) : {};
  scale = 1;
  $('parameter-panel').hidden = !item.make;
  $('parameters').replaceChildren(...(item.params ?? []).map(templateField));
  for (const el of $('catalog-list').querySelectorAll('button[data-template]')) {
    el.setAttribute('aria-current', String(el.dataset.template === item.id));
  }
  render();
}

function draw(geometry) {
  const outline = geometry.paths.filter(p => p.role === 'cut' || p.role === 'print');
  const b = bounds(outline);
  const subject = Number.isFinite(b.width) ? b : geometry.area;
  const a = geometry.area, base = Math.max(a.width, a.height);
  const margin = Math.max(base * 0.1, 8);
  const width = (a.width + 2 * margin) / scale, height = (a.height + 2 * margin) / scale;
  const left = (a.left + a.right - width) / 2, top = (a.top + a.bottom - height) / 2;
  const root = svg('svg', { viewBox: [left, top, width, height].map(number).join(' '), role: 'img', 'aria-label': 'Векторный вид развёртки' });
  const marked = new Set(geometry.paths.map(p => p.role));
  for (const [role, style] of Object.entries(roles)) {
    if (!marked.has(role)) continue;
    const group = svg('g', { fill: 'none', stroke: style.color });
    for (const item of geometry.paths.filter(p => p.role === role)) {
      const attrib = { d: pathData(item.commands), 'stroke-width': role === 'cut' || role === 'print' ? 1.45 : 1,
        'vector-effect': 'non-scaling-stroke', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
      if (style.dash) attrib['stroke-dasharray'] = '5 3.2';
      group.append(svg('path', attrib));
    }
    root.append(group);
  }
  const font = base * .024 + 1, offset = margin * .44;
  const guides = svg('g', { fill: '#625e51', stroke: '#625e51', 'font-size': font, 'font-family': 'monospace' });
  function addLine(x1, y1, x2, y2) {
    guides.append(svg('line', { x1, y1, x2, y2, 'stroke-width': .65, 'vector-effect': 'non-scaling-stroke' }));
  }
  function mark(x, y, value, transform = '') {
    const el = svg('text', { x, y, 'text-anchor': 'middle', stroke: 'none', ...(transform ? { transform } : {}) });
    el.textContent = fmt.format(value) + ' мм';
    guides.append(el);
  }
  const y = a.top - offset, x = a.right + offset;
  addLine(subject.left, y, subject.right, y);
  addLine(subject.left, y - font / 4, subject.left, y + font / 4);
  addLine(subject.right, y - font / 4, subject.right, y + font / 4);
  mark((subject.left + subject.right) / 2, y - font / 2, subject.width);
  addLine(x, subject.top, x, subject.bottom);
  addLine(x - font / 4, subject.top, x + font / 4, subject.top);
  addLine(x - font / 4, subject.bottom, x + font / 4, subject.bottom);
  const verticalY = (subject.top + subject.bottom) / 2, verticalX = x + font;
  mark(verticalX, verticalY, subject.height, 'rotate(-90 ' + verticalX + ' ' + verticalY + ')');
  root.append(guides);
  $('drawing-plane').replaceChildren(root);

  const legend = [...marked].map(role => {
    const item = roles[role], group = create('span');
    const mark = create('i', item.dash ? 'dashed' : '');
    mark.style.setProperty('--role', item.color);
    group.append(mark, document.createTextNode(item.title));
    return group;
  });
  $('legend').replaceChildren(...legend);
  text('drawing-size', fmt.format(subject.width) + ' × ' + fmt.format(subject.height) + ' мм');
}

function markEmpty(reason) {
  $('drawing-plane').replaceChildren(create('p', 'empty-drawing', reason));
  $('legend').replaceChildren();
  text('drawing-size', '');
}

function enableDownloads() {
  const include = $('include-guides').checked;
  const enabled = current && (include || current.paths.some(p => productionLayers.includes(p.role)));
  $('download-svg').disabled = $('download-pdf').disabled = !enabled;
}

function render() {
  current = undefined;
  const drawing = active.isSupplier ? active : uploadedForCard.get(active.id) ?? drawings.find(item => item.catalogId === active.id);
  const canAttach = active.mode === 'По чертежу';
  $('card-import').hidden = !canAttach;
  text('card-import', drawing ? 'Заменить SVG поставщика' : 'Загрузить SVG поставщика');
  text('drawing-code', active.code ?? active.family);
  text('drawing-heading', active.name);
  text('drawing-note', canAttach && drawing ? 'Открыт файл «' + drawing.name + '». Сверь контрольный размер с поставщиком.' : active.note ?? '');
  $('drawing-source').hidden = !active.source;
  if (active.source) $('drawing-source').href = active.source;
  message('error', '');
  if (!active.make && !drawing) {
    markEmpty(canAttach ? 'Для этого исполнения нужен чертёж поставщика.' : 'Расчёт для этой позиции ещё не добавлен.');
  } else {
    try {
      if (active.make) {
        current = calculate(active, values);
      } else {
        current = cachedDrawings.get(drawing) ?? importSvg(drawing.xml, drawing.name, drawing.role);
        cachedDrawings.set(drawing, current);
      }
      if (current) draw(current);
      if (active.make) persist(stateKey, { id: active.id, values });
      if (drawing && drawings.includes(drawing)) persist(stateKey, { id: active.id });
    } catch (error) {
      current = undefined;
      message('error', showError(error));
      markEmpty(active.make ? 'Измени размеры, чтобы построить развёртку.' : 'Загрузи другой SVG.');
    }
  }
  enableDownloads();
}

function download(data, type, filename) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = create('a');
  link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function downloadGeometry(format) {
  if (!current) return;
  const chosen = $('include-guides').checked ? defaultLayers : productionLayers;
  const name = active.isSupplier ? active.name.replace(/[\\/:*?"<>|]/g, '-') : active.id;
  const types = { svg: 'image/svg+xml', pdf: 'application/pdf' };
  try {
    download(format === 'svg' ? makeSvg(current, chosen) : makePdf(current, chosen), types[format], 'razvorot-' + name + '.' + format);
    notify(format.toUpperCase() + ' скачан в масштабе 1:1.');
  } catch (error) { notify(showError(error)); }
}

function renderPresets() {
  const list = $('presets-list');
  list.replaceChildren();
  $('presets-empty').hidden = !!saved.length;
  $('export-presets').disabled = !saved.length;
  for (const [i, entry] of saved.entries()) {
    const model = activeTemplates.get(entry.id);
    const li = create('li');
    const btn = create('button', 'text-button', model.name);
    btn.type = 'button'; btn.dataset.saved = i;
    const dims = model.params.filter(field => field.key !== 'gridRows' && field.key !== 'gridColumns')
      .slice(0, 3).map(p => fmt.format(entry.values[p.key])).join(' × ');
    li.append(btn, create('span', 'measure', dims + ' мм'));
    list.append(li);
  }
}

$('catalog-list').addEventListener('click', event => {
  const isItem = event.target.closest('button[data-template]');
  if (!isItem) return;
  const picked = [...items, ...drawings].find(item => item.id === isItem.dataset.template);
  if (picked) select(picked);
});
$('catalog-search').addEventListener('input', () => {
  if ($('catalog-search').value.trim()) allTypes = true;
  renderCatalog();
});
$('family-filter').addEventListener('change', renderCatalog);
$('only-ready').addEventListener('click', () => { allTypes = false; renderCatalog(); });
$('show-all').addEventListener('click', () => { allTypes = true; renderCatalog(); });
$('parameters').addEventListener('submit', event => event.preventDefault());
$('parameters').addEventListener('input', event => {
  if (!event.target.name) return;
  values[event.target.name] = event.target.matches('select') ? Number(event.target.value) : event.target.valueAsNumber;
  render();
});
$('reset').addEventListener('click', () => { if (active.make) select(active); });
$('save-preset').addEventListener('click', () => {
  const entry = validPreset({ id: active.id, values });
  if (!entry) { notify('Сначала введи допустимые размеры.'); return; }
  const same = saved.some(preset => JSON.stringify(preset) === JSON.stringify(entry));
  if (same) { notify('Этот набор размеров уже сохранён.'); return; }
  if (saved.length >= 100) { notify('В браузере уже сохранено 100 наборов.'); return; }
  const entries = [entry, ...saved];
  if (!persist(presetsKey, entries)) { notify('Браузер не разрешил сохранить настройки.'); return; }
  saved = entries;
  notify(useDeviceStorage ? 'Размеры сохранены.' : 'Размеры добавлены для этой страницы.');
});
$('show-presets').addEventListener('click', () => {
  renderPresets(); message('presets-message', ''); $('presets-dialog').showModal();
});
$('presets-list').addEventListener('click', event => {
  const btn = event.target.closest('button[data-saved]');
  if (!btn) return;
  const preset = saved[+btn.dataset.saved];
  select(activeTemplates.get(preset.id), { ...preset.values });
  $('presets-dialog').close();
});
$('export-presets').addEventListener('click', () => download(JSON.stringify({ version: 1, presets: saved }, null, 2), 'application/json', 'razvorot-razmery.json'));
$('import-presets').addEventListener('click', () => $('presets-file').click());
$('presets-file').addEventListener('change', async event => {
  const file = event.target.files[0]; event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 200000) throw new RangeError('Файл настроек слишком большой.');
    const raw = await file.text();
    let data;
    try { data = JSON.parse(raw); } catch { throw new TypeError('Нужен файл настроек «Разворота».'); }
    if (data?.version !== 1 || !Array.isArray(data.presets) || data.presets.length > 100) throw new TypeError('Нужен файл настроек «Разворота».');
    const valid = data.presets.map(validPreset);
    if (valid.some(preset => !preset)) throw new TypeError('В файле есть неизвестная конструкция или недопустимые размеры.');
    const updated = [...new Map([...saved, ...valid].map(preset => [JSON.stringify(preset), preset])).values()];
    if (updated.length > 100) throw new RangeError('После загрузки в браузере будет больше 100 наборов.');
    if (!persist(presetsKey, updated)) throw new Error('Браузер не разрешил сохранить настройки.');
    saved = updated; renderPresets(); message('presets-message', 'Наборы размеров загружены.');
  } catch (error) { message('presets-message', showError(error)); }
});
function openImport(card) {
  importSession = { card };
  $('import-name').value = '';
  message('import-context', card ? (card.code ? card.code + ' · ' : '') + card.name : '');
  message('import-message', '');
  $('import-dialog').showModal();
}

$('show-import').addEventListener('click', () => openImport());
$('card-import').addEventListener('click', () => openImport(active));
$('supplier-file').addEventListener('change', async event => {
  const file = event.target.files[0]; event.target.value = '';
  if (!file || !importSession) return;
  const role = $('import-role').value;
  const save = $('import-save').checked;
  const session = importSession;
  const card = session.card;
  session.file = file;
  try {
    if (file.size > 1000000) throw new RangeError('Подойдёт SVG размером до 1 МБ.');
    const name = ($('import-name').value.trim() || file.name.replace(/\.svg$/i, '') || 'Чертёж поставщика').slice(0, 160);
    const xml = await file.text();
    if (session !== importSession || session.file !== file || !$('import-dialog').open) return;
    const geometry = importSvg(xml, name, role), catalogId = card?.id;
    const duplicate = drawings.find(item => item.name === name && item.xml === xml && item.role === role && item.catalogId === catalogId);
    const entry = save && duplicate ? duplicate : asDrawing({ id: 'drawing-' + crypto.randomUUID(), name, xml, role, catalogId });
    if (save && (!duplicate || (card && drawings.find(item => item.catalogId === catalogId) !== duplicate))) {
      if (!duplicate && drawings.length >= 20) throw new RangeError('Можно сохранить до 20 чертежей в этом браузере.');
      const next = [entry, ...drawings.filter(item => item !== duplicate)];
      const data = next.map(({ id, name, xml, role, catalogId }) => ({ id, name, xml, role, catalogId }));
      if (!persist(drawingsKey, data)) throw new Error('В браузере нет места для сохранения. Сними отметку «Добавить в мои чертежи», чтобы открыть файл.');
      drawings = next;
    }
    if (card) uploadedForCard.set(catalogId, entry);
    else if (save) {
      $('catalog-search').value = '';
      $('family-filter').value = ownFamily;
    }
    cachedDrawings.set(entry, geometry);
    select(card ?? entry);
    renderCatalog();
    $('import-dialog').close();
  } catch (error) {
    if (session === importSession && session.file === file && $('import-dialog').open) {
      message('import-message', showError(error));
    }
  }
});
$('include-guides').addEventListener('change', enableDownloads);
$('download-svg').addEventListener('click', () => downloadGeometry('svg'));
$('download-pdf').addEventListener('click', () => downloadGeometry('pdf'));
for (const [id, operation] of [['zoom-in', () => Math.min(4, scale * 1.25)], ['zoom-out', () => Math.max(.45, scale / 1.25)], ['zoom-fit', () => 1]]) {
  $(id).addEventListener('click', () => { scale = operation(); if (current) draw(current); });
}

if (!useDeviceStorage) {
  text('privacy-note', 'Размеры и чертежи открыты до обновления или закрытия страницы. Для хранения скачай файлы.');
  text('import-save-label', 'Добавить в мои чертежи на этой странице');
}
const families = new Set(items.flatMap(item => [item.family, ...(item.alsoIn ?? [])]));
for (const family of [vendorFilter, ownFamily, ...[...families].sort((a,b) => a.localeCompare(b, 'ru'))]) {
  const opt = create('option', '', family); opt.value = family; $('family-filter').append(opt);
}
saved = Array.isArray(saved) ? saved.map(validPreset).filter(Boolean).slice(0, 100) : [];
const workspace = readStorage(stateKey, null), restored = validPreset(workspace);
const restoredDrawing = drawings.find(item => item.id === workspace?.id);
const restoredCard = items.find(item => item.id === workspace?.id && item.mode === 'По чертежу');
if (restoredDrawing) $('family-filter').value = ownFamily;
if (restoredCard) {
  $('family-filter').value = restoredCard.family;
  allTypes = true;
}
select(restoredDrawing ?? restoredCard ?? (restored ? activeTemplates.get(restored.id) : defaultTemplate), restored?.values);
renderCatalog();
