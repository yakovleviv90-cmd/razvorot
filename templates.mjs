import { arc, artworkRect, assertGeometry, ellipse, line, path, poly, rect, requireFit } from './geometry.mjs';
import { abcPackTemplates } from './abc-pack.mjs';
import { corrugatedTemplates } from './corrugated.mjs';
import { foldingCartonPaths } from './folding-carton.mjs';

const gostBox = 'https://files.stroyinf.ru/Data2/1/4293763/4293763552.pdf#page=25';
const gostEnvelope = 'https://files.stroyinf.ru/Data2/1/4294818/4294818613.pdf#page=4';
const n = (key, label, value, min, max, hint = '', step = 0.1) => ({ key, label, value, min, max, step, hint });
const w = (value = 100) => n('w', 'Ширина', value, 2, 1800, 'От левой до правой линии контура.');
const h = (value = 65) => n('h', 'Высота', value, 2, 1800, 'От верхней до нижней линии контура.');
const glue = n('glue', 'Клеевой клапан', 18, 3, 110, 'От линии сгиба до внешнего края клапана.');
const artwork = [
  n('bleed', 'Вылет', 2, 0, 25, 'Наружу от линии реза. Уточняется у поставщика.'),
  n('safe', 'Безопасное поле', 3, 0, 25, 'Внутрь от линии реза. Уточняется у поставщика.'),
];
const cutStyleNote = 'Геометрия для дизайнерской пробы. Материал и технологические припуски сверяются с поставщиком.';
const paperboard = [n('l', 'Длина панели', 160, 12, 1000), n('w', 'Ширина панели', 100, 12, 1000), n('h', 'Высота корпуса', 100, 12, 1000)];

function labelRect({ w, h, radius, bleed, safe }) {
  requireFit(radius <= Math.min(w, h) / 2, 'Радиус превышает половину меньшей стороны.');
  const paths = [rect('cut', 0, 0, w, h, radius)];
  artworkRect(paths, 0, 0, w, h, radius, bleed, safe);
  return paths;
}

const divisions = count => Array.from({ length: count - 1 }, (_, i) => (i + 1) / count);

function wrapRect({ diameter, h, seam, safe, bleed, gridRows = 1, gridColumns = 1 }) {
  const length = Math.PI * diameter + seam;
  requireFit(Math.abs(seam) < Math.PI * diameter / 2, 'Стык должен быть меньше половины окружности.');
  const paths = [rect('cut', 0, 0, length, h)];
  if (seam > 0) paths.push(rect('seam', length - seam, 0, seam, h));
  const designWidth = length - Math.max(seam, 0);
  artworkRect(paths, 0, 0, designWidth, h, 0, 0, safe);
  artworkRect(paths, 0, 0, length, h, 0, bleed, 0);
  for (const fraction of divisions(gridRows)) paths.push(line('grid', 0, h * fraction, designWidth, h * fraction));
  for (const fraction of divisions(gridColumns)) paths.push(line('grid', designWidth * fraction, 0, designWidth * fraction, h));
  return paths;
}

function cone({ top, bottom, h, seam, bleed, safe, gridRows, gridColumns }, clipOffset) {
  requireFit(top >= bottom, 'Верхний диаметр должен быть не меньше нижнего.');
  requireFit(Math.abs(seam) < Math.PI * top / 2, 'Стык должен быть меньше половины верхней окружности.');
  if (top === bottom) return wrapRect({ diameter: top, h, seam, safe, bleed, gridRows, gridColumns });
  const difference = (top - bottom) / 2, slope = Math.hypot(h, difference);
  const outer = (top / 2) * slope / difference, inner = outer - slope;
  const sweep = (Math.PI * top + seam) / outer;
  requireFit(sweep < 2 * Math.PI - 1e-7, 'Нахлёст создаёт самопересечение. Уменьши его.');
  const start = -sweep / 2, end = sweep / 2;
  const coord = (r, offset) => (a) => [r * Math.sin(a), offset + 2 * r * Math.sin(a / 2) ** 2];
  const tangent = (r) => (a) => [r * Math.cos(a), r * Math.sin(a)];
  function sector(role,left,right,offset=0,rightOffset=offset) {
    const r1 = outer + offset, r2 = inner - offset;
    requireFit(r2 > Math.abs(offset) && r1 > r2, 'Отступ не помещается на конической развёртке.');
    const t1=Math.asin(offset/r1),t2=Math.asin(offset/r2);
    const u1=Math.asin(rightOffset/r1),u2=Math.asin(rightOffset/r2);
    requireFit(right-left+t1+u1>0 && right-left+t2+u2>0 &&
      right-left+Math.max(t1+u1,t2+u2)<2*Math.PI,'Отступ пересекает стык конической развёртки.');
    const outerPoint=coord(r1,-offset),innerPoint=coord(r2,slope+offset);
    return path(role,[
      ['M',...outerPoint(left-t1)],...arc(outerPoint,tangent(r1),left-t1,right+u1),
      ['L',...innerPoint(right+u2)],...arc(innerPoint,tangent(r2),right+u2,left-t2),['Z'],
    ]);
  }
  const designEnd=end-Math.max(seam,0)/outer;
  if (clipOffset!==undefined) return [sector('print',start,designEnd,clipOffset,seam>0?0:clipOffset)];
  const paths = [sector('cut', start, end)];
  if (seam > 0) paths.push(sector('seam', end - seam / outer, end));
  if (bleed) paths.push(sector('bleed', start, end, bleed));
  if (safe) paths.push(sector('safe', start, designEnd, -safe));
  for (const fraction of divisions(gridRows)) {
    const offset = slope * fraction, radius = outer - offset;
    const point = coord(radius, offset);
    paths.push(path('grid', [['M', ...point(start)], ...arc(point, tangent(radius), start, designEnd)]));
  }
  for (const fraction of divisions(gridColumns)) {
    const angle = start + (designEnd - start) * fraction;
    paths.push(line('grid', ...coord(outer, 0)(angle), ...coord(inner, slope)(angle)));
  }
  return paths;
}

export function wrapPrintClip(values, offset=0) {
  const diameter=values.diameter??values.top;
  if (values.diameter || values.top===values.bottom) {
    const core=Math.PI*diameter+Math.min(values.seam,0);
    const right=values.seam>0?core:core+offset;
    return rect('print',-offset,-offset,right+offset,values.h+2*offset).commands;
  }
  return cone(values,offset)[0].commands;
}

function cartonTube({ l, w, h, glue, window = 0, windowHeight = 24 }) {
  const x = [0, l, l + w, l * 2 + w, (l + w) * 2];
  requireFit(glue < Math.min(l, w), 'Клеевой клапан должен быть уже любой панели.');
  const chamfer = Math.min(7, glue / 2, h / 8);
  const paths = [
    poly('cut', [[0, 0], [x[4], 0], [x[4], h], [0, h], [-glue, h - chamfer], [-glue, chamfer]]),
    ...x.slice(0, -1).map(a => line('crease', a, 0, a, h)),
    poly('glue', [[-1, 1], [-glue + 1, chamfer + 0.5], [-glue + 1, h - chamfer - 0.5], [-1, h - 1]]),
  ];
  if (window) {
    requireFit(window + 4 < l && windowHeight + 4 < h, 'Отверстие не помещается в длинной панели.');
    paths.push(rect('cut', (l - window) / 2, (h - windowHeight) / 2, window, windowHeight));
  }
  return paths;
}

function corrugated({ l, w, h, board, heightFactor, glue, slot, angle, flute }) {
  const x = [0, l + board / 2, l + w + board * 1.5, l * 2 + w + board * 2.5, (l + w) * 2 + board * 3];
  const bodyHeight = h + board * heightFactor, flap = (w + board) / 2;
  const halfSlot = slot / 2, shoulder = x[4], fold = shoulder + board / 2;
  const bevel = Math.tan(angle * Math.PI / 180);
  const border = glue * bevel;
  requireFit(x.every((v, i) => !i || v - x[i - 1] > slot), 'Прорезь шире панели.');
  requireFit(glue > board / 2 && glue < Math.min(l, w), 'Проверь ширину соединительного клапана.');
  requireFit(border * 2 < bodyHeight, 'Скосы клапана пересекаются. Уменьши угол или клапан.');
  const points = [[0, 0], [0, -flap]];
  for (const pos of x.slice(1, -1)) points.push([pos - halfSlot, -flap], [pos - halfSlot, 0], [pos + halfSlot, 0], [pos + halfSlot, -flap]);
  points.push([shoulder, -flap], [shoulder, 0], [shoulder + glue, border], [shoulder + glue, bodyHeight - border], [shoulder, bodyHeight], [shoulder, bodyHeight + flap]);
  for (const pos of x.slice(1, -1).reverse()) points.push([pos + halfSlot, bodyHeight + flap], [pos + halfSlot, bodyHeight], [pos - halfSlot, bodyHeight], [pos - halfSlot, bodyHeight + flap]);
  points.push([0, bodyHeight + flap]);
  const paths = [poly('cut', points), ...x.slice(1, -1).map(a => line('crease', a, 0, a, bodyHeight)),
    line('crease', fold, board * bevel / 2, fold, bodyHeight - board * bevel / 2)];
  for (let i = 0; i < 4; i++) {
    const a = x[i] + (i ? halfSlot : 0), b = x[i + 1] - (i < 3 ? halfSlot : 0);
    paths.push(line('crease', a, 0, b, 0), line('crease', a, bodyHeight, b, bodyHeight));
  }
  paths.push(poly('glue', [[fold, board * bevel / 2], [shoulder + glue, border], [shoulder + glue, bodyHeight - border], [fold, bodyHeight - board * bevel / 2]]));
  const cx = x[1] / 2, cy = bodyHeight / 2, size = Math.min(x[1], bodyHeight) / 5;
  if (flute === 1) {
    paths.push(line('guide', cx, cy + size, cx, cy - size), poly('guide', [[cx - size * .2, cy - size * .55], [cx, cy - size], [cx + size * .2, cy - size * .55]], false));
  } else {
    paths.push(line('guide', cx - size, cy, cx + size, cy), poly('guide', [[cx + size * .55, cy - size * .2], [cx + size, cy], [cx + size * .55, cy + size * .2]], false));
  }
  return paths;
}

function bag({ w, h, seam, bottom, sides }) {
  requireFit(bottom < h && seam < w && sides > 0, 'Проверь глубину дна, размер шва и боковины.');
  const x = [0, w, w + sides, w * 2 + sides, (w + sides) * 2], total = x[4];
  return [
    rect('cut', 0, 0, total + seam, h + bottom),
    ...x.slice(1).map(pos => line('crease', pos, 0, pos, h + bottom)),
    line('crease', 0, h, total + seam, h),
    ...[x[1] + sides / 2, x[3] + sides / 2].map(pos => line('crease', pos, 0, pos, h + bottom)),
    rect('glue', total, 0, seam, h + bottom),
  ];
}

function envelope({ w, h, top, side, bottom }) {
  requireFit(top < h && bottom < h && side * 2 < w, 'Клапаны не помещаются на корпусе конверта.');
  const trim = (d, span) => Math.min(d / 2, span / 4);
  const a = trim(top, w), b = trim(side, h), c = trim(bottom, w);
  return [
    poly('cut', [[0, 0], [a, -top], [w - a, -top], [w, 0], [w + side, b], [w + side, h - b], [w, h],
      [w - c, h + bottom], [c, h + bottom], [0, h], [-side, h - b], [-side, b]]),
    rect('crease', 0, 0, w, h),
  ];
}

function sachet({ w, h, seal, separation = 10 }, folded) {
  requireFit(seal * 2 < Math.min(w, h), 'Сварные швы перекрывают полезную область.');
  const paths = [];
  if (folded) {
    paths.push(rect('cut', 0, 0, w, h * 2), line('crease', 0, h, w, h));
    paths.push(rect('seam', 0, 0, w, seal), rect('seam', 0, 2 * h - seal, w, seal));
    for (const x of [0, w - seal]) paths.push(rect('seam', x, seal, seal, h * 2 - seal * 2));
  } else {
    for (const x of [0, w + separation]) {
      paths.push(rect('cut', x, 0, w, h));
      for (const y of [0, h - seal]) paths.push(rect('seam', x, y, w, seal));
      for (const offset of [0, w - seal]) paths.push(rect('seam', x + offset, seal, seal, h - seal * 2));
    }
  }
  return paths;
}

function flowPack({ w, h, depth, seam, end }) {
  requireFit(end < h / 2 && seam < w, 'Торцевые швы или нахлёст перекрывают полезную область.');
  const wrap = 2 * (w + depth), sheet = wrap + seam;
  return [rect('print', 0, 0, sheet, h + 2 * end), rect('seam', 0, 0, sheet, end),
    rect('seam', 0, h + end, sheet, end), rect('seam', wrap, end, seam, h),
    ...[w, w + depth, w * 2 + depth].map(x => line('guide', x, end, x, h + end))];
}

function rigid({ l, w, h, lid, stock, clearance }) {
  requireFit(l > stock * 2 && w > stock * 2, 'Толщина превышает размеры основания.');
  const paths = [];
  const gap = 12;
  function panelSet(x, y, a, b, height) {
    paths.push(rect('cut', x, y, a, b));
    for (let i = 0; i < 2; i++) {
      paths.push(rect('cut', x + i * (a + gap), y + b + gap, a, height));
      paths.push(rect('cut', x + i * (a + gap), y + b + height + 2 * gap, b - stock * 2, height));
    }
  }
  panelSet(0, 0, l, w, h);
  const fit = 2 * (stock + clearance);
  panelSet(0, w + h * 2 + gap * 3, l + fit, w + fit, lid);
  return paths;
}

function grid({ l, w, h, stock, columns, rows, clearance }) {
  const slot = stock + clearance;
  requireFit(l / columns > slot && w / rows > slot, 'Прорези перекрываются. Увеличь размер ячейки.');
  const outline = (base, count, dy, top) => {
    const y = top ? dy : dy + h, depth = top ? h / 2 : -h / 2;
    const points = [[0, y]];
    for (let i = 1; i < count; i++) {
      const x = base * i / count;
      points.push([x - slot / 2, y], [x - slot / 2, y + depth], [x + slot / 2, y + depth], [x + slot / 2, y]);
    }
    const other = top ? y + h : y - h;
    points.push([base, y], [base, other], [0, other]);
    return poly('cut', points);
  };
  return [
    ...Array.from({ length: rows - 1 }, (_, i) => outline(l, columns, i * (h + 8), true)),
    ...Array.from({ length: columns - 1 }, (_, i) => outline(w, rows, (rows - 1 + i) * (h + 8), false)),
  ];
}

function tag({ w, h, hole, inset, radius, bleed, safe }) {
  const paths = labelRect({ w, h, radius, bleed, safe });
  requireFit(hole / 2 < inset && inset + hole / 2 < h && hole < w && inset > radius * 0.5, 'Отверстие пересекает внешний край бирки.');
  paths.push(ellipse('cut', w / 2, inset, hole / 2, hole / 2));
  return paths;
}

const cyl = [n('diameter', 'Наружный диаметр', 75, 4, 600, 'По окружности именно в зоне оформления.'), h(62),
  n('seam', 'Стык', -2, -200, 200, 'Отрицательное значение создаёт зазор, положительное — нахлёст.')];
function standingLabelParams({diameter,labelHeight,labelBottom,bodyHeight,capDiameter,capHeight}) {
  return [
    n('diameter','Диаметр под этикеткой',diameter,12,600,'Снаружи поперёк ровной цилиндрической стенки. Измерь внизу и вверху будущей этикетки.'),
    n('h','Высота этикетки',labelHeight,8,340,'Между нижней и верхней кромками этикетки, вдоль изделия.'),
    n('labelBottom','От дна до этикетки',labelBottom,0,500,'От опорной плоскости тары до нижней кромки этикетки.'),
    n('bodyHeight','Высота прямой стенки',bodyHeight,10,650,'От опорной плоскости до плеча бутылки или нижней границы крышки банки.'),
    { ...cyl[2] },
    n('capDiameter','Диаметр крышки',capDiameter,8,650,'Максимальный внешний диаметр крышки для объёмного просмотра.'),
    n('capHeight','Высота крышки',capHeight,2,100,'От нижней кромки до верха крышки.'),
  ];
}

const bottle = [
  ...standingLabelParams({diameter:65,labelHeight:85,labelBottom:25,bodyHeight:130,capDiameter:30,capHeight:18}),
  n('shoulderHeight','Высота плеча',30,2,300,'От верха прямой стенки до начала цилиндра горла.'),
  n('neckDiameter','Диаметр горла',26,5,500,'Диаметр видимого прямого горла под крышкой.'),
  n('neckHeight','Высота видимого горла',12,0,200,'От верха плеча до нижней кромки крышки.'),
  ...artwork,
];
const jar = [...standingLabelParams({diameter:76,labelHeight:53,labelBottom:10,bodyHeight:75,capDiameter:79,capHeight:14}), ...artwork];

function standingLabel(p) {
  requireFit(p.labelBottom+p.h<=p.bodyHeight,'Верх этикетки выходит за прямую стенку. Уменьши высоту этикетки или отступ от дна.');
  if (p.neckDiameter!==undefined) {
    requireFit(p.neckDiameter<=p.diameter,'Горло шире корпуса. Проверь наружные диаметры.');
    requireFit(p.capDiameter>=p.neckDiameter,'Крышка уже горла. Проверь размеры для предпросмотра.');
  }
  return wrapRect(p);
}

const tapered = [
  { ...n('gridRows', 'Ряды сетки', 4, 1, 40, '1 убирает внутренние дуги.', 1), defaultForSaved: true },
  { ...n('gridColumns', 'Колонки сетки', 6, 1, 40, '1 убирает линии между дугами.', 1), defaultForSaved: true },
  n('top', 'Верхний диаметр', 86, 4, 650, 'Наружный диаметр на верхней границе оформляемой зоны.'),
  n('bottom', 'Нижний диаметр', 66, 3, 650, 'Наружный диаметр на нижней границе этой же зоны.'),
  n('h', 'Высота по оси', 60, 2, 500, 'От верхней плоскости замера до нижней.'),
  n('seam', 'Стык по верхней дуге', -2, -200, 200, 'Отрицательное значение создаёт зазор, положительное — нахлёст.'),
  ...artwork,
];
const corr = [
  n('l', 'Длина внутри', 260, 25, 1000, 'Вдоль длинной стенки собранного ящика.'),
  n('w', 'Ширина внутри', 215, 25, 1000, 'Вдоль короткой стенки собранного ящика.'),
  n('h', 'Высота внутри', 395, 25, 1000, 'От внутренней плоскости дна до крышки.'),
  n('board', 'Толщина картона', 3, 0.1, 15, 'Измерь толщину листа вне линий сгиба. Вес картона вводить не нужно.'),
  n('heightFactor', 'Припуск по высоте', 1, 1, 2, 'Две толщины допустимы для пяти- и семислойного картона.', 1),
  n('slot', 'Ширина просечки', 6, 4, 10, 'По рисунку Б.1 — от 4 до 10 мм.'),
  n('glue', 'Соединительный клапан', 30, 20, 50, 'По рисунку Б.1 — от 20 до 50 мм.'),
  n('angle', 'Угол скоса', 40, 1, 55, 'Угол к нижней линии сгиба, в градусах.'),
  n('flute', 'Направление гофры', 1, 1, 2, 'Вертикально по стенке или горизонтально.', 1),
];
corr[4].choices = [[1, 'Одна толщина'], [2, 'Две толщины']];
corr[7].unit = '°';
corr[8].choices = [[1, 'Вертикально'], [2, 'Горизонтально']];
const radius = n('radius', 'Радиус углов', 4, 0, 250);
const seal = n('seal', 'Ширина сварного шва', 7, 0.5, 100, 'Ширина технологической полосы, измеренная внутрь от края полотна.');
const sleeveParams = [...paperboard, glue, n('window', 'Ширина окна', 0, 0, 500, 'Ноль убирает окно.'), n('windowHeight', 'Высота окна', 24, 1, 400)];

export const templates = [
  { id: 'gost-9142-a', name: 'Четырёхклапанный короб', code: 'ГОСТ 9142-2014 · А', family: 'Гофроупаковка', params: corr,
    source: gostBox, note: 'Расчёт по рисунку Б.1. Стартовые внутренние размеры взяты из ГОСТ 13511-2006, таблица А.1, ящик № 1. Подбор материала и сборка подтверждаются отдельно.', make: corrugated },
  ...corrugatedTemplates,
  { id: 'carton-belly-band', name: 'Картонный рукав или обечайка с клеевым швом', family: 'Складной картон',
    alsoIn: ['Этикетки и обёртки'], aliases: 'Открытый картонный рукав; Картонная обечайка с клеевым швом',
    params: sleeveParams, note: 'Габариты задаются между линиями сгиба. Окно размещается по центру первой длинной панели.', make: cartonTube },
  { id:'gost-33781-b-II-2', name:'Складная пачка с заправными язычками', family:'Складной картон',
    code:'ГОСТ 33781-2016 · II-2', aliases:'Пачка II-2; картонная коробочка с язычками; складная коробка с крышкой и дном',
    source:'https://files.stroyinf.ru/Data2/1/4293751/4293751075.pdf#page=25',
    params:[
      n('l','Длинная стенка',65,24,600,'Между боковыми биговками лицевой стенки.'),
      n('b','Короткая стенка',32,8,340,'Между боковыми биговками торца.'),
      n('h','Высота между биговками',105,25,700,'Между биговкой крышки и биговкой дна.'),
      n('tongue','Длина язычка',12,3,100,'От биговки язычка до его свободного края.'),
      n('glue','Клеевой клапан',0,0,30,'Ноль рассчитывает ширину по ГОСТу. При ручном вводе — 25–30% короткой стенки, до 30 мм.'),
      n('clearance','Зазор у боковых кромок',.6,.1,10,'Небольшой отступ у сгиба, измеряется вдоль края открываемого клапана.'),
      n('radius','Скругление язычка',3,.25,35,'Радиус скругления наружных углов.'),
    ], make:foldingCartonPaths,
    note:'Пачка II-2 по рисунку Б.7. Размеры задаются между биговками. Посадка язычков, толщина картона и направление волокон проверяются на материале тиража.' },
  { id: 'label-rectangle', name: 'Прямоугольная этикетка', family: 'Этикетки и обёртки',
    params: [w(), h(), radius, ...artwork], note: 'Плоский контур для резки и оформления. Вылет и безопасное поле измеряются от реза.', make: labelRect },
  { id: 'label-ellipse', name: 'Круглая или овальная этикетка', family: 'Этикетки и обёртки',
    params: [w(80), h(60)], note: 'Укажи полный размер по каждой оси. При равных размерах получится круг. Вылет и безопасное поле добавляются в редакторе по требованиям типографии.',
    make: ({ w, h }) => [ellipse('cut', w / 2, h / 2, w / 2, h / 2)] },
  { id: 'label-cylinder', name: 'Круговая этикетка или обёртка цилиндра', family: 'Этикетки и обёртки',
    alsoIn: ['Стаканы и тубусы'], supplier: 'ABC Pack',
    aliases: 'Внешняя обёртка картонного тубуса; обёртка тубуса; гильза картонная; картонные гильзы', source: 'https://abcpack-official.ru/tubus/',
    params: [...cyl, ...artwork], note: 'Подходит для круговой этикетки и продольной обёртки тубуса или гильзы. Нахлёст отмечается отдельно. Для спиральной навивки нужен чертёж производства.', make: wrapRect },
  { id:'bottle-wrap', name:'Бутылка · круговая этикетка', family:'Бутылки и банки', alsoIn:['Этикетки и обёртки'],
    aliases:'Цилиндрическая бутылка; флакон; этикетка на бутылке; бутылка с плечом и горлом',
    params:bottle, make:standingLabel,
    note:'Файл содержит этикетку на прямой цилиндрической стенке. Плечо, горло и крышка нужны для примерки в 3D. Посадку на стекле или пластике проверь по отпечатку 1:1.' },
  { id:'jar-wrap', name:'Банка · круговая этикетка', family:'Бутылки и банки', alsoIn:['Этикетки и обёртки'],
    aliases:'Цилиндрическая банка; этикетка на банке; круглая банка с крышкой',
    params:jar, make:standingLabel,
    note:'Файл содержит этикетку на прямой стенке банки. Крышка показана в 3D. Рельеф, сужение корпуса и посадку сверяй на таре.' },
  { id: 'label-cone', name: 'Коническая этикетка или манжета', family: 'Этикетки и обёртки', alsoIn: ['Стаканы и тубусы'],
    params: tapered, note: 'Диаметры измеряются по краям зоны посадки этикетки или манжеты. Для соединения манжеты задай положительный нахлёст. Зазор снизу пропорционален диаметру.', make: cone },
  { id: 'hang-tag', name: 'Подвесная бирка', family: 'Этикетки и обёртки',
    params: [w(48), h(76), radius, n('hole', 'Диаметр отверстия', 4, 0.5, 40), n('inset', 'От края до центра', 7, 1, 70), ...artwork],
    note: 'Отступ меряется от верхней кромки до центра отверстия. Оба контура реза остаются редактируемыми.', make: tag },
  { id: 'cup-artwork', name: 'Печатная область на коническом стакане', family: 'Стаканы и тубусы',
    params: tapered, note: 'Это область оформления на готовом изделии. Измеряй диаметры по границам печати.',
    make: p => cone(p).map(item => item.role === 'cut' ? { ...item, role: 'print' } : item) },
  { id: 'envelope-side', name: 'Конверт с боковыми клапанами', family: 'Бумажные пакеты и конверты',
    params: [w(162), h(114), n('top', 'Верхний клапан', 27, 1, 300), n('side', 'Боковой клапан', 45, 1, 300), n('bottom', 'Нижний клапан', 98, 1, 600)],
    source: gostEnvelope, note: 'Стартовый формат конверта C6 по ГОСТ Р 51506-99. Ширина и высота измеряются между сгибами лицевой панели. Размеры клапанов даны для примера.', make: envelope },
  { id: 'paperbag-gusset', name: 'Пакет с боковыми складками', family: 'Бумажные пакеты и конверты',
    params: [w(175), h(245), n('sides', 'Глубина боковины', 64, 2, 400), n('seam', 'Боковой нахлёст', 12, 1, 100), n('bottom', 'Запас на закрытие дна', 40, 1, 250)],
    note: 'Шаблон полотна с фальцами и зоной подгиба. Способ склейки дна требуется согласовать.', make: bag },
  { id: 'sachet-3', name: 'Саше из одного полотна со сгибом', family: 'Гибкие пакеты',
    params: [w(80), h(115), seal], note: 'Лицо и оборот лежат на одном полотне. Противоположный сгибу шов закрывается после наполнения.',
    make: p => sachet(p, true) },
  { id: 'sachet-4', name: 'Саше из двух полотен с четырьмя швами', family: 'Гибкие пакеты',
    params: [w(80), h(110), seal], note: 'Два отдельных полотна в файле. Четвёртый шов закрывается после наполнения.',
    make: p => sachet(p, false) },
  { id: 'flowpack-lap', name: 'Flow-pack с продольным нахлёстом', family: 'Рулонные плёнки',
    params: [w(65), h(150), n('depth', 'Толщина продукта', 22, 1, 300), n('seam', 'Продольный нахлёст', 8, 1, 100), n('end', 'Торцевой шов', 10, 1, 100)],
    note: 'Расчёт полотна вокруг прямоугольного сечения. Шаг и места швов нужно сверить с машиной.', make: flowPack },
  { id: 'rigid-base-and-lid', name: 'Жёсткая коробка с отдельной крышкой', family: 'Жёсткие коробки',
    params: [...paperboard, n('lid', 'Высота крышки', 30, 2, 300), n('stock', 'Толщина картона', 2, 0.3, 14), n('clearance', 'Зазор крышки на сторону', 1, 0, 20)],
    note: 'Комплект прямоугольных деталей для сборки встык. Размеры дна корпуса измеряются по внешнему контуру.', make: rigid },
  { id: 'partition-grid', name: 'Решётчатая перегородка', family: 'Защита и транспорт',
    params: [...paperboard, n('stock', 'Толщина листа', 2.5, 0.1, 25), n('columns', 'Столбцы', 3, 2, 12, '', 1),
      n('rows', 'Ряды', 2, 2, 12, '', 1), n('clearance', 'Зазор в прорези', 0.3, 0, 15)],
    note: 'Прорези двух направлений совмещаются в середине высоты. Число деталей зависит от числа ячеек.', make: grid },
  ...abcPackTemplates,
];

export function defaultValues(template) {
  return Object.fromEntries(template.params.map(field => [field.key, field.value]));
}

export function calculate(template, input) {
  const values = {};
  for (const field of template.params) {
    const v = input[field.key];
    requireFit(typeof v === 'number' && Number.isFinite(v) && v >= field.min && v <= field.max && (field.step !== 1 || Number.isInteger(v)),
      field.label + ' — допустимо от ' + field.min + ' до ' + field.max + (field.step === 1 ? ', целое число.' : ' ' + (field.unit ?? 'мм') + '.'));
    values[field.key] = v;
  }
  const paths = template.make(values);
  return { title: template.name, paths, area: assertGeometry(paths), note: template.note ?? cutStyleNote };
}
