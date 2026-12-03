import { bounds, line, path, requireFit } from './geometry.mjs';

const cubicCircle = .5522847498307936;
const glueBounds = b => [Math.min(30, .25 * b), Math.min(30, .3 * b)];
const move = (x, y) => ['M', x, y];
const to = (x, y) => ['L', x, y];

export function foldingCartonDimensions(values) {
  const { l, b, h, tongue, radius, clearance, glue: specifiedGlue = 0 } = values;
  const [minGlue, maxGlue] = glueBounds(b);
  const automatic = Math.max(minGlue, Math.min(maxGlue, Math.round(.54 * b) / 2));
  const glue = specifiedGlue || automatic;
  const dustDepth = .8 * b;
  requireFit(glue >= minGlue - 1e-8 && glue <= maxGlue + 1e-8,
    'Для клеевого клапана укажи 25–30% ширины пачки, максимум 30 мм, или выбери автоматический расчёт.');
  requireFit(l > 2 * dustDepth + 2 * clearance, 'Увеличь длинную стенку: боковые клапаны должны закрываться без нахлёста.');
  requireFit(2 * tongue + clearance < h, 'Укороти язычок или увеличь высоту: верхний и нижний язычки пересекаются.');
  requireFit(clearance > 0 && radius > 0 && radius <= tongue &&
    2 * radius < l - 2 * clearance && radius < Math.min(dustDepth, b - 2 * clearance),
    'Уменьши зазор или радиус: клапан или язычок не помещается между биговками.');
  const edges = [0, l, l + b, 2 * l + b, 2 * (l + b)];
  return { edges, wallTop: 0, wallBottom: h, lidDepth: b, dustDepth, tongue, glue, clearance, radius,
    width: edges[4] + glue, height: h + 2 * (b + tongue), glueBevel: Math.min(glue / 2, h / 8) };
}

// Возврат от левого края сгиба к правому через закруглённые углы наружного края.
function flapRidge(x, w, depth, rLeft, rRight) {
  const right = x + w;
  const ridge = [move(x, 0), to(x, -depth + rLeft)];
  if (rLeft) ridge.push(['C', x, -depth + rLeft * (1 - cubicCircle),
    x + rLeft * (1 - cubicCircle), -depth, x + rLeft, -depth]);
  ridge.push(to(right - rRight, -depth));
  if (rRight) ridge.push(['C', right - rRight * (1 - cubicCircle), -depth,
    right, -depth + rRight * (1 - cubicCircle), right, -depth + rRight]);
  ridge.push(to(right, 0));
  return ridge;
}

function reverseRidge(ridge) {
  const reversed = [];
  for (let i = ridge.length - 1; i; i--) {
    const [type, ...at] = ridge[i];
    const end = ridge[i - 1].slice(-2);
    reversed.push(type === 'C' ? ['C', ...at.slice(2, 4), ...at.slice(0, 2), ...end] : to(...end));
  }
  return reversed;
}

function yTransform([type, ...points], offset, direction) {
  return [type, ...points.map((value, i) => i % 2 ? offset + direction * value : value)];
}

function upperFlaps(d) {
  const { edges, clearance: c, radius: r, lidDepth: b, dustDepth, tongue } = d;
  return [
    flapRidge(c, edges[1] - 2 * c, b + tongue, r, r),
    flapRidge(edges[1] + c, b - 2 * c, dustDepth, 0, r),
    flapRidge(edges[3] + c, b - 2 * c, dustDepth, r, 0),
  ];
}

export function foldingCartonPaths(values) {
  const d = foldingCartonDimensions(values);
  const { edges, wallBottom: h, lidDepth: b, glue, glueBevel, clearance: c } = d;
  const right = edges[4];
  const capOutline = [move(0, 0), ...upperFlaps(d).flatMap(ridge =>
    [to(...ridge[0].slice(1)), ...ridge.slice(1)]), to(right, 0)];
  const bottomOutline = reverseRidge(capOutline).map(command => yTransform(command, h, -1));
  const cut = path('cut', [...capOutline, to(right, h), ...bottomOutline,
    to(-glue, h - glueBevel), to(-glue, glueBevel), ['Z']]);
  const walls = edges.slice(0, -1).map(x => line('crease', x, 0, x, h));
  const flaps = [0, 1, 3].flatMap(i => [0, h].map(y => line('crease', edges[i] + c, y, edges[i + 1] - c, y)));
  const tongues = [line('crease', c, -b, values.l - c, -b), line('crease', c, h + b, values.l - c, h + b)];
  const glueArea = path('glue', [move(0, 0), to(0, h), to(-glue, h - glueBevel), to(-glue, glueBevel), ['Z']]);
  return [cut, ...walls, ...flaps, ...tongues, glueArea];
}

const pose = (step, x, y, z = 0, rotation = {}) => ({ step, x, y, z, ...rotation });
const texture = (left, top, width, height) => ({ left, top, width, height });
const tints = ['#e7d8bb', '#c5b391', '#ddcdad', '#b9a883'];

function mask(ridge, hingeY, boxTop, left, direction) {
  const commands = ridge.map(at => yTransform(at, hingeY, direction));
  return `path('${commands.map(([type, ...coords]) => [type, ...coords.map((value, i) =>
    Number((value - (i % 2 ? boxTop : left)).toFixed(6)))].join(' ')).join(' ')} Z')`;
}

export function foldingCartonAssembly(values, geometry) {
  const d = foldingCartonDimensions(values);
  const { l, b, h } = values;
  const { edges, dustDepth, tongue, glue, clearance: c, radius: r, glueBevel } = d;
  const cut = bounds(geometry.paths.filter(item => item.role === 'cut'));
  const widths = [l, b, l, b];
  const panels = widths.map((w, index) => {
    const name = `стенка-${index}`;
    const initial = index ? pose(0, widths[index - 1], 0) : pose(0, -l / 2, -h / 2);
    return { id: name, ...(index ? { parent: `стенка-${index - 1}` } : {}), w, h, tint: tints[index],
      texture: texture(edges[index], 0, w, h), poses: index ? [initial, pose(1, initial.x, 0, 0, { ry: 90 })] : [initial] };
  });
  const seam = [move(-glue, glueBevel), to(0, 0), to(0, h), to(-glue, h - glueBevel)];
  panels.push({ id: 'клеевой-клапан', parent: 'стенка-0', w: glue, h, offsetX: -glue,
    tint: '#b3a17d', clip: mask(seam, 0, 0, -glue, 1), texture: texture(-glue, 0, glue, h),
    poses: [pose(0, 0, 0), pose(2, .15, 0, 0, { ry: -90 })] });

  for (const isTop of [true, false]) {
    const end = isTop ? 'крышка' : 'дно';
    const y = isTop ? 0 : h, angle = isTop ? 90 : -90;
    const sign = isTop ? -1 : 1;
    const lidTop = isTop ? y - b : y;
    const lidWidth = l - 2 * c;
    panels.push({ id: end, parent: 'стенка-0', w: lidWidth, h: b, offsetY: isTop ? -b : 0, tint: tints[0],
      texture: texture(c, lidTop, lidWidth, b), poses: [pose(0, c, y), pose(5, c, y + sign * .25, 0, { rx: angle })] });
    const fold = y + sign * b;
    const lipTop = isTop ? fold - tongue : fold;
    const lip = flapRidge(c, lidWidth, tongue, r, r);
    panels.push({ id: `язычок-${end}`, parent: end, w: lidWidth, h: tongue, offsetY: isTop ? -tongue : 0,
      tint: tints[2], texture: texture(c, lipTop, lidWidth, tongue), clip: mask(lip, fold, lipTop, c, isTop ? 1 : -1),
      poses: [pose(0, 0, sign * b), pose(4, 0, sign * b, -.15, { rx: angle })] });
    for (const i of [1, 3]) {
      const w = b - 2 * c, start = edges[i] + c;
      const flapTop = isTop ? y - dustDepth : y;
      const ridge = flapRidge(start, w, dustDepth, i === 3 ? r : 0, i === 1 ? r : 0);
      panels.push({ id: `противопылевой-${end}-${i}`, parent: `стенка-${i}`, w, h: dustDepth,
        offsetY: isTop ? -dustDepth : 0, tint: tints[i], texture: texture(start, flapTop, w, dustDepth),
        clip: mask(ridge, y, flapTop, start, isTop ? 1 : -1),
        poses: [pose(0, c, y), pose(3, c, y, 0, { rx: angle })] });
    }
  }
  return { grade: 'folding',
    note: 'Сгибы соответствуют развёртке. Толщину картона, заправку язычков и удержание крышки проверь на пробном вырезе.',
    steps: ['Развёртка', 'Сложить стенки', 'Подогнуть клеевой клапан', 'Подогнуть боковые клапаны',
      'Согнуть язычки', 'Закрыть крышку и дно'],
    panels, flatSpan: Math.max(cut.width, cut.height), closedSpan: Math.max(l, b, h), closedCenterZ: -b / 2,
    flatCenterX: (cut.left + cut.right - l) / 2,
  };
}
