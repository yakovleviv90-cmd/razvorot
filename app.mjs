import { bounds } from './geometry.mjs';
import { calculate, defaultValues } from './templates.mjs';
import { defaultLayers, exportPage, makePdf, makeSvg, number, pathData, productionLayers, roles } from './export.mjs';
import { importSvg } from './supplier-svg.mjs';
import { activeTemplates, catalogItems as items, validPreset } from './catalog-items.mjs';
import { catalogFamilies } from './catalog-families.mjs';
import { setupAssembly } from './assembly-view.mjs';
import { withMeasurements } from './export-dimensions.mjs';
import { paintArtwork, setupArtworkEditor } from './artwork-ui.mjs';
import { printColorIssues } from './print-color.mjs';
import { setupLocalProjectUi } from './local-project-ui.mjs';
import { setupPreviewLayers } from './workspace-layers.mjs';
import { catalogThumbnail } from './catalog-preview.mjs';
import { setupProductWorkflow } from './product-workflow-ui.mjs';

const $ = id => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';
const defaultTemplate = items[0];
const stateKey = 'razvorot.workspace.v1', presetsKey = 'razvorot.presets.v1';
const annotationsKey = 'razvorot.preview-annotations.v1';
const drawingsKey = 'razvorot.supplier-drawings.v1';
// Project sites on GitHub Pages share storage with other projects of the account.
const useDeviceStorage = !location.hostname.endsWith('.github.io');
const useLocalProjects = ['127.0.0.1','localhost','[::1]'].includes(location.hostname) && window.top===window && !window.opener;
const ownFamily = 'Мои чертежи';
const catalogCategories = [
  ['Картон и гофрокартон',['corrugated','rigid-box','folding-carton','cardboard-sleeve','tray','partition']],
  ['Пакеты и плёнка',['standing-pouch','quad-pouch','center-seam-pouch','stabilo-pouch','paper-bag','sachet','film','flowpack']],
  ['Бутылки, банки и стаканы',['cup','tube-lid','bottle','jar','tube']],
  ['Этикетки, бирки и конверты',['label','tag','envelope']],
];
const fmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const normalise = str => str.toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/[–—‑]/g, '-').trim();
const searchCode = str => normalise(str).replace(/[\s.:-]/g, '');

let active = defaultTemplate, values = defaultValues(active), current;
let subject, ownDrawingsOnly = false, pendingDeletion;
let feedbackTimer, importSession, lastPreview, lastPreviewValues;
let switchingProduct = false;
let showAnnotations = readStorage(annotationsKey, null);
let lastCalculated, localProjects, productWorkflow;
let saved = readStorage(presetsKey, []);
const cachedDrawings = new WeakMap();
const workingSizes = new Map();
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

function text(id, value) { $(id).textContent = value; }

function message(id, value) {
  const box = $(id); box.textContent = value; box.hidden = !value;
}

function notify(value) {
  const exportOpen=$('export-dialog').open;
  const target=exportOpen ? 'export-feedback' : 'feedback';
  message(exportOpen ? 'feedback' : 'export-feedback','');
  message(target,value);
  clearTimeout(feedbackTimer);
  feedbackTimer=setTimeout(()=>message(target,''),3300);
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
  const query = normalise($('catalog-search').value);
  const searching = Boolean(query) || ownDrawingsOnly;
  const category=catalogCategories[Number($('catalog-family-filter').value)];
  const families=$('catalog-family-filter').value==='' ? undefined : category?.[1];
  $('catalog-subject-buttons').hidden = searching;
  $('my-drawings').hidden = !drawings.length;
  $('my-drawings').setAttribute('aria-pressed', String(ownDrawingsOnly));
  for (const choice of $('catalog-subject-buttons').querySelectorAll('button')) {
    choice.setAttribute('aria-pressed', String(choice.dataset.subject === subject?.id));
    choice.hidden=Boolean(families&&!families.includes(choice.dataset.subject));
  }
  const list = $('catalog-list');
  list.hidden = !searching;
  list.replaceChildren();
  if (!searching) return;
  const compact = searchCode(query);
  const hits = [...(ownDrawingsOnly ? [] : items), ...drawings].filter(item=>{
    const groups=catalogFamilies.filter(group=>group.ids.includes(item.id));
    if (families&&!ownDrawingsOnly&&!groups.some(group=>families.includes(group.id))) return false;
    const names=[item.id,item.name,item.code,item.supplier,item.aliases,...groups.map(group=>group.name)].filter(Boolean);
    return !query||normalise(names.join(' ')).includes(query)||
      Boolean(compact&&item.code&&searchCode(item.code).includes(compact));
  });
  if (!hits.length) list.append(create('li', 'no-results', 'По этому запросу ничего нет.'));
  for (const entry of hits) {
    const row = create('li');
    const btn = create('button', 'catalog-item');
    btn.type = 'button';
    btn.dataset.template = entry.id;
    btn.setAttribute('aria-current', String(entry.id === active.id));
    const thumbnail=catalogThumbnail(entry);
    if(thumbnail) btn.append(thumbnail);
    const label=create('span','catalog-card-copy');
    label.append(create('strong','',entry.name));
    if (entry.code||!entry.make) label.append(create('small','',entry.code??entry.mode));
    btn.append(label);
    row.append(btn);
    list.append(row);
  }
}

function renderVariants() {
  const picker = $('product-variant');
  message('catalog-subject-hint', subject?.hint ?? '');
  message('variant-note', '');
  text('variant-label', subject?.variantLabel ?? 'Способ оформления');
  const labels = subject?.variants?.flatMap(([, names]) => names) ?? [];
  const itemIndex = new Map(items.map(item => [item.id, item]));
  const variants = (subject?.ids ?? []).flatMap((id, index) => {
    const entry = itemIndex.get(id);
    if (!(entry?.make || entry?.mode === 'По чертежу')) return [];
    const option = create('option', '', labels[index] ?? entry.name);
    option.value = id;
    return [option];
  });
  const groups = subject?.variants ?? [];
  if (groups.length > 1) {
    let offset = 0;
    picker.replaceChildren(...groups.map(([name, choices]) => {
      const group = create('optgroup');
      group.label = name;
      group.append(...variants.slice(offset, offset + choices.length));
      offset += choices.length;
      return group;
    }));
  } else picker.replaceChildren(...variants);
  picker.value = active.id;
  $('variant-field').hidden = variants.length < 2;
}

const mainDimensionKeys = new Set(['l','b','w','h','d','depth','top','bottom','diameter','bodyHeight','labelBottom','board','lid','repeat','count','rows','columns']);
const countDimensionKeys = new Set(['count','rows','columns','gridRows','gridColumns']);

function dimensionsForVariant(next) {
  const former = new Map(active.params.map(field => [field.key,field]));
  const suggested = defaultValues(next);
  const similar = next.params.filter(field => mainDimensionKeys.has(field.key) &&
    former.get(field.key)?.label === field.label && former.get(field.key)?.unit === field.unit);
  if (!similar.length) return undefined;
  for (const field of similar) suggested[field.key] = values[field.key];
  return validPreset({id:next.id, values:suggested})?.values;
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
    const unit=field.unit??(countDimensionKeys.has(field.key)?'шт.':'мм');
    label.append(document.createTextNode(' '),create('small','dimension-unit',unit));
  }
  control.value = values[field.key];
  row.append(label, control);
  if (field.hint) control.setAttribute('aria-describedby',control.id+'-hint');
  return row;
}

function select(item, state) {
  active = item;
  if (!subject?.ids.includes(item.id)) subject = catalogFamilies.find(group => group.ids.includes(item.id));
  artworkEditor.chooseItem(item);
  values = item.make ? (state ?? defaultValues(item)) : {};
  if (item.make) workingSizes.set(item.id, values);
  lastPreview = lastPreviewValues = undefined;
  $('drawing-plane').dataset.template=item.id;
  $('workflow-professional-fields').hidden=!item.make||item.id==='partition-grid';
  $('parameter-panel').hidden = !item.make;
  $('vessel-measurement').hidden=!['bottle-wrap','jar-wrap'].includes(item.id);
  if (item.id==='bottle-wrap'||item.id==='jar-wrap') {
    const bottle=item.id==='bottle-wrap';
    $('vessel-outline').setAttribute('d',bottle?'M66 138V53l20-22V16h34v15l20 22v85z':'M66 53h74v85H66z');
    $('vessel-cap').setAttribute('d',bottle?'M83 16V4h40v12z':'M62 36h82v17H62z');
  }
  const parameters = item.params ?? [];
  const basics = parameters.filter(field => mainDimensionKeys.has(field.key));
  const advanced = parameters.filter(field => !mainDimensionKeys.has(field.key));
  $('basic-parameters').replaceChildren(...basics.map(templateField));
  $('expert-parameters').replaceChildren(...advanced.map(templateField));
  $('advanced-parameters').hidden = !advanced.length;
  const hints=$('dimension-hints');
  hints.replaceChildren(...parameters.filter(field=>field.hint).map(field=>{
    const row=create('li','',field.hint);
    row.id='param-'+field.key+'-hint';
    return row;
  }));
  hints.closest('details').hidden=!hints.children.length;
  renderVariants();
  renderCatalog();
  render();
  productWorkflow?.onSelected();
}

function draw(geometry) {
  const outline = geometry.paths.filter(p => p.role === 'cut' || p.role === 'print');
  const b = bounds(outline);
  const subject = Number.isFinite(b.width) ? b : geometry.area;
  const a = geometry.area, base = Math.max(a.width, a.height), zone = geometry.focusZone;
  const focusW = zone?.w ?? (zone ? Math.abs(Math.cos(zone.angle)) * zone.width + Math.abs(Math.sin(zone.angle)) * zone.height : a.width);
  const focusH = zone?.h ?? (zone ? Math.abs(Math.sin(zone.angle)) * zone.width + Math.abs(Math.cos(zone.angle)) * zone.height : a.height);
  const margin = Math.max(Math.max(focusW, focusH) * .06, 8);
  const width = focusW + 2 * margin, height = focusH + 2 * margin;
  const cx = zone ? (zone.cx ?? zone.x + zone.w / 2) : (a.left + a.right) / 2;
  const cy = zone ? (zone.cy ?? zone.y + zone.h / 2) : (a.top + a.bottom) / 2;
  const left = cx - width / 2, top = cy - height / 2;
  const root = svg('svg', { viewBox: [left, top, width, height].map(number).join(' '), role: 'img', 'aria-label': 'Векторный вид развёртки' });
  const showTechnical = geometry.showTech !== false;
  $('drawing-plane').toggleAttribute('data-art-only', !showTechnical);
  $('drawing-plane').toggleAttribute('data-art-focus',Boolean(zone));
  if (geometry.artwork?.length) {
    const artwork=svg('g',{'data-preview-layer':'artwork'});
    if (zone) {
      const defs=svg('defs'), clip=svg('clipPath',{id:'preview-selected-panel'});
      clip.append(svg('rect',{x:cx-(zone.w??zone.width)/2,y:cy-(zone.h??zone.height)/2,
        width:zone.w??zone.width,height:zone.h??zone.height,
        ...(zone.angle===undefined?{}:{transform:'rotate('+(zone.angle*180/Math.PI)+' '+cx+' '+cy+')'})}));
      defs.append(clip); root.append(defs);
      artwork.setAttribute('clip-path','url(#preview-selected-panel)');
    }
    paintArtwork(artwork,geometry.artwork);
    root.append(artwork);
  }
  for (const issue of [...(geometry.issueZones??[]),...(geometry.warningZones??[]).map(zone=>({...zone,warning:true}))]) {
    if (!issue.commands.length) continue;
    const mark=svg('path',{d:pathData(issue.commands),class:issue.warning?'preview-warning':'preview-issue','vector-effect':'non-scaling-stroke'});
    if (issue.warning) mark.setAttribute('data-preview-layer','noPrint');
    const title=svg('title');
    title.textContent=issue.warning?'Зона без печати: '+issue.name:'Исправь оформление: '+issue.name;
    mark.append(title); root.append(mark);
  }
  const marked = new Set(geometry.paths.map(p => p.role));
  for (const [role, style] of Object.entries(roles)) {
    if (!marked.has(role)) continue;
    const group = svg('g', { fill:'none', stroke:geometry.printColor?.technical?.[role]?.paint?.hex??style.color, 'data-preview-layer':role });
    for (const item of geometry.paths.filter(p => p.role === role)) {
      const attrib = { d: pathData(item.commands), 'stroke-width': role === 'cut' || role === 'print' ? 1.45 : 1,
        'vector-effect': 'non-scaling-stroke', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
      if (style.dash) attrib['stroke-dasharray'] = '5 3.2';
      group.append(svg('path', attrib));
    }
    root.append(group);
  }
  const font = base * .024 + 1, offset = margin * .44;
  const guides = svg('g', { 'data-preview-layer':'dimension', fill:'#625e51', stroke:'#625e51', 'font-size':font, 'font-family':'monospace' });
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
    const labels = svg('g', { 'data-preview-layer':'annotation', fill:'#3a3a3a', 'font-size':font, 'font-family':'sans-serif' });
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
  previewLayers.render(geometry);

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
  $('drawing-plane').replaceChildren(create('p', 'empty-drawing', reason));
  previewLayers.render();
  $('legend').replaceChildren();
  text('drawing-size', '');
}

function exportParts() {
  const isDesign=$('include-artwork').checked;
  const hasStructure=$('include-structure').checked;
  const chosen=hasStructure ? ($('export-include-guides').checked?defaultLayers:productionLayers).filter(role=>role!=='dimension') : [];
  if ($('export-include-dimensions').checked) chosen.push('dimension');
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

function exportDemoIssues(plan) {
  return plan.isDesign && current ? current.demoIssues??artworkEditor.demoIssues?.()??[] : [];
}

function exportReview(plan,format) {
  if (!current) return {geometry:null,layers:[],message:'Исправь размеры перед экспортом.'};
  const geometry=exportGeometry(plan), actual=new Set(geometry.paths.map(path=>path.role));
  const layers=plan.chosen.filter(role=>actual.has(role));
  const demoIssues=exportDemoIssues(plan);
  let message='';
  if (!layers.length&&!geometry.artwork?.length) message='Выбери хотя бы один слой для экспорта.';
  else if (demoIssues.length) message='Замени или отключи учебные данные. Для чистого чертежа сними «Оформление».';
  else if (plan.isDesign&&current.issues?.length) message=current.issues.join(' ');
  else if (format==='pdf') message=exportPrintIssues(plan).join(' ');
  return {geometry,layers,demoIssues,message};
}

function renderExportContents(review,format) {
  const {geometry,layers,demoIssues}=review;
  const demoNotice=$('export-demo-notice');
  if (demoNotice) setDemoNotice(demoNotice.id,demoIssues?.join(' ')||'');
  const labels=layers.map(role=>geometry.printColor?.technical?.[role]?.label||roles[role].title);
  if (geometry?.artwork?.length) labels.unshift('Оформление');
  else if (geometry?.designLayer&&labels.length) labels.unshift('Пустой слой для дизайна');
  $('export-layer-list').replaceChildren(...labels.map(label=>create('li','',label)));
  if (!labels.length) {
    text('export-page-size','');
    text('export-ink-list','');
    return;
  }
  const plan=exportParts(),page=exportPage(geometry,plan.chosen);
  text('export-page-size',fmt.format(page.width)+' × '+fmt.format(page.height)+' мм · 1:1');
  const printColor=geometry.printColor;
  if (format==='svg'||!printColor) {
    text('export-ink-list',format==='svg'?'SVG сохраняет цвета в RGB.':'PDF использует цвета RGB.');
    return;
  }
  const paints=[...(geometry.artwork??[]).map(item=>item.paint),...layers.map(role=>printColor.technical?.[role]?.paint)];
  const spots=[...new Set(paints.filter(paint=>paint?.kind==='spot'&&paint.name.trim()).map(paint=>paint.name))];
  const details=[paints.some(paint=>paint?.kind==='cmyk') ? 'Есть процессные краски CMYK.' : 'Основные краски заданы в RGB.'];
  if (spots.length) details.push('Плашки — '+spots.join(', ')+'.');
  if (printColor.profile?.name) details.push('Профиль — '+printColor.profile.name+'.');
  text('export-ink-list',details.join(' '));
}

function enableDownloads() {
  const plan=exportParts(), format=$('export-format').value;
  $('demo-status').hidden=!(current?.demoIssues?.length);
  $('export-include-guides').disabled=!plan.hasStructure;
  $('export-contents').disabled=!current&&!lastPreview;
  if (!$('export-dialog').open) return;
  const review=exportReview(plan,format);
  const control=$('download-file');
  control.disabled=Boolean(review.message);
  control.textContent='Скачать '+format.toUpperCase();
  text('export-readiness',review.message||'Готово к экспорту.');
  $('export-readiness').dataset.ready=String(!review.message);
  syncExportColors(format==='pdf'&&Boolean(review.geometry)&&artworkEditor.canEditPrintColors());
  renderExportContents(review,format);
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
  $('card-import').hidden = !canAttach || !useLocalProjects;
  text('card-import', drawing ? 'Заменить SVG поставщика' : 'Загрузить SVG поставщика');
  text('drawing-code', active.code ?? active.family);
  const title = subject?.name ?? active.name;
  text('drawing-heading', title);
  message('drawing-spec', title === active.name ? '' : active.name);
  text('drawing-note', canAttach && drawing ? 'Открыт файл «' + drawing.name + '». Сверь контрольный размер с поставщиком.' : active.note ?? '');
  $('drawing-source').hidden = !active.source;
  if (active.source) $('drawing-source').href = active.source;
  message('error', '');
  if (!active.make && !drawing) {
    markEmpty(canAttach
      ? (useLocalProjects ? 'Для этого исполнения нужен чертёж поставщика.' : 'Чертёж поставщика можно открыть в локальной версии.')
      : 'Расчёт для этой позиции ещё не добавлен.');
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
  localProjects?.capture();
}

function download(data, type, filename) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = create('a');
  link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function downloadGeometry(format) {
  const plan=exportParts(), review=exportReview(plan,format);
  if (review.message) return;
  const {chosen}=plan,{geometry}=review;
  const name = active.isSupplier ? active.name.replace(/[\\/:*?"<>|]/g, '-') : active.id;
  const types = { svg: 'image/svg+xml', pdf: 'application/pdf' };
  try {
    download(format === 'svg' ? makeSvg(geometry, chosen) : makePdf(geometry, chosen), types[format], 'razvorot-' + name + '.' + format);
    const feedback=format.toUpperCase()+' скачан в масштабе 1:1.';
    text('export-readiness',feedback);
    notify(feedback);
  } catch (error) { text('export-readiness',showError(error)); }
}

function presetDimensions(model, entry) {
  return model.params.filter(field => field.key !== 'gridRows' && field.key !== 'gridColumns')
    .slice(0, 3).map(field => fmt.format(entry.values[field.key])).join(' × ') + ' мм';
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
    const dims = presetDimensions(model, entry);
    const description = create('div', 'preset-description');
    description.append(btn, create('span', 'measure', dims));
    const remove = create('button', 'text-button', 'Удалить');
    remove.type = 'button';
    remove.dataset.removeSaved = i;
    remove.setAttribute('aria-label', 'Удалить набор «' + model.name + '», ' + dims);
    li.append(description, remove);
    list.append(li);
  }
}

async function switchProduct(item, activate, reportProblem = notify) {
  if (switchingProduct) return false;
  switchingProduct = true;
  try {
    if (item.id !== active.id) await localProjects?.detach();
    activate();
    return true;
  } catch (error) {
    reportProblem(showError(error));
    return false;
  } finally { switchingProduct = false; }
}

function openProduct(item, group) {
  return switchProduct(item, () => {
    subject = group;
    if (item !== active) {
      select(item, workingSizes.get(item.id));
    } else {
      renderCatalog(); renderVariants(); render();
    }
    artworkEditor.selectDock('');
    const focus=item.make||$('card-import').hidden ? $('catalog-tab') : $('card-import');
    focus.focus({preventScroll:true});
  });
}

$('catalog-list').addEventListener('click', event => {
  const button = event.target.closest('button[data-template]');
  if (!button) return;
  const picked = [...items, ...drawings].find(item => item.id === button.dataset.template);
  if (picked) openProduct(picked);
});
$('catalog-search').addEventListener('input',renderCatalog);
$('catalog-family-filter').addEventListener('change',()=>{
  ownDrawingsOnly=false;
  renderCatalog();
});
$('my-drawings').addEventListener('click', () => {
  ownDrawingsOnly = !ownDrawingsOnly;
  $('catalog-search').value = '';
  renderCatalog();
});
$('catalog-subject-buttons').addEventListener('click', event => {
  const button = event.target.closest('button[data-subject]');
  if (!button) return;
  const family = catalogFamilies.find(item => item.id === button.dataset.subject);
  const picked = family?.ids.map(id => activeTemplates.get(id)).find(Boolean);
  if (picked) openProduct(picked, family);
});
$('product-variant').addEventListener('change', async event => {
  const next = items.find(item => item.id === event.target.value);
  if (!next || next === active) return;
  const opened = await switchProduct(next, () => {
    const copied = next.make ? (workingSizes.get(next.id) ?? dimensionsForVariant(next)) : undefined;
    select(next, copied);
    if (!next.make) {
      artworkEditor.selectDock('');
      $(useLocalProjects ? 'card-import' : 'catalog-tab').focus({preventScroll:true});
    } else if (!copied) message('variant-note', 'Показаны начальные размеры. Проверь способ измерения для этого исполнения.');
  });
  if (!opened) event.target.value = active.id;
});
$('parameters').addEventListener('submit', event => event.preventDefault());
$('parameters').addEventListener('input',event=>{
  const field=event.target;
  if (!field.name) return;
  const number=field.type==='number';
  const value=number ? field.valueAsNumber : Number(field.value);
  if (number&&(!Number.isFinite(value)||!field.validity.valid)) field.setAttribute('aria-invalid','true');
  else field.removeAttribute('aria-invalid');
  values[field.name]=value;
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
function dismissPresetDeletion(restoreFocus = false) {
  const previous = pendingDeletion;
  pendingDeletion = undefined;
  $('preset-delete-check').hidden = true;
  if (restoreFocus && previous) previous.trigger.focus({preventScroll:true});
}

$('show-presets').addEventListener('click', () => {
  dismissPresetDeletion();
  renderPresets(); message('presets-message', ''); $('presets-dialog').showModal();
});
$('presets-dialog').addEventListener('cancel', event => {
  if (!pendingDeletion) return;
  event.preventDefault();
  dismissPresetDeletion(true);
});
$('presets-dialog').addEventListener('close', () => dismissPresetDeletion());
$('cancel-preset-delete').addEventListener('click', () => dismissPresetDeletion(true));
$('confirm-preset-delete').addEventListener('click', () => {
  const entry = pendingDeletion?.entry;
  if (!entry || !saved.includes(entry)) return;
  const position = saved.indexOf(entry);
  const remaining = saved.filter(item => item !== entry);
  if (!persist(presetsKey, remaining)) { message('presets-message', 'Не удалось сохранить изменения в браузере.'); return; }
  saved = remaining;
  dismissPresetDeletion();
  renderPresets();
  message('presets-message', 'Набор размеров удалён.');
  const next = $('presets-list').querySelector('[data-remove-saved="' + Math.min(position, saved.length - 1) + '"]');
  (next ?? $('presets-dialog').querySelector('.dialog-close button')).focus({preventScroll:true});
});
$('presets-list').addEventListener('click', event => {
  const btn = event.target.closest('button');
  if (btn?.dataset.removeSaved !== undefined) {
    const entry = saved[+btn.dataset.removeSaved];
    if (!entry) return;
    const model = activeTemplates.get(entry.id);
    pendingDeletion = {entry, trigger:btn};
    text('preset-delete-description', 'Удалить сохранённые размеры «' + model.name + '», ' + presetDimensions(model, entry) + '?');
    $('preset-delete-check').hidden = false;
    $('cancel-preset-delete').focus();
  } else if (btn?.dataset.saved !== undefined) {
    const preset = saved[+btn.dataset.saved];
    if (!preset) return;
    const item = activeTemplates.get(preset.id);
    void switchProduct(item, () => {
      select(item, { ...preset.values });
      $('presets-dialog').close();
    }, error => message('presets-message', error));
  }
});
$('export-presets').addEventListener('click', () => download(JSON.stringify({ version: 1, presets: saved }, null, 2), 'application/json', 'razvorot-razmery.json'));
$('import-presets').addEventListener('click', () => $('presets-file').click());
$('presets-file').addEventListener('change', async event => {
  const file = event.target.files[0]; event.target.value = '';
  if (!file || !useLocalProjects) return;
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
    saved = updated; dismissPresetDeletion(); renderPresets(); message('presets-message', 'Наборы размеров загружены.');
  } catch (error) { message('presets-message', showError(error)); }
});
function openImport(card) {
  if (!useLocalProjects) return;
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
  if (!useLocalProjects || !file || !importSession) return;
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
    cachedDrawings.set(entry, geometry);
    select(card ?? entry);
    artworkEditor.selectDock('');
    $('import-dialog').close();
  } catch (error) {
    if (session === importSession && session.file === file && $('import-dialog').open) {
      message('import-message', showError(error));
    }
  }
});
const previewLayers=setupPreviewLayers({
  plane:$('drawing-plane'),list:$('preview-layer-list'),dimensions:$('preview-annotations'),
  setDimensions(show) {showAnnotations=show;persist(annotationsKey,show);},
  getDimensions:()=>showAnnotations??$('workspace').dataset.mode!=='artwork',
});
for (const id of ['export-include-guides','export-include-dimensions','include-artwork','include-structure']) {
  $(id).addEventListener('change',enableDownloads);
}
const exportColors=$('artwork-colors'), exportColorSlot=$('export-color-settings');
const exportColorsHome=document.createComment('Цветовые настройки проекта');
let exportColorsWasOpen;
exportColors.before(exportColorsHome);
if (!useLocalProjects) exportColorSlot.append(create('p','art-note','Свой профиль можно открыть в локальной версии.'));
function syncExportColors(show) {
  const relocated=exportColors.parentElement===exportColorSlot;
  if (show&&!relocated) {
    exportColorsWasOpen=exportColors.open;
    exportColors.open=false;
    exportColorSlot.prepend(exportColors);
  } else if (!show&&relocated) {
    exportColorsHome.after(exportColors);
    exportColors.open=exportColorsWasOpen;
  }
  exportColorSlot.hidden=!show;
}
$('export-contents').addEventListener('click',()=>{
  if (!current&&!lastPreview) return;
  $('export-dialog').showModal();
  enableDownloads();
});
$('export-dialog').addEventListener('close',()=>{
  message('export-feedback','');
  syncExportColors(false);
});
$('export-format').addEventListener('change',enableDownloads);
$('download-file').addEventListener('click',()=>downloadGeometry($('export-format').value));
$('drawing-plane').addEventListener('workspacefit',()=>artworkEditor.resetFocus());

const foldViewer=setupAssembly();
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
  getValidValues:()=>lastPreviewValues??defaultValues(active), applyDraft, download, notify,
  allowLocalFiles:useLocalProjects,
  onOpenProjectFile:()=>localProjects?.detach(),
  onOpenNamedProjectFile:data=>localProjects?.openPortableFile(data) });
$('workflow-professional-fields').addEventListener('click',()=>artworkEditor.openProductFields());
function setupDemoNotice(id,place) {
  const box=create('div','project-export-notice');
  box.hidden=true;
  const report=create('p');
  report.id=id;
  report.setAttribute('role','status');
  const control=create('button','button button-outline','Выключить учебные данные');
  control.type='button';
  control.addEventListener('click',()=>{
    artworkEditor.disableDemo?.();
    $('export-layer-list').focus({preventScroll:true});
  });
  box.append(report,control);
  place.before(box);
}
function setDemoNotice(id,description) {
  const report=$(id);
  if (!report) return;
  report.textContent=description;
  report.parentElement.hidden=!description;
}
setupDemoNotice('export-demo-notice',$('export-ink-list'));
$('export-layer-list').tabIndex=-1;
localProjects=setupLocalProjectUi(artworkEditor,notify,{demoOnly:!useLocalProjects,download});
if (!useLocalProjects) {
  $('show-import').hidden=true;
  $('supplier-file').disabled=true;
  $('open-artwork-project').hidden=true;
  $('artwork-project-file').disabled=true;
  $('import-presets').hidden=true;
  $('presets-file').disabled=true;
}
if (!useDeviceStorage) {
  text('privacy-note', 'Учебные проекты и размеры доступны до обновления страницы. Рабочие файлы открывай в локальной версии.');
}
const subjectButtons=$('catalog-subject-buttons');
$('catalog-family-filter').append(...catalogCategories.map(([name],index)=>new Option(name,String(index))));
for (const item of catalogFamilies) {
  const button=create('button','catalog-subject');
  button.type='button';
  button.dataset.subject=item.id;
  const model=item.ids.map(id=>activeTemplates.get(id)).find(Boolean);
  const title=create('span','catalog-card-copy',item.name);
  const thumbnail=catalogThumbnail(model,item.icon);
  if(thumbnail)button.append(thumbnail);
  button.append(title);
  subjectButtons.append(button);
}
saved = Array.isArray(saved) ? saved.map(validPreset).filter(Boolean).slice(0, 100) : [];
const workspace = readStorage(stateKey, null), restored = validPreset(workspace);
const restoredDrawing = drawings.find(item => item.id === workspace?.id);
const restoredCard = items.find(item => item.id === workspace?.id && item.mode === 'По чертежу');
select(restoredDrawing ?? restoredCard ?? (restored ? activeTemplates.get(restored.id) : defaultTemplate), restored?.values);
productWorkflow=setupProductWorkflow({ editor:artworkEditor, localOnly:useLocalProjects, detach:()=>localProjects.detach() });
