import { bounds, line, maxDrawingSize, poly, rect, requireFit } from './geometry.mjs';
import { labelPanel } from './panel-labels.mjs';
import { registry } from './catalog.mjs';

export const corrugatedFamily = 'Гофроупаковка';
const source = 'https://files.stroyinf.ru/Data2/1/4293763/4293763552.pdf';
const rows = new Map(registry.filter(row => row.family === corrugatedFamily).map(row => [row.id, row]));
const mm = (key, label, value, min = 5, max = 1000, hint = '') =>
  ({ key, label, value, min, max, hint, step: .1 });
const span = (key, label, value) => mm(key, label, value, 20, 1000, 'Измерь между соседними осями биговки с учётом припусков изготовителя.');
const size = [span('l', 'Длинная панель', 260), span('b', 'Короткая панель', 215), span('h', 'Высота панели', 140)];
const slot = mm('slot', 'Ширина просечки', 6, 4, 10, 'Ширина прорези между соседними клапанами.');
const join = mm('join', 'Соединительный клапан', 30, 20, 50, 'От последней линии биговки до края.');
const overlap = mm('overlap', 'Добавка на клапан', 12, 1, 200, 'Прибавка к половине ширины. Нахлёст двух клапанов равен удвоенной добавке.');
const stock = mm('stock', 'Толщина картона', 3, .1, 20);
const clearance = mm('clearance', 'Зазор на сторону', 1, 0, 25, 'Свободное место на одну сторону между вложенными деталями.');
const flute = { key: 'flute', label: 'Направление гофры на листе', value: 1, min: 1, max: 2, step: 1,
  choices: [[1, 'Вертикально'], [2, 'Горизонтально']] };
const equal = value => [value, value, value, value];
const positions = widths => widths.reduce((edges, width) => [...edges, edges.at(-1) + width], [0]);

function slottedStrip(widths, height, top, bottom, { slot = 0, join = 0, bevel = false } = {}) {
  const edges = positions(widths), end = edges.at(-1);
  requireFit(slot < Math.min(...widths), 'Просечка шире одной из панелей.');
  requireFit(join < Math.min(...widths) || !join, 'Соединительный клапан должен быть уже любой панели.');
  const inset = Math.min(join / 3, height / 5);
  const folds = edges.slice(1, -1).map(x => line('crease', x, 0, x, height));
  function edge(depths, y, direction) {
    return widths.flatMap((_, i) => {
      const left = edges[i], right = edges[i + 1], depth = depths[i] ?? 0;
      if (!depth) return [[left, y], [right, y]];
      const x1 = i === 0 ? left : left + slot / 2;
      const x2 = i === widths.length - 1 ? right : right - slot / 2;
      const tip = y + direction * depth;
      folds.push(line('crease', x1, y, x2, y));
      return [[x1, y], [x1, tip], [x2, tip], [x2, y]];
    });
  }
  const seam = !join ? [] : bevel
    ? [[end + join, inset], [end + join, height - inset]]
    : [[end + join, 0], [end + join, height]];
  if (join) folds.push(line('crease', end, 0, end, height));
  const outline = [...edge(top, 0, -1), ...seam, ...edge(bottom, height, 1).reverse()];
  const clean = outline.filter(([x, y], i) => !i || x !== outline[i - 1][0] || y !== outline[i - 1][1]);
  return [poly('cut', clean), ...folds];
}

function foldStrip(widths, height) {
  const edges = positions(widths);
  return [rect('cut', 0, 0, edges.at(-1), height), ...edges.slice(1, -1).map(x => line('crease', x, 0, x, height))];
}

function crossBlank(w, h, across, along, wall) {
  const outline = poly('cut', [[0, -along], [w, -along], [w, 0], [w + across, 0],
    [w + across, h], [w, h], [w, h + along], [0, h + along], [0, h], [-across, h], [-across, 0], [0, 0]]);
  const folds = [rect('crease', 0, 0, w, h)];
  folds.push(line('crease', -wall, 0, -wall, h), line('crease', w + wall, 0, w + wall, h),
      line('crease', 0, -wall, w, -wall), line('crease', 0, h + wall, w, h + wall));
  return [outline, ...folds];
}

function capWithTabs(w, h, depth, gap) {
  requireFit(depth > gap && h > 2 * gap, 'Просечка не помещается на крышке.');
  const outline = poly('cut', [[-depth, -depth], [w + depth, -depth], [w + depth, -gap], [w, -gap],
    [w, gap], [w + depth, gap], [w + depth, h - gap], [w, h - gap], [w, h + gap],
    [w + depth, h + gap], [w + depth, h + depth], [-depth, h + depth], [-depth, h + gap],
    [0, h + gap], [0, h - gap], [-depth, h - gap], [-depth, gap], [0, gap], [0, -gap], [-depth, -gap]]);
  return [outline, line('crease', 0, 0, w, 0), line('crease', 0, h, w, h),
    ...[0, w].flatMap(x => [line('crease', x, -depth, x, -gap),
      line('crease', x, gap, x, h - gap), line('crease', x, h + gap, x, h + depth)])];
}

function partsOnPage(parts, fluteDirection) {
  const result = [], gap = 24;
  let x = 0, y = 0, rowHeight = 0;
  for (const [title, paths] of parts) {
    const b = bounds(paths);
    if (x && x + b.width > maxDrawingSize) {
      y += rowHeight + gap;
      x = 0;
      rowHeight = 0;
    }
    result.push(...paths.map(({ role, commands }) => ({
      role, commands: commands.map(([type, ...coords]) =>
        [type, ...coords.map((value, i) => value + (i % 2 ? y - b.top : x - b.left))]),
    })));
    if (parts.length > 1) labelPanel(result, title, x, y, b.width, b.height);
    const startX = x + b.width / 2, startY = y + b.height / 2, mark = Math.min(b.width, b.height, 70) / 5;
    const points = [[-mark, 0], [mark, 0], [mark * .55, -mark * .3], [mark * .55, mark * .3]];
    const [tail, tip, wing1, wing2] = points.map(([dx, dy]) =>
      fluteDirection === 1 ? [startX + dy, startY - dx] : [startX + dx, startY + dy]);
    result.push(line('guide', ...tail, ...tip), poly('guide', [wing1, tip, wing2], false));
    x += b.width + gap;
    rowHeight = Math.max(rowHeight, b.height);
  }
  return result;
}

const note = 'Размеры задаются по линиям биговки. Перед тиражом проверь припуски и сборку на выбранном картоне.';
function catalogRow(code, page, figure, details) {
  const row = rows.get('gost-9142-a-' + code);
  return { ...row, order: figure, source: source + '#page=' + page, note: 'Рисунок А.' + figure + '. ' + details };
}
function template(code, page, figure, params, make, details = '') {
  return { ...catalogRow(code, page, figure, details + (details ? ' ' : '') + note),
    params: [...params, flute], make: p => {
      requireFit(p.l >= p.b, 'Длинная панель должна быть не короче короткой.');
      return partsOnPage(make(p), p.flute);
    } };
}
const one = paths => [['', paths]];
const flapBox = (p, top, bottom = top, bevel = true) => slottedStrip([p.l, p.b, p.l, p.b], p.h, top, bottom,
  { slot: p.slot, join: p.join, bevel });
const flapParams = [...size, slot, join];
const lidHeight = mm('lidHeight', 'Глубина крышки', 32, 12, 200, 'От оси сгиба крышки до края её стенки.');
const bottomHeight = mm('bottomHeight', 'Глубина съёмного дна', 32, 12, 200, 'Между сгибами стенки съёмного дна.');

export const corrugatedTemplates = [
  template('Б', 18, 2, [...flapParams, overlap], p => {
    requireFit(p.overlap < p.b / 2, 'Для частичного нахлёста добавка должна быть меньше половины короткой панели.');
    return one(flapBox(p, equal(p.b / 2 + p.overlap)));
  }, 'Все клапаны имеют глубину половины короткой панели плюс добавка.'),
  template('В', 18, 3, flapParams, p => one(flapBox(p, equal(p.b))), 'Каждый наружный клапан перекрывает всю короткую панель.'),
  template('Г', 19, 4, [...flapParams, overlap], p => {
    requireFit(p.overlap < p.b / 2, 'Для частичного нахлёста добавка должна быть меньше половины короткой панели.');
    const outer = p.b / 2 + p.overlap;
    return one(flapBox(p, [outer, p.l / 2, outer, p.l / 2]));
  }, 'Внутренние клапаны стыкуются, наружные перекрываются.'),
  template('Д', 19, 5, flapParams, p => one(flapBox(p, [p.b / 2, p.l / 2, p.b / 2, p.l / 2])),
    'Наружные и внутренние пары сходятся по центру.'),
  template('Е', 19, 6, [...flapParams,
    { ...mm('short', 'Доля короткой панели для крышки', 25, 10, 50), unit: '%' }],
  p => one(flapBox(p, equal(p.b * p.short / 100), equal(p.b / 2))), 'Клапаны крышки укорочены, наружные клапаны дна сходятся.'),
  template('Ж', 20, 7, [...flapParams, stock, clearance], p => {
    const extra = 2 * (p.stock + p.clearance);
    const outer = { ...p, l: p.l + extra, b: p.b + extra };
    return [['КОРПУС 1', flapBox(outer, equal(outer.b / 2), [], false)],
      ['КОРПУС 2', flapBox(p, [], equal(p.b / 2), false)]];
  }, 'Введи габариты меньшего корпуса. Внешний корпус увеличивается на толщину картона и зазор с каждой стороны.'),
  template('И', 20, 8, flapParams, p => one(flapBox(p, equal(p.b / 2), [], false)), 'Четыре клапана сверху, нижний край открыт.'),
  template('1.1', 20, 9, [...size, slot, lidHeight, stock, clearance], p => {
    requireFit(p.lidHeight <= p.h, 'Крышка глубже корпуса.');
    const extra = 2 * (p.stock + p.clearance);
    return [['КОРПУС', slottedStrip([p.h, p.b, p.h], p.l, equal(p.h), equal(p.h), { slot: p.slot })],
      ['КРЫШКА', capWithTabs(p.b + extra, p.l + extra, p.lidHeight, p.slot / 2)]];
  }, 'Дно цельное. Крышка надевается отдельно, посадка задаётся зазором на сторону.'),
  template('1.3', 21, 11, [...flapParams, stock, clearance,
    mm('flap', 'Глубина клапанов корпуса', 30, 5, 200), lidHeight, bottomHeight,
    mm('lidReturn', 'Ширина подгиба крышки', 15, 5, 120), mm('bottomReturn', 'Ширина подгиба дна', 15, 5, 120)], p => {
    requireFit(p.lidHeight + p.bottomHeight <= p.h, 'Крышка и дно упираются друг в друга.');
    requireFit(p.flap <= p.b, 'Клапаны корпуса выходят за противоположную стенку.');
    const extra = 2 * (p.stock + p.clearance);
    const cap = (depth, turn) => crossBlank(p.l + extra, p.b + extra, depth + turn, depth + turn, depth);
    return [['КОРПУС', slottedStrip([p.b, p.l, p.b, p.l], p.h, equal(p.flap), equal(p.flap),
      { slot: p.slot, join: p.join, bevel: true })],
      ['КРЫШКА', cap(p.lidHeight, p.lidReturn)], ['ДНО', cap(p.bottomHeight, p.bottomReturn)]];
  }, 'У съёмного дна и крышки отдельные подгибы и глубины. Прибавка на посадку учитывает толщину и зазор.'),
  template('2.1', 21, 12, size, p => one(crossBlank(p.b, p.l, p.h + p.b / 2, p.h + p.l / 2, p.h)),
    'Одна крестообразная заготовка со стыками посередине.'),
  template('2.2', 22, 13, size, p => [['ДЕТАЛЬ 1', foldStrip([p.b / 2, p.h, p.b, p.h, p.b / 2], p.l)],
    ['ДЕТАЛЬ 2', foldStrip([p.l / 2, p.h, p.l, p.h, p.l / 2], p.b)]], 'Две полосы охватывают короб в перпендикулярных направлениях.'),
  template('2.3', 22, 14, [...size, mm('returnDepth', 'Подгиб торца', 25, 5, 200, 'От края отдельного торца до ближайшей оси биговки.')],
    p => {
      requireFit(2 * p.returnDepth < p.h, 'Оба подгиба должны помещаться по высоте торца.');
      const end = () => [rect('cut', 0, 0, p.b, p.h), line('crease', 0, p.returnDepth, p.b, p.returnDepth),
        line('crease', 0, p.h - p.returnDepth, p.b, p.h - p.returnDepth)];
      return [['ДЕТАЛЬ 1', foldStrip([p.b / 2, p.h, p.b, p.h, p.b / 2], p.l)], ['ТОРЕЦ 1', end()], ['ТОРЕЦ 2', end()]];
    }, 'Одна обёрточная полоса и два торца. Положение линий на торцах задаётся по замеру.'),
  template('2.4', 22, 15, flapParams, p => {
    requireFit(p.h <= p.b, 'Высота клапанов должна помещаться между противоположными стенками.');
    return one(slottedStrip([p.h, p.b, p.h, p.b], p.l, equal(p.h), equal(p.h), { slot: p.slot, join: p.join }));
  }, 'Клапаны идут вдоль торцов, заготовка замыкается соединительным клапаном.'),
];

export const corrugatedDrawings = [
  ['1.2', 21, 10, 'Нужны посадочные размеры двух корпусов, ширина перемычки и глубины клапанов вставки.'],
  ['3.1', 23, 16, 'Для усиленных боковых стенок нужен точный профиль язычков и координаты ответных прорезей в дне.'],
  ['3.2', 23, 17, 'Для усиленных торцов нужны контуры язычков, скосы углов и координаты ответных прорезей.'],
  ['3.3', 23, 18, 'Нужны контуры и положение двух вырезов под ручки, глубины отворотов и разметка сгибов.'],
  ['4.1', 24, 19, 'Нужны обе заготовки, размеры посадки, форма концевых клапанов и глубина прорезей.'],
].map(([code, page, figure, details]) => ({ ...catalogRow(code, page, figure, details), mode: 'По чертежу' }));
