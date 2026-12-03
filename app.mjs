import { bounds } from './geometry.mjs';
import { calculate, defaultValues } from './templates.mjs';
import { defaultLayers, exportPage, makePdf, makeSvg, number, pathData, productionLayers, roles } from './export.mjs';
import { importSvg } from './supplier-svg.mjs';
import { activeTemplates, catalogItems as items, validPreset } from './catalog-items.mjs';
import { catalogFamilies } from './catalog-families.mjs';
import { corrugatedFamily } from './corrugated.mjs';
import { setupAssembly } from './assembly-view.mjs';
import { withMeasurements } from './export-dimensions.mjs';
import { paintArtwork, setupArtworkEditor } from './artwork-ui.mjs';
import { printColorIssues } from './print-color.mjs';

const $ = id => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';
const defaultTemplate = items[0];
const stateKey = 'razvorot.workspace.v1', presetsKey = 'razvorot.presets.v1';
const annotationsKey = 'razvorot.preview-annotations.v1';
const drawingsKey = 'razvorot.supplier-drawings.v1';
// Project sites on GitHub Pages share storage with other projects of the account.
const useDeviceStorage = !location.hostname.endsWith('.github.io');
const ownFamily = 'Мои чертежи', vendorFilter = 'Ассортимент ABC Pack';
const fmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const normalise = str => str.toLocaleLowerCase('ru').replace(/ё/g, 'е').trim();
const searchCode = str => normalise(str).replace(/[\s.:-]/g, '');

let active = defaultTemplate, values = defaultValues(active), current;
let subject;
let allTypes = false, scale = 1, feedbackTimer, importSession, lastPreview, lastPreviewValues;
let showAnnotations = readStorage(annotationsKey, true) !== false;
let lastCalculated;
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
  const hits = [...items, ...drawings].filter(item => (completeFamily || allTypes || item.make || item.isSupplier)
    && (!subject || subject.ids.includes(item.id)) && drawingMatchesFamily(item, family) &&
    (!query || normalise([item.id, item.name, item.code, item.supplier, item.aliases].filter(Boolean).join(' ')).includes(query) ||
      (searchCode(query) && item.code && searchCode(item.code).includes(searchCode(query)))));
  if (completeFamily) hits.sort((a, b) => (a.order ?? 1) - (b.order ?? 1));
  else if (subject) hits.sort((a,b)=>subject.ids.indexOf(a.id)-subject.ids.indexOf(b.id));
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
  text('catalog-subject-name', subject?.name ?? 'Что оформляем?');
  message('catalog-subject-hint', subject?.hint ?? '');
  for (const choice of $('catalog-subject-buttons').querySelectorAll('button')) {
    choice.setAttribute('aria-pressed',String(choice.dataset.subject===subject?.id));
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
  artworkEditor.chooseItem(item);
  values = item.make ? (state ?? defaultValues(item)) : {};
  lastPreview = lastPreviewValues = undefined;
  scale = 1;
  $('parameter-panel').hidden = !item.make;
  $('vessel-measurement').hidden=!['bottle-wrap','jar-wrap'].includes(item.id);
  if (item.id==='bottle-wrap'||item.id==='jar-wrap') {
    const bottle=item.id==='bottle-wrap';
    $('vessel-outline').setAttribute('d',bottle?'M66 138V53l20-22V16h34v15l20 22v85z':'M66 53h74v85H66z');
    $('vessel-cap').setAttribute('d',bottle?'M83 16V4h40v12z':'M62 36h82v17H62z');
  }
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
  const a = geometry.area, base = Math.max(a.width, a.height), zone = geometry.focusZone;
  const focusW = zone?.w ?? (zone ? Math.abs(Math.cos(zone.angle)) * zone.width + Math.abs(Math.sin(zone.angle)) * zone.height : a.width);
  const focusH = zone?.h ?? (zone ? Math.abs(Math.sin(zone.angle)) * zone.width + Math.abs(Math.cos(zone.angle)) * zone.height : a.height);
  const margin = Math.max(Math.max(focusW, focusH) * .10, 8);
  const width = (focusW + 2 * margin) / scale, height = (focusH + 2 * margin) / scale;
  const cx = zone ? (zone.cx ?? zone.x + zone.w / 2) : (a.left + a.right) / 2;
  const cy = zone ? (zone.cy ?? zone.y + zone.h / 2) : (a.top + a.bottom) / 2;
  const left = cx - width / 2, top = cy - height / 2;
  const root = svg('svg', { viewBox: [left, top, width, height].map(number).join(' '), role: 'img', 'aria-label': 'Векторный вид развёртки' });
  const showTechnical = geometry.showTech !== false;
  const annotationToggle = $('preview-annotations');
  annotationToggle.disabled = !showTechnical && !geometry.warningZones?.length;
  annotationToggle.setAttribute('aria-pressed', String(!annotationToggle.disabled && showAnnotations));
  root.toggleAttribute('data-hide-annotations', !showAnnotations);
  $('drawing-plane').toggleAttribute('data-art-only', !showTechnical);
  $('drawing-plane').toggleAttribute('data-art-focus', !!zone && !showTechnical);
  if (geometry.artwork?.length) {
    if (zone && !showTechnical) {
      const defs=svg('defs'), clip=svg('clipPath',{id:'preview-selected-panel'});
      clip.append(svg('rect',{x:cx-(zone.w??zone.width)/2,y:cy-(zone.h??zone.height)/2,
        width:zone.w??zone.width,height:zone.h??zone.height,
        ...(zone.angle===undefined?{}:{transform:'rotate('+(zone.angle*180/Math.PI)+' '+cx+' '+cy+')'})}));
      defs.append(clip); root.append(defs);
      const artwork=svg('g',{'clip-path':'url(#preview-selected-panel)'});
      paintArtwork(artwork,geometry.artwork);
      root.append(artwork);
    } else paintArtwork(root,geometry.artwork);
  }
  for (const issue of [...(geometry.issueZones??[]),...(geometry.warningZones??[]).map(zone=>({...zone,warning:true}))]) {
    if (!issue.commands.length) continue;
    const mark=svg('path',{d:pathData(issue.commands),class:issue.warning?'preview-warning':'preview-issue','vector-effect':'non-scaling-stroke'});
    if (issue.warning) mark.setAttribute('data-preview-annotation','');
    const title=svg('title');
    title.textContent=issue.warning?'Зона без печати: '+issue.name:'Исправь оформление: '+issue.name;
    mark.append(title); root.append(mark);
  }
  if (!showTechnical) {
    $('drawing-plane').replaceChildren(root);
    $('legend').replaceChildren();
    text('drawing-size', fmt.format(subject.width) + ' × ' + fmt.format(subject.height) + ' мм');
    return;
  }
  const marked = new Set(geometry.paths.map(p => p.role));
  for (const [role, style] of Object.entries(roles)) {
    if (!marked.has(role)) continue;
    const group = svg('g', { fill: 'none', stroke: geometry.printColor?.technical?.[role]?.paint?.hex ?? style.color });
    if (role === 'annotation' || role === 'dimension') group.setAttribute('data-preview-annotation', '');
    for (const item of geometry.paths.filter(p => p.role === role)) {
      const attrib = { d: pathData(item.commands), 'stroke-width': role === 'cut' || role === 'print' ? 1.45 : 1,
        'vector-effect': 'non-scaling-stroke', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
      if (style.dash) attrib['stroke-dasharray'] = '5 3.2';
      group.append(svg('path', attrib));
    }
    root.append(group);
  }
  const font = base * .024 + 1, offset = margin * .44;
  const guides = svg('g', { 'data-preview-annotation': '', fill: '#625e51', stroke: '#625e51', 'font-size': font, 'font-family': 'monospace' });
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
  if (geometry.zones?.length) {
    const labels = svg('g', { 'data-preview-annotation': '', fill: '#3a3a3a', 'font-size': font, 'font-family': 'sans-serif' });
    for (const zone of geometry.zones) {
      if (zone.width <= 0 || zone.height <= 0) continue;
      const x = zone.cx ?? zone.x + zone.w / 2, y = zone.cy ?? zone.y + font * 1.15;
      const label = svg('text', { x,y, 'text-anchor':'middle', 'paint-order':'stroke', stroke:'#ffffff','stroke-width':font * .18 });
      label.textContent = zone.name;
      labels.append(label);
    }
    root.append(labels);
  }
  $('drawing-plane').replaceChildren(root);

  const legend = [...marked].map(role => {
    const item = roles[role], group = create('span');
    const mark = create('i', item.dash ? 'dashed' : '');
    mark.style.setProperty('--role', geometry.printColor?.technical?.[role]?.paint?.hex ?? item.color);
    group.append(mark, document.createTextNode(geometry.printColor?.technical?.[role]?.label||item.title));
    return group;
  });
  $('legend').replaceChildren(...legend);
  text('drawing-size', fmt.format(subject.width) + ' × ' + fmt.format(subject.height) + ' мм');
}

function markEmpty(reason) {
  $('preview-annotations').disabled = true;
  $('preview-annotations').setAttribute('aria-pressed', 'false');
  $('drawing-plane').replaceChildren(create('p', 'empty-drawing', reason));
  $('legend').replaceChildren();
  text('drawing-size', '');
}

function exportParts() {
  const isDesign=$('include-artwork').checked;
  const hasStructure=$('include-structure').checked;
  const chosen=hasStructure ? ($('include-guides').checked?defaultLayers:productionLayers).filter(role=>role!=='dimension') : [];
  if ($('include-dimensions').checked) chosen.push('dimension');
  return {isDesign,hasStructure,chosen};
}

function exportGeometry(plan) {
  const artwork=plan.isDesign ? current.artwork : [];
  const geometry={...current,artwork,designLayer:plan.isDesign};
  return plan.chosen.includes('dimension') ? withMeasurements(geometry) : geometry;
}

function exportPrintIssues(plan) {
  return printColorIssues(current?.printColor,plan.isDesign ? current?.artwork??[] : [],plan.chosen);
}

function renderExportContents() {
  const plan=exportParts(),geometry=exportGeometry(plan),layerIds=new Set(geometry.paths.map(path=>path.role));
  const layers=plan.chosen.filter(role=>layerIds.has(role));
  const labels=layers.map(role=>geometry.printColor?.technical?.[role]?.label||roles[role].title);
  if (geometry.artwork?.length) labels.unshift('Оформление');
  else if (plan.isDesign&&labels.length) labels.unshift('Пустой слой для дизайна');
  $('export-layer-list').replaceChildren(...labels.map(label=>create('li','',label)));
  if (!labels.length) {
    text('export-page-size','Выбери слой для экспорта.');
    text('export-ink-list','');
    return;
  }
  const page=exportPage(geometry,plan.chosen);
  text('export-page-size',fmt.format(page.width)+' × '+fmt.format(page.height)+' мм · 1:1');
  const printColor=geometry.printColor;
  if (!printColor) {
    text('export-ink-list','SVG и PDF используют экранные цвета RGB.');
    return;
  }
  const paints=[...(geometry.artwork??[]).map(item=>item.paint),...layers.map(role=>printColor.technical?.[role]?.paint)];
  const spots=[...new Set(paints.filter(paint=>paint?.kind==='spot'&&paint.name.trim()).map(paint=>paint.name))];
  const profile=printColor.profile?.name;
  const details=['SVG показывает экранные цвета.'];
  if (paints.some(paint=>paint?.kind==='cmyk')) details.push('В PDF есть процессные краски CMYK.');
  if (spots.length) details.push('Плашки в PDF — '+spots.join(', ')+'.');
  if (profile) details.push('Профиль PDF — '+profile+'.');
  details.push(...exportPrintIssues(plan));
  text('export-ink-list',details.join(' '));
}

function enableDownloads() {
  const plan=exportParts();
  const enabled=current && (!plan.isDesign||!current.issues?.length) &&
    ((plan.isDesign && current.artwork?.length)||plan.chosen.includes('dimension')||
      current.paths.some(path=>plan.chosen.includes(path.role)));
  $('include-guides').disabled=!plan.hasStructure;
  for (const id of ['include-guides','include-dimensions']) {
    const control=$('export-'+id);
    control.checked=$(id).checked;
    control.disabled=$(id).disabled;
  }
  $('export-contents').disabled=!current;
  $('download-svg').disabled=!enabled;
  $('download-pdf').disabled=!enabled||!!exportPrintIssues(plan).length;
  if (current&&$('export-dialog').open) renderExportContents();
}

function calculateActive() {
  if (lastCalculated?.item===active && active.params.every(({key})=>lastCalculated.values[key]===values[key])) {
    return lastCalculated.geometry;
  }
  const geometry=calculate(active,values);
  lastCalculated={item:active, values:{...values}, geometry};
  return geometry;
}

function render() {
  current = undefined;
  message('artwork-issues', '');
  $('artwork-zones').replaceChildren();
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
        current = artworkEditor.result(calculateActive(), values);
        message('artwork-issues', [...(current.issues??[]),...(current.printIssues??[]),...(current.warnings??[])].join(' '));
        if (current.zones?.length) $('artwork-zones').replaceChildren(...current.zones.map(zone => create('li','',zone.name)));
      } else {
        current = cachedDrawings.get(drawing) ?? importSvg(drawing.xml, drawing.name, drawing.role);
        cachedDrawings.set(drawing, current);
        if (current.styledExport) text('drawing-note', 'Из SVG открыты технические линии. Для изменения оформления открой файл проекта JSON.');
      }
      if (current) {
        if (!$('drawing-plane').hidden) draw(current);
        lastPreview = current;
        if (active.make) lastPreviewValues={ ...values };
      }
      if (active.make) persist(stateKey, { id: active.id, values });
      if (drawing && drawings.includes(drawing)) persist(stateKey, { id: active.id });
    } catch (error) {
      current = undefined;
      message('error', showError(error) + (lastPreview ? ' Показаны последние допустимые размеры.' : ''));
      if (!lastPreview) markEmpty(active.make ? 'Измени размеры, чтобы построить развёртку.' : 'Загрузи другой SVG.');
    }
  }
  if (current || !lastPreview) foldViewer.update(active, { ...values }, current);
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
  const plan=exportParts();
  if (!current || (plan.isDesign&&current.issues?.length) || (format==='pdf'&&exportPrintIssues(plan).length)) return;
  const {chosen}=plan,geometry=exportGeometry(plan);
  const name = active.isSupplier ? active.name.replace(/[\\/:*?"<>|]/g, '-') : active.id;
  const types = { svg: 'image/svg+xml', pdf: 'application/pdf' };
  try {
    download(format === 'svg' ? makeSvg(geometry, chosen) : makePdf(geometry, chosen), types[format], 'razvorot-' + name + '.' + format);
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
  if ($('catalog-search').value.trim()) {
    allTypes = true;
    subject = undefined;
    $('catalog-subjects').open = false;
  }
  renderCatalog();
});
$('family-filter').addEventListener('change', () => { subject=undefined; renderCatalog(); });
$('catalog-subject-buttons').addEventListener('click', event => {
  const button = event.target.closest('button[data-subject]');
  if (!button) return;
  subject=catalogFamilies.find(item=>item.id===button.dataset.subject);
  $('family-filter').value='';
  $('catalog-search').value='';
  allTypes=false;
  $('catalog-subjects').open=false;
  $('catalog-subject-name').focus({preventScroll:true});
  renderCatalog();
});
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
$('preview-annotations').addEventListener('click', () => {
  if (!lastPreview?.paths.length) return;
  showAnnotations = !showAnnotations;
  persist(annotationsKey, showAnnotations);
  $('preview-annotations').setAttribute('aria-pressed', String(showAnnotations));
  $('drawing-plane').querySelector('svg')?.toggleAttribute('data-hide-annotations', !showAnnotations);
});
for (const id of ['include-guides','include-dimensions','include-artwork','include-structure']) {
  $(id).addEventListener('change',enableDownloads);
}
for (const id of ['include-guides','include-dimensions']) {
  $('export-'+id).addEventListener('change',event=>{
    $(id).checked=event.currentTarget.checked;
    enableDownloads();
  });
}
$('export-contents').addEventListener('click',()=>{
  if (!current) return;
  renderExportContents();
  $('export-dialog').showModal();
});
$('download-svg').addEventListener('click', () => downloadGeometry('svg'));
$('download-pdf').addEventListener('click', () => downloadGeometry('pdf'));
for (const [id, operation] of [['zoom-in', () => Math.min(4, scale * 1.25)], ['zoom-out', () => Math.max(.45, scale / 1.25)], ['zoom-fit', () => 1]]) {
  $(id).addEventListener('click', () => {
    scale = operation();
    if (id === 'zoom-fit' && artworkEditor.resetFocus()) return;
    if (lastPreview) draw(lastPreview);
  });
}

const foldViewer = setupAssembly({onFlat:()=>{ if (lastPreview) draw(lastPreview); }});
function applyDraft(draft) {
  if (typeof draft!=='object' || Array.isArray(draft)) return;
  for (const field of active.params) {
    const value=draft[field.key], input=$('param-'+field.key);
    if (value===null || Number.isFinite(value)) {
      values[field.key]=value;
      input.value=value??'';
    }
  }
  render();
}

const artworkEditor = setupArtworkEditor({ update:render, select, getValues:() => values,
  getValidValues:()=>lastPreviewValues??defaultValues(active), applyDraft, download, notify });
if (!useDeviceStorage) {
  text('privacy-note', 'Размеры и чертежи открыты до обновления или закрытия страницы. Для хранения скачай файлы.');
  text('import-save-label', 'Добавить в мои чертежи на этой странице');
}
const subjectButtons=$('catalog-subject-buttons');
subjectButtons.append(create('button','catalog-subject','Все виды'));
subjectButtons.firstElementChild.type='button';
subjectButtons.firstElementChild.dataset.subject='';
for (const item of catalogFamilies) {
  const button=create('button','catalog-subject',item.name);
  button.type='button';
  button.dataset.subject=item.id;
  const outline=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
  outline.append(svg('path',{d:item.icon}));
  button.prepend(outline);
  subjectButtons.append(button);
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
