import { arc, assertGeometry, bounds, ellipse, path, poly, rect, requireFit } from './geometry.mjs';

const unitInMm = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6 };
const svgNS = 'http://www.w3.org/2000/svg';
const identity = [1, 0, 0, 1, 0, 0];
const terms = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[a-z]/gi;
const arity = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };

function dimension(text) {
  const match = /^\s*(\d+(?:\.\d*)?|\.\d+)(mm|cm|in|pt|pc)\s*$/i.exec(text ?? '');
  requireFit(match && +match[1] > 0, 'Укажи физический размер SVG в мм, см, дюймах или пунктах.');
  return +match[1] * unitInMm[match[2].toLowerCase()];
}

function numbers(value) {
  const tokens = value.match(terms) ?? [];
  requireFit(value.replace(terms, '').replace(/[\s,]/g, '') === '' && tokens.every(t => Number.isFinite(Number(t))),
    'В SVG встретилось неподдерживаемое числовое значение.');
  return tokens.map(Number);
}

function multiply(a, b) {
  const [x, y, z, w, u, v] = a, [p, q, r, s, t, k] = b;
  return [x * p + z * q, y * p + w * q, x * r + z * s, y * r + w * s, x * t + z * k + u, y * t + w * k + v];
}

function transforms(text) {
  if (!text) return identity;
  const regex = /([a-z]+)\s*\(([^()]*)\)/gi;
  const tokens = [...text.matchAll(regex)];
  requireFit(text.replace(regex, '').replace(/[\s,]/g, '') === '', 'Неподдерживаемое преобразование SVG.');
  let matrix = identity;
  for (const [, type, inner] of tokens) {
    const v = numbers(inner);
    let next;
    if (type === 'matrix' && v.length === 6) next = v;
    if (type === 'translate' && [1, 2].includes(v.length)) next = [1, 0, 0, 1, v[0], v[1] ?? 0];
    if (type === 'scale' && [1, 2].includes(v.length)) next = [v[0], 0, 0, v[1] ?? v[0], 0, 0];
    if (type === 'rotate' && [1, 3].includes(v.length)) {
      const t = v[0] * Math.PI / 180, a = Math.cos(t), b = Math.sin(t), x = v[1] ?? 0, y = v[2] ?? 0;
      next = [a, b, -b, a, x - a * x + b * y, y - b * x - a * y];
    }
    requireFit(next && next.every(Number.isFinite), 'Преобразование SVG не поддерживается.');
    matrix = multiply(matrix, next);
  }
  return matrix;
}

function endpointsArc(from, to, rx, ry, rotation, large, sweep) {
  requireFit(rx >= 0 && ry >= 0 && [0,1].includes(large) && [0,1].includes(sweep), 'Некорректная дуга в SVG.');
  if (from[0] === to[0] && from[1] === to[1]) return [];
  if (!rx || !ry) return [['L', ...to]];
  const angle = rotation * Math.PI / 180, co = Math.cos(angle), si = Math.sin(angle);
  const dx = (from[0] - to[0]) / 2, dy = (from[1] - to[1]) / 2;
  const x = co * dx + si * dy, y = -si * dx + co * dy;
  const enlarge = (x / rx) ** 2 + (y / ry) ** 2;
  if (enlarge > 1) { rx *= Math.sqrt(enlarge); ry *= Math.sqrt(enlarge); }
  const normalized = (x / rx) ** 2 + (y / ry) ** 2;
  const f = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (1 - normalized) / normalized));
  const xc = f * rx * y / ry, yc = -f * ry * x / rx;
  const cx = co * xc - si * yc + (from[0] + to[0]) / 2, cy = si * xc + co * yc + (from[1] + to[1]) / 2;
  const start = Math.atan2((y - yc) / ry, (x - xc) / rx);
  const end = Math.atan2((-y - yc) / ry, (-x - xc) / rx);
  let length = end - start;
  if (!sweep && length > 0) length -= 2 * Math.PI;
  if (sweep && length < 0) length += 2 * Math.PI;
  const point = t => [cx + co * rx * Math.cos(t) - si * ry * Math.sin(t), cy + si * rx * Math.cos(t) + co * ry * Math.sin(t)];
  const tangent = t => [-co * rx * Math.sin(t) - si * ry * Math.cos(t), -si * rx * Math.sin(t) + co * ry * Math.cos(t)];
  const curves = arc(point, tangent, start, start + length);
  if (curves.length) curves[curves.length - 1].splice(5, 2, ...to);
  return curves;
}

const reflect = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]];
const towards = (a, b) => [a[0] + (b[0] - a[0]) * 2 / 3, a[1] + (b[1] - a[1]) * 2 / 3];

export function parsePath(data) {
  const tokens = data.match(terms) ?? [];
  requireFit(data.replace(terms, '').replace(/[\s,]/g, '') === '' && /^[Mm]$/.test(tokens[0] ?? ''), 'Контур SVG должен начинаться с M.');
  let pos = 0, cmd, at = [0, 0], first = at, previous, cubic, quadratic;
  const result = [];
  while (pos < tokens.length) {
    const token = tokens[pos];
    if (/^[a-z]$/i.test(token)) { cmd = token; pos++; }
    const op = cmd?.toUpperCase();
    if (op === 'Z') { result.push(['Z']); at = first; previous = 'Z'; cmd = undefined; continue; }
    const count = arity[op];
    requireFit(count && pos + count <= tokens.length, 'Команда контура SVG не поддерживается.');
    const args = tokens.slice(pos, pos + count).map(Number);
    requireFit(args.every(Number.isFinite), 'В команде контура SVG не хватает координат.');
    pos += count;
    const relative = cmd !== op;
    const point = i => [args[i] + (relative ? at[0] : 0), args[i + 1] + (relative ? at[1] : 0)];
    let target;
    if (op === 'M') {
      first = target = point(0);
      result.push(['M', ...target]);
      cmd = relative ? 'l' : 'L';
    } else if (['L','H','V'].includes(op)) {
      target = op === 'L' ? point(0) : (op === 'H' ? [args[0] + (relative ? at[0] : 0), at[1]] : [at[0], args[0] + (relative ? at[1] : 0)]);
      result.push(['L', ...target]);
    } else if (op === 'C' || op === 'S') {
      const c1 = op === 'C' ? point(0) : (previous === 'C' || previous === 'S' ? reflect(at, cubic) : at);
      cubic = point(count - 4);
      target = point(count - 2);
      result.push(['C', ...c1, ...cubic, ...target]);
    } else if (op === 'Q' || op === 'T') {
      quadratic = op === 'Q' ? point(0) : (previous === 'Q' || previous === 'T' ? reflect(at, quadratic) : at);
      target = point(count - 2);
      result.push(['C', ...towards(at, quadratic), ...towards(target, quadratic), ...target]);
    } else {
      target = point(5);
      result.push(...endpointsArc(at, target, ...args.slice(0, 5)));
    }
    at = target;
    previous = op;
  }
  return result;
}

const drawingTags = new Set(['path','line','rect','circle','ellipse','polygon','polyline']);
const ignoredTags = new Set(['title','desc','metadata']);
const layerRoles = new Map([
  ['рез', 'cut'], ['контур оформления', 'print'], ['биговка', 'crease'],
  ['клей', 'glue'], ['вылет', 'bleed'], ['сетка по форме', 'grid'],
]);
const knownRoles = new Map(['cut','print','crease','seam','glue','bleed','safe','grid','guide','noPrint','annotation','dimension']
  .map(role => [role.toLowerCase(), role]));
const paintDefaults = { fill: '#000', stroke: 'none', 'fill-opacity': '1', 'stroke-opacity': '1', 'stroke-width': '1', 'fill-rule': 'nonzero' };
const zero = value => /^[-+]?(?:0+(?:\.0*)?|\.0+)(?:%|px|mm|pt)?$/i.test(value);

function painted(color) {
  if (['none', 'transparent'].includes(color) || /^#(?:[\da-f]{3}0|[\da-f]{6}00)$/i.test(color)) return false;
  const alpha = /\/\s*([^/)]+)\)$/.exec(color) ?? /^(?:rgba|hsla)\([^,]+,[^,]+,[^,]+,\s*([^,)]+)\)$/.exec(color);
  return !alpha || !zero(alpha[1].trim());
}

function declaredStyle(style) {
  const mapped = new Map();
  for (const fragment of style.split(';')) {
    const [key, ...value] = fragment.split(':');
    if (value.length) mapped.set(key.trim().toLowerCase(), value.join(':').replace(/\s*!important\s*$/i, '').trim());
  }
  return mapped;
}

function inheritedPaint(el, styles, parent) {
  return Object.fromEntries(Object.keys(paintDefaults).map(key => {
    const value = (styles.get(key) ?? el.getAttribute(key) ?? '').trim().toLowerCase();
    return [key, value === 'initial' ? paintDefaults[key] : (!value || value === 'inherit' || value === 'unset' ? parent[key] : value)];
  }));
}

function shape(el, role) {
  const tag = el.localName;
  function value(key, fallback = '0') {
    const str = el.getAttribute(key) ?? fallback;
    requireFit(/^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?\s*$/.test(str) && Number.isFinite(+str),
      'У фигур внутри SVG должны быть числовые координаты без единиц.');
    return +str;
  }
  if (tag === 'path') return path(role, parsePath(el.getAttribute('d') ?? ''));
  if (tag === 'polygon' || tag === 'polyline') {
    const v = numbers(el.getAttribute('points') ?? '');
    requireFit(v.length >= (tag === 'polygon' ? 6 : 4) && v.length % 2 === 0, 'Недостаточно точек в фигуре SVG.');
    return poly(role, Array.from({ length: v.length / 2 }, (_, i) => v.slice(i * 2, i * 2 + 2)), tag === 'polygon');
  }
  if (tag === 'line') return poly(role, [[value('x1'), value('y1')], [value('x2'), value('y2')]], false);
  if (tag === 'rect') {
    const w = value('width'), h = value('height');
    const rx = value('rx', el.getAttribute('ry') ?? '0'), ry = value('ry', el.getAttribute('rx') ?? '0');
    requireFit(w > 0 && h > 0 && rx === ry && rx >= 0, 'Прямоугольник с разными радиусами преобразуй в контур в редакторе.');
    return rect(role, value('x'), value('y'), w, h, Math.min(rx, w / 2, h / 2));
  }
  const rx = value(tag === 'circle' ? 'r' : 'rx'), ry = value(tag === 'circle' ? 'r' : 'ry');
  requireFit(rx > 0 && ry > 0, 'Эллипс или круг имеет нулевой радиус.');
  return ellipse(role, value('cx'), value('cy'), rx, ry);
}

function drawCommands(commands, transform) {
  const [a, b, c, d, x, y] = transform;
  return commands.map(([type, ...values]) => {
    const points = [];
    for (let i = 0; i < values.length; i += 2) {
      points.push(a * values[i] + c * values[i+1] + x, b * values[i] + d * values[i+1] + y);
    }
    return [type, ...points];
  });
}

export function importSvg(xml, title, unknownRole = 'guide', asset = false) {
  const logo = asset === true, graphic = asset === 'graphic', art = logo || graphic;
  const colorContext = graphic ? document.createElement('canvas').getContext('2d') : null;
  requireFit(xml.length <= 1_000_000 && !/<!\s*(DOCTYPE|ENTITY)/i.test(xml), 'Подойдёт SVG без DTD размером до 1 МБ.');
  const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
  const root = doc.documentElement;
  requireFit(root.localName === 'svg' && root.namespaceURI === svgNS && !doc.querySelector('parsererror'), 'Файл не является корректным SVG.');
  const box = numbers(root.getAttribute('viewBox') ?? '');
  const w = art ? 100 : dimension(root.getAttribute('width'));
  const h = art ? 100 * box[3] / box[2] : dimension(root.getAttribute('height'));
  requireFit(box.length === 4 && box[2] > 0 && box[3] > 0 && Math.abs(w / box[2] - h / box[3]) / (w / box[2]) < 0.00001,
    'Для масштаба 1:1 нужен viewBox с теми же пропорциями, что и физический размер страницы.');
  requireFit(w <= 4900 && h <= 4900, 'Страница SVG больше 4900 мм.');
  const sx = w / box[2], sy = h / box[3], origin = [sx, 0, 0, sy, -sx * box[0], -sy * box[1]];
  const paths = [];
  const styledExport = !art && root.getAttribute('data-razvorot-artwork') === '1';
  let nodes = 0, commandCount = 0;
  function walk(el, parent, role, depth, parentPaint) {
    requireFit(++nodes <= 1500 && depth <= 32, 'В SVG слишком много вложенных объектов.');
    requireFit(el.namespaceURI === svgNS, 'В SVG найден внешний тип элемента.');
    const tag = el.localName;
    if (ignoredTags.has(tag)) return;
    if (styledExport && el.parentElement === root &&
      (tag === 'g' && el.id === 'artwork' || tag === 'defs' && el.id === 'artwork-clips')) return;
    if (tag === 'defs' && el.children.length === 0) return;
    requireFit(tag === 'g' || el === root || drawingTags.has(tag), 'В SVG есть неподдерживаемый элемент: ' + tag + '. Используй плоские кривые без текста, растров и масок.');
    const style = el.getAttribute('style') ?? '', declarations = declaredStyle(style);
    requireFit(!el.hasAttribute('clip-path') && !el.hasAttribute('mask') && !el.hasAttribute('filter') &&
      !/(clip-path|mask|filter)/i.test(style),
      'Удали маски, эффекты и скрытые детали перед импортом.');
    const prop = key => (declarations.get(key) ?? el.getAttribute(key) ?? '').trim().toLowerCase();
    if (prop('display') === 'none' || ['hidden', 'collapse'].includes(prop('visibility')) || zero(prop('opacity'))) return;
    if (graphic) {
      requireFit(!el.hasAttribute('class') && [...declarations.keys()].every(key =>
        Object.hasOwn(paintDefaults, key) || ['display', 'visibility', 'opacity'].includes(key)),
        'Для графики задай заливки прямо в SVG. Удали классы, смешивание и эффекты.');
      requireFit(!prop('opacity') || ['1','100%'].includes(prop('opacity')),
        'Для графики подходят непрозрачные заливки. Убери прозрачность.');
    }
    const paint = inheritedPaint(el, declarations, parentPaint);
    const next = multiply(parent, transforms(el.getAttribute('transform')));
    const id = (el.getAttribute('id') ?? '').toLowerCase();
    const label = el.getAttributeNS('http://www.inkscape.org/namespaces/inkscape', 'label')?.toLowerCase();
    const key = knownRoles.get(id) ?? layerRoles.get(label);
    if (drawingTags.has(tag)) {
      const fill = tag !== 'line' && painted(paint.fill) && !zero(paint['fill-opacity']);
      const stroke = painted(paint.stroke) && !zero(paint['stroke-opacity']) && !zero(paint['stroke-width']);
      if (!fill && !stroke) return;
      if (art) requireFit(fill && !stroke, 'Используй заливки. Преобразуй обводки и текст в контуры перед загрузкой.');
      let color;
      if (graphic) {
        requireFit(['1','100%'].includes(paint['fill-opacity']) && /^(?:#[\da-f]{3,8}|[a-z]+|rgba?\([\d.,%\s/+-]+\))$/i.test(paint.fill)
          && CSS.supports('color', paint.fill), 'Используй сплошные непрозрачные цвета RGB без градиентов.');
        colorContext.fillStyle = '#010203';
        colorContext.fillStyle = paint.fill;
        color = colorContext.fillStyle;
        if (color === '#010203') {
          colorContext.fillStyle = '#fff';
          colorContext.fillStyle = paint.fill;
          color = colorContext.fillStyle;
        }
        requireFit(/^#[\da-f]{6}$/i.test(color) && paint.fill !== 'currentcolor' && paint.fill !== 'inherit',
          'Используй сплошные непрозрачные цвета RGB без градиентов.');
      }
      const item = shape(el, key ?? role);
      const commands = drawCommands(item.commands, next);
      commandCount += commands.length;
      requireFit(commandCount <= 3500, 'В SVG слишком много точек. Сократи число контуров.');
      paths.push(art ? { ...path('guide', commands), evenOdd: paint['fill-rule'] === 'evenodd', ...(graphic ? {color} : {}) }
        : path(item.role, commands));
    } else {
      for (const child of el.children) walk(child, next, key ?? role, depth + 1, paint);
    }
  }
  walk(root, origin, unknownRole === 'cut' ? 'cut' : 'guide', 0, paintDefaults);
  const area = art ? bounds(paths) : assertGeometry(paths);
  if (art) requireFit(area.width > 0 && area.height > 0 && Number.isFinite(area.width) && Number.isFinite(area.height),
    'В SVG нет пригодных векторных контуров.');
  requireFit(area.left >= -0.02 && area.top >= -0.02 && area.right <= w + 0.02 && area.bottom <= h + 0.02,
    'Часть геометрии выходит за страницу. Увеличь страницу SVG до контуров.');
  return { title, paths, area, styledExport, sourcePage: { x: 0, y: 0, width: w, height: h } };
}

export function importLogo(xml) {
  requireFit(xml.length <= 200000, 'Подойдёт SVG-логотип размером до 200 КБ.');
  return importSvg(xml, '', 'guide', true);
}

export function importGraphic(xml) {
  requireFit(xml.length <= 200000, 'Подойдёт SVG с графикой размером до 200 КБ.');
  return importSvg(xml, '', 'guide', 'graphic');
}
