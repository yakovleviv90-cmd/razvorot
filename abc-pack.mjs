import { ellipse, line, rect, requireFit } from './geometry.mjs';
import { labelPanel } from './panel-labels.mjs';

const vendor = 'https://abcpack-official.ru';
const family = 'Гибкие пакеты';
const n = (key, label, value, min, max, hint = '', step = .1) => ({ key, label, value, min, max, step, hint });
const width = n('w', 'Ширина лицевой панели', 130, 12, 700, 'По плоскости панели без оборачивания боковин.');
const height = n('h', 'Высота панели', 200, 15, 1100, 'От верхнего до нижнего края панели.');
const depth = n('d', 'Глубина в раскрытом виде', 70, 5, 550, 'Полная ширина боковины или донного фальца.');
const seal = n('seal', 'Ширина шва', 7, .5, 30, 'Полоса от края панели внутрь.');
const safe = n('safe', 'Отступ от шва', 4, 0, 40);
const zip = n('zip', 'Застёжка от верхнего края', 23, 0, 200, 'Ноль убирает линию застёжки.');
const gap = 12;
const notice = ' Схема для оформления. Раскрой, углы и сварку уточни по чертежу поставщика.';

function outsideBox(area, obstacle) {
  const [x, y, r, b] = area;
  const [l, t, u, v] = obstacle;
  const a = Math.max(x, l), c = Math.max(y, t), d = Math.min(r, u), e = Math.min(b, v);
  if (a >= d || c >= e) return [area];
  return [[x, y, r, c], [x, e, r, b], [x, c, a, e], [d, c, r, e]]
    .filter(([left, top, right, bottom]) => right - left > .1 && bottom - top > .1);
}

function panel(paths, title, x, y, w, h, seal, safe, keepOut = []) {
  requireFit(w > 2 * (seal + safe) && h > 2 * (seal + safe), 'Швы и безопасное поле занимают всю панель.');
  paths.push(rect('print', x, y, w, h));
  for (const at of [y, y + h - seal]) paths.push(rect('seam', x, at, w, seal));
  for (const at of [x, x + w - seal]) paths.push(rect('seam', at, y + seal, seal, h - 2 * seal));
  if (safe) {
    const inset = seal + safe;
    let areas = [[x + inset, y + inset, x + w - inset, y + h - inset]];
    for (const [a, b, c, d] of keepOut) areas = areas.flatMap(area => outsideBox(area, [a - safe, b - safe, c + safe, d + safe]));
    for (const [a, b, c, d] of areas) paths.push(rect('safe', a, b, c - a, d - b));
  }
  labelPanel(paths, title, x, y, w, h);
}

function closure(paths, x, w, h, { seal, zip, valve = 0, valveY = 55, handle = 0, handleHeight = 17 }) {
  const keepOut = [];
  if (zip) {
    requireFit(zip > seal && zip < h - seal, 'Застёжка попадает на поперечный шов.');
    paths.push(line('guide', x + seal, zip, x + w - seal, zip));
  }
  if (valve) {
    requireFit(valve < w - seal * 2 && valveY > seal + valve / 2 && valveY < h - seal - valve / 2 &&
      (!zip || Math.abs(valveY - zip) > valve / 2), 'Клапан попадает на шов или застёжку.');
    paths.push(ellipse('noPrint', x + w / 2, valveY, valve / 2, valve / 2));
    keepOut.push([x + (w - valve) / 2, valveY - valve / 2, x + (w + valve) / 2, valveY + valve / 2]);
  }
  if (handle) {
    const top = seal + 5;
    requireFit(handle > handleHeight && handle + seal * 2 < w &&
      top + handleHeight + 3 < (zip || h - seal), 'Ручка не помещается между краем и застёжкой.');
    paths.push(rect('noPrint', x + (w - handle) / 2, top, handle, handleHeight, handleHeight / 2));
    keepOut.push([x + (w - handle) / 2, top, x + (w + handle) / 2, top + handleHeight]);
  }
  return keepOut;
}

function standing(p, sides) {
  const { w, h, d, seal, safe } = p, paths = [];
  const front = closure(paths, 0, w, h, { ...p, valve: 0 });
  const back = closure(paths, w + gap, w, h, p);
  if (p.windowW) {
    const { windowW, windowH, windowX, windowY, zip } = p;
    requireFit(windowX >= seal && windowY >= (zip || seal) &&
      windowX + windowW <= w - seal && windowY + windowH <= h - seal,
    'Прозрачное окно должно находиться внутри лицевой панели, между застёжкой и швами.');
    paths.push(rect('noPrint', windowX, windowY, windowW, windowH));
    front.push([windowX, windowY, windowX + windowW, windowY + windowH]);
  }
  panel(paths, 'ЛИЦО', 0, 0, w, h, seal, safe, front);
  panel(paths, 'ОБОРОТ', w + gap, 0, w, h, seal, safe, back);
  if (sides) {
    panel(paths, 'ЛЕВЫЙ БОК', 2 * (w + gap), 0, d, h, seal, safe);
    panel(paths, 'ПРАВЫЙ БОК', 2 * (w + gap) + d + gap, 0, d, h, seal, safe);
  }
  panel(paths, 'ДНО', 0, h + gap, w, d, seal, safe);
  if (!sides) paths.push(line('guide', seal, h + gap + d / 2, w - seal, h + gap + d / 2));
  return paths;
}

function centerBack({ w, h, d, seal, safe }) {
  const total = 2 * (w + d + seal), x = seal + w / 2 + d;
  requireFit(w > safe * 2 && d > safe * 2, 'Безопасное поле шире панели.');
  requireFit(h > 2 * (seal + safe), 'Швы и безопасное поле занимают всю высоту пакета.');
  const paths = [rect('print', 0, 0, total, h), rect('seam', 0, 0, total, seal),
    rect('seam', 0, h - seal, total, seal), rect('seam', 0, seal, seal, h - 2 * seal),
    rect('seam', total - seal, seal, seal, h - 2 * seal)];
  for (const offset of [w/2, w/2 + d/2, w/2 + d, 1.5*w + d, 1.5*w + 1.5*d, 1.5*w + 2*d]) {
    paths.push(line('guide', seal + offset, seal, seal + offset, h - seal));
  }
  if (safe) paths.push(rect('safe', x + safe, seal + safe, w - 2 * safe, h - 2 * (seal + safe)));
  return paths;
}

function stabilo(p) {
  const { w, h, d, seal, safe } = p, paths = [];
  let x = 0;
  for (const [title, size] of [['ЛИЦО', w], ['ЛЕВЫЙ БОК', d], ['ОБОРОТ', w], ['ПРАВЫЙ БОК', d]]) {
    panel(paths, title, x, 0, size, h, seal, safe);
    x += size + gap;
  }
  for (const start of [0, w + d + 2 * gap]) closure(paths, start, w, h, { seal, zip: p.zip });
  for (const start of [w + gap, 2 * w + d + 3 * gap]) {
    paths.push(line('guide', start + d / 2, seal, start + d / 2, h - seal));
  }
  return paths;
}

function reel({ w, repeat, count, edge }) {
  requireFit(w > edge * 2, 'Кромки перекрывают полезную ширину полотна.');
  const total = repeat * count;
  const paths = [rect('print', 0, 0, w, total)];
  if (edge) paths.push(rect('noPrint', 0, 0, edge, total), rect('noPrint', w - edge, 0, edge, total));
  for (let i = 1; i < count; i++) paths.push(line('guide', edge, repeat * i, w - edge, repeat * i));
  return paths;
}

function lid({ diameter, clearance, bleed }) {
  requireFit(clearance < diameter / 2, 'Безопасный отступ больше радиуса.');
  const r = diameter / 2, result = [ellipse('print', r, r, r, r)];
  if (clearance) result.push(ellipse('safe', r, r, r - clearance, r - clearance));
  if (bleed) result.push(ellipse('bleed', r, r, r + bleed, r + bleed));
  return result;
}

const valve = [
  n('valve', 'Диаметр зоны клапана', 0, 0, 120, 'Ноль убирает зону клапана.'),
  n('valveY', 'Центр клапана от верха', 55, 1, 850),
];
const panels = [width, height, depth, seal];
export const abcPackTemplates = [
  { id: 'abc-quad', name: 'Квадропак из пяти панелей', family,
    params: [...panels, zip, safe, ...valve], make: p => standing(p, true),
    note: 'Два лица, две боковины и отдельное дно.' + notice, aliases: 'восьмишовный плоское дно 8 швов; пакет с плоским дном',
    source: vendor + '/doy-pak-kvadropak-ili-paket-s-centralnym-shvom/' },
  { id: 'abc-doy', name: 'Дой-пак с донной складкой', family,
    params: [...panels, zip, safe, ...valve], make: p => standing(p, false),
    note: 'Лицо, оборот и донная вставка в раскрытом виде.' + notice, source: vendor + '/doy-pack/' },
  { id: 'abc-doy-window', name: 'Дой-пак с прозрачным окном', family,
    params: [...panels, zip, safe,
      n('windowW', 'Ширина окна', 70, 1, 650), n('windowH', 'Высота окна', 25, 1, 1000),
      n('windowX', 'Левый край окна от края панели', 30, 0, 650),
      n('windowY', 'Верхний край окна от верха панели', 125, 0, 1000)],
    make: p => standing(p, false), note: 'Прямоугольное окно отмечено как зона без печати.' + notice,
    aliases: 'с окном с окошком крафт', source: vendor + '/doy-pack/doj-pack-s-oknom/' },
  { id: 'abc-center', name: 'Пакет с центральным швом и боковыми складками', family,
    params: [...panels, safe], make: centerBack,
    note: 'Одно полотно с двумя кромками заднего шва. На схеме отмечены сгибы боковин.' + notice,
    aliases: 'гассет боковой фальц', source: vendor + '/doy-pak-kvadropak-ili-paket-s-centralnym-shvom/' },
  { id: 'abc-stabilo', name: 'Стабило с четырьмя продольными швами', family,
    params: [...panels, zip, safe], make: stabilo,
    note: 'Расчёт четырёх зон оформления. Форма дна, шаг рулона и точное место швов берутся из чертежа.',
    aliases: 'стабило-бэг четыре шва 4 шва', source: vendor + '/stabilo-begi/' },
  { id: 'abc-handle', name: 'Стоячий пакет с вырубной ручкой', family,
    params: [...panels, { ...zip, value: 42 }, safe,
      n('handle', 'Ширина зоны ручки', 62, 16, 300), n('handleHeight', 'Высота зоны ручки', 17, 5, 60)], make: p => standing(p, false),
    note: 'Размечена область без печати вокруг ручки. Контур вырубки берётся из чертежа.', source: vendor + '/pakety-s-vyrubnoj-ruchkoj/' },
  { id: 'abc-reel', name: 'Рулонная плёнка с повтором рисунка', family: 'Рулонные плёнки',
    params: [n('w', 'Ширина полотна', 280, 5, 1800), n('repeat', 'Шаг рисунка', 160, 5, 1800),
      n('count', 'Повторов на листе', 3, 1, 30, '', 1), n('edge', 'Кромка без печати', 5, 0, 100)], make: reel,
    note: 'Ширина полотна и шаг повторения. Метки и припуски машины берутся из чертежа.', source: vendor + '/rulonnaya-upakovka/' },
  { id: 'abc-lid', name: 'Круглая зона оформления крышки тубуса', family: 'Стаканы и тубусы',
    params: [n('diameter', 'Диаметр печатной зоны', 73, 3, 450), n('clearance', 'Безопасное поле', 3, 0, 35),
      n('bleed', 'Вылет', 2, 0, 20)], make: lid,
    note: 'Для этикетки или печати на крышке. Измерь полезную зону внутри бортика.', source: vendor + '/tubus/' },
].map(item => ({ ...item, supplier: 'ABC Pack' }));

export const abcPackDrawings = [
  { id: 'abc-spout', name: 'Пауч с дозатором или штуцером', family, source: vendor + '/pakety-s-nosikom/',
    note: 'Нужны контур панели, положение дозатора, зона приварки и схема дна с конкретной линии.' },
  { id: 'abc-extra-lid', name: 'Тубус с крышкой лёгкого вскрытия', family: 'Стаканы и тубусы', source: vendor + '/tubus/',
    note: 'Оформление цилиндра рассчитывается по наружному диаметру. Контур мембраны, крышки или дна задаётся чертежом.' },
].map(item => ({ ...item, supplier: 'ABC Pack', mode: 'По чертежу' }));
