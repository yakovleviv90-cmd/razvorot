import { bounds, rect } from './geometry.mjs';
import { foldingCartonAssembly } from './folding-carton.mjs';

const radians = Math.PI / 180;
const palette = ['#d7c6a9', '#c3ae8b', '#d2bd9b', '#bca782'];
const pose = (step, x, y, z = 0, rotation = {}) => ({ step, x, y, z, ...rotation });
const texture = (left, top, width, height) => ({ left, top, width, height });
const cutPaths = geometry => geometry.paths.filter(item => item.role === 'cut' || item.role === 'print');

function outlineClip(paths, left, top) {
  const segments = paths.flatMap(path => path.commands.map(([command, ...coords]) =>
    [command, ...coords.map((value, i) => Number((value - (i % 2 ? top : left)).toFixed(6)))].join(' ')));
  return `path(evenodd, '${segments.join(' ')}')`;
}

function polygon(points) {
  return `polygon(${points.map(([x, y]) => `${x}% ${y}%`).join(', ')})`;
}

function sheetPanels(paths, area, end) {
  const panel = (id, shapes, a) => ({
    id, w: a.width, h: a.height,
    texture: texture(a.left, a.top, a.width, a.height), clip: outlineClip(shapes, a.left, a.top),
    poses: [pose(0, a.left - area.left - area.width / 2, a.top - area.top - area.height / 2)],
    ...(end === undefined ? {} : { visibleUntil: end }),
  });
  const panels = [];
  for (let i = 0; i < paths.length; i++) {
    const current = paths[i];
    const a = bounds([current]);
    // The tag and the sleeve contain nested subpaths. Include them in a mask, as opposed to drawing them as solid parts.
    const holes = [];
    while (i + 1 < paths.length) {
      const b = bounds([paths[i + 1]]);
      if (!(b.left > a.left && b.top > a.top && b.right < a.right && b.bottom < a.bottom)) break;
      holes.push(paths[++i]);
    }
    panels.push(panel(`лист-${panels.length}`, [current, ...holes], a));
  }
  return panels;
}

function sheetModel(paths) {
  const area = bounds(paths);
  const span = Math.max(area.width, area.height);
  return { grade: 'flat', note: 'Деталь остаётся плоской после изготовления.', steps: ['Развёртка'],
    flatSpan: span, closedSpan: span, panels: sheetPanels(paths, area) };
}

// Короб замыкается цепочкой шарниров. Новая стенка поворачивается вокруг левой кромки
// вместе со всеми следующими стенками; лицевая стенка остаётся неподвижна.
function hingedStrip(paths, creases, { sleeve = false, openBottom = false, sliver = 0, visualLayer = 0.24 } = {}) {
  const outline = paths[0];
  const area = bounds([outline]);
  const vertices = outline.commands.filter(([command]) => command !== 'Z').map(([, x, y]) => [x, y]);
  const straight = creases.filter(path => path.commands.length === 2);
  const vertical = straight.filter(({ commands: [[, x], [, x2]] }) => x === x2)
    .sort((a, b) => a.commands[0][1] - b.commands[0][1]);
  const horizontal = straight.filter(({ commands: [[, , y], [, , y2]] }) => y === y2);
  const [, , y] = vertical[1].commands[0], [, , bottom] = vertical[1].commands[1];
  const height = bottom - y;
  const left = sleeve ? vertical[0].commands[0][1] : area.left;
  const edges = sleeve ? [...vertical.map(p => p.commands[0][1]), area.right] :
    [left, ...vertical.map(p => p.commands[0][1])];
  const widths = edges.slice(1).map((right, i) => right - edges[i]);
  const steps = ['Развёртка', 'Сложить стенки', 'Подогнуть соединительный клапан'];
  if (!sleeve && !openBottom) steps.push('Подогнуть торцевые клапаны дна', 'Закрыть дно');
  if (!sleeve) steps.push('Подогнуть торцевые клапаны крышки', 'Закрыть крышку');
  const topStep = steps.length - 2;
  const panels = widths.map((w, index) => {
    const x = edges[index];
    const h = height;
    const wall = { id: `стенка-${index}`, w, h, texture: texture(x, y, w, h), tint: palette[index] };
    if (index) {
      wall.parent = `стенка-${index - 1}`;
      wall.poses = [pose(0, widths[index - 1], 0), pose(1, widths[index - 1], 0, 0, { ry: 90 })];
    } else {
      wall.poses = [pose(0, -w / 2, -h / 2)];
      if (sleeve && paths[1]) wall.clip = outlineClip([rect('cut', x, y, w, h), paths[1]], x, y);
    }
    if (index === 3 && sliver) {
      const d = 100 * sliver / w;
      const bevel = vertices.find(([vx]) => vx === area.right)?.[1] - y;
      const e = bevel * sliver / (area.right - x + sliver) / h * 100;
      wall.clip = polygon([[0, 0], [100 - d, 0], [100, e], [100, 100 - e], [100 - d, 100], [0, 100]]);
    }
    return wall;
  });
  const seamX = sleeve ? edges[0] : edges[4];
  const seamWidth = sleeve ? seamX - area.left : area.right - seamX;
  const tip = vertices.filter(([x]) => x === (sleeve ? area.left : area.right)).map(([, y2]) => y2);
  const taper = 100 * (Math.min(...tip) - y) / height;
  const start = sleeve ? 0 : (100 * (vertical.at(-1).commands[0][2] - y) / height);
  if (seamWidth > 0) {
    const x = sleeve ? 0 : widths[3];
    panels.push({
      id: 'клеевой-клапан', parent: sleeve ? 'стенка-0' : 'стенка-3', w: seamWidth, h: height,
      offsetX: sleeve ? -seamWidth : 0, tint: '#aa9373',
      clip: sleeve ? polygon([[0, taper], [100, 0], [100, 100], [0, 100 - taper]]) :
        polygon([[0, start], [100, taper], [100, 100 - taper], [0, 100 - start]]),
      texture: texture(sleeve ? area.left : seamX, y, seamWidth, height),
      poses: [pose(0, x, 0), pose(2, x + (sleeve ? visualLayer : -visualLayer), 0, 0, { ry: sleeve ? -90 : 90 })],
    });
  }

  for (let index = 0; index < widths.length; index++) {
    const x = edges[index];
    const w = widths[index];
    for (const [upper, hingeY, stage] of [[true, y, topStep], [false, bottom, 3]]) {
      const edge = horizontal.find(({ commands: [[, a, b], [, c]] }) =>
        b === hingeY && a >= x - 1e-8 && c <= x + w + 1e-8);
      if (!edge) continue;
      const [[, a], [, b]] = edge.commands;
      const extremes = vertices.filter(([vx, vy]) => vx >= a - 1e-8 && vx <= b + 1e-8 && (upper ? vy < y : vy > bottom));
      const d = upper ? y - Math.min(...extremes.map(([, vy]) => vy)) : Math.max(...extremes.map(([, vy]) => vy)) - bottom;
      const short = index % 2 === 1;
      const step = stage + (short ? 0 : 1);
      const fy = upper ? 0 : height;
      const angle = upper ? 90 : -90;
      const lift = (upper ? -1 : 1) * visualLayer * ((index >= 2 ? 2 : 1) + (short ? 0 : 2));
      panels.push({
        id: `${upper ? 'верх' : 'дно'}-${index}`, parent: `стенка-${index}`,
        w: b - a, h: d, offsetY: upper ? -d : 0, tint: palette[(index + 2) % 4],
        texture: texture(a, upper ? y - d : bottom, b - a, d),
        poses: [pose(0, a - x, fy), pose(step, a - x, fy + lift, 0, { rx: angle })],
      });
    }
  }
  const worldLeft = -widths[0] / 2 - (left - area.left);
  const worldTop = -height / 2 + area.top - y;
  return { grade: 'folding',
    note: sleeve ? 'Сгибы идут по чертежу. Приклейку клапана и посадку проверь на образце.' :
      'Сгибы идут по чертежу. Толщина и нахлёст показаны условно, посадку клапанов проверь на образце.',
    steps, panels, flatSpan: Math.max(area.width, area.height), closedSpan: Math.max(...widths, height),
    flatCenterX: worldLeft + area.width / 2, flatCenterY: worldTop + area.height / 2, closedCenterZ: -widths[1] / 2 };
}

function volumeModel(paths, span, centerZ, note, closed, label = 'Вид после сборки') {
  const area = bounds(paths);
  return { grade: 'shape', note, steps: ['Развёртка', label], flatSpan: Math.max(area.width, area.height),
    closedSpan: span, closedCenterZ: centerZ,
    panels: [...sheetPanels(paths, area, 0), ...closed.map(panel => ({ ...panel, visibleFrom: 1 }))] };
}

function solid(w, h, d, sources = {}, { openTop = false, window, backInverted = false } = {}) {
  const a = -w / 2, b = -h / 2;
  const panel = (id, w, h, x, y, z, tint, rotation = {}) => ({ id, w, h, tint,
    texture: sources[id], poses: [pose(0, x, y, z, rotation)] });
  const result = [
    panel('лицо', w, h, a, b, 0, palette[0]),
    panel('правый-бок', d, h, -a, b, 0, palette[1], { ry: 90 }),
    panel('оборот', w, h, backInverted ? a : -a, backInverted ? -b : b, -d, palette[2], backInverted ? { rx: 180 } : { ry: 180 }),
    panel('левый-бок', d, h, a, b, -d, palette[3], { ry: -90 }),
    panel('дно', w, d, a, -b, 0, palette[1], { rx: -90 }),
  ];
  if (!openTop) result.push(panel('верх', w, d, a, b, -d, palette[1], { rx: 90 }));
  if (window) {
    result[0].clip = outlineClip([rect('cut', 0, 0, w, h), window], 0, 0);
    result.push({ ...panel('прозрачное-окно', bounds([window]).width, bounds([window]).height,
      a + bounds([window]).left, b + bounds([window]).top, -.05, 'rgba(230,239,237,.28)'), clip: outlineClip([window],
        bounds([window]).left, bounds([window]).top) });
  }
  return result;
}

function sourceRect(path) {
  const a = bounds([path]);
  return texture(a.left, a.top, a.width, a.height);
}

function standingPouch(p, paths) {
  const { w, h, d, seal, zip, windowX, windowY, windowW, windowH } = p;
  const halfWidth = w / 2, top = -h / 2;
  const topDepth = d * .13, inset = (d - topDepth) / 2;
  const sheetHeight = Math.hypot(h, inset);
  const tilt = Math.atan2(inset, h) / radians;
  const v = y => y * sheetHeight / h;
  const [frontSource, backSource, bottomSource] = paths.map(sourceRect);
  const window = windowW ? rect('cut', windowX, v(windowY), windowW, v(windowH)) : undefined;
  const frontClip = window ? outlineClip([rect('cut', 0, 0, w, sheetHeight), window], 0, 0) : undefined;
  const sideInset = 100 * inset / d;
  const sideClip = polygon([[sideInset, 0], [100 - sideInset, 0], [100, 100], [0, 100]]);
  const panels = [
    { id: 'лицо', w, h: sheetHeight, tint: palette[0], texture: frontSource, clip: frontClip,
      poses: [pose(0, -halfWidth, top, -inset, { rx: tilt })] },
    { id: 'оборот', w, h: sheetHeight, tint: palette[2], texture: backSource,
      poses: [pose(0, halfWidth, top, -d + inset, { rx: -tilt, ry: 180 })] },
    { id: 'правый-бок', w: d, h, tint: palette[1], clip: sideClip,
      poses: [pose(0, halfWidth, top, 0, { ry: 90 })] },
    { id: 'левый-бок', w: d, h, tint: palette[3], clip: sideClip,
      poses: [pose(0, -halfWidth, top, -d, { ry: -90 })] },
    { id: 'дно', w, h: d, tint: palette[1], texture: bottomSource,
      poses: [pose(0, -halfWidth, h / 2, 0, { rx: -90 })] },
    { id: 'верхний-шов', w, h: topDepth, tint: palette[1],
      poses: [pose(0, -halfWidth, top, -d + inset, { rx: 90 })] },
  ];
  if (window) {
    panels.push({ id: 'прозрачное-окно', parent: 'лицо', w: windowW, h: v(windowH),
      tint: 'rgba(230,239,237,.28)', poses: [pose(0, windowX, v(windowY), -.05)] });
  }
  if (zip) {
    for (const parent of ['лицо', 'оборот']) {
      panels.push({ id: `застёжка-${parent}`, parent, w: w - 2 * seal, h: Math.min(1, seal / 2),
        tint: 'rgba(110,94,70,.36)', poses: [pose(0, seal, v(zip), .12)] });
    }
  }
  return volumeModel(paths, Math.max(w, h, d), -d / 2, window
    ? 'Условная форма стоящего пакета с прозрачным окном. Фальцы, сварку и форму после наполнения проверь на образце.'
    : 'Условная форма стоящего пакета. Фальцы, сварку и форму после наполнения проверь на образце.', panels);
}

function flexible(id, p, paths, geometry) {
  let { w, h, d } = p;
  const source = paths.map(sourceRect);
  let sources, window, backInverted = false;
  switch (id) {
    case 'flowpack-lap':
      d = p.depth;
      sources = { 'лицо': texture(0, p.end, w, h), 'оборот': texture(w + d, p.end, w, h),
        'правый-бок': texture(w, p.end, d, h), 'левый-бок': texture(2 * w + d, p.end, d, h) };
      backInverted = true;
      break;
    case 'sachet-3':
      d = Math.min(w, h) / 15;
      sources = { 'лицо': texture(0, 0, w, h), 'оборот': texture(0, h, w, h) };
      backInverted = true;
      break;
    case 'sachet-4':
      d = Math.min(w, h) / 15;
      sources = { 'лицо': source[0], 'оборот': source[1] };
      break;
    case 'paperbag-gusset':
      d = p.sides;
      sources = { 'лицо': texture(0, 0, w, h), 'оборот': texture(w + d, 0, w, h),
        'правый-бок': texture(w, 0, d, h), 'левый-бок': texture(2 * w + d, 0, d, h) };
      break;
    case 'abc-center':
      sources = { 'лицо': texture(p.seal + w / 2 + d, 0, w, h),
        'левый-бок': texture(p.seal + w / 2, 0, d, h), 'правый-бок': texture(p.seal + 1.5 * w + d, 0, d, h) };
      break;
    case 'abc-stabilo':
      sources = { 'лицо': source[0], 'левый-бок': source[1], 'оборот': source[2], 'правый-бок': source[3] };
      break;
    case 'abc-quad':
      sources = { 'лицо': source[0], 'оборот': source[1], 'левый-бок': source[2], 'правый-бок': source[3], 'дно': source[4] };
      break;
    default:
      sources = { 'лицо': source[0], 'оборот': source[1], 'дно': source[2] };
      if (id === 'abc-handle') window = geometry.paths.find(path => path.role === 'noPrint');
  }
  const note = id === 'abc-handle' ? 'Показан условный объём. Видна зона ручки, контур вырубки уточни по чертежу.' :
    id === 'abc-center' ? 'Показан условный объём. Задний шов объединяет два края полотна, оформление оборота смотри на развёртке.' :
    'Показан примерный объём в раскрытом виде. Форму мягкого материала, фальцы и швы уточни на образце.';
  return volumeModel(paths, Math.max(w, h, d), -d / 2, note,
    solid(w, h, d, sources, { openTop: id === 'paperbag-gusset', window, backInverted }));
}

function constructedBox(id, p, paths) {
  const nominal = p.b ?? p.w;
  let w = p.l, d = nominal, h = p.h;
  let sources = {};
  if (id === 'rigid-base-and-lid') {
    const fit = 2 * (p.stock + p.clearance);
    const lid = sourceRect(paths[5]);
    const walls = solid(w, h, d, { 'лицо': sourceRect(paths[1]), 'оборот': sourceRect(paths[3]), 'дно': sourceRect(paths[0]) },
      { openTop: true });
    const caps = solid(w + fit, p.lid, d + fit, { 'верх': lid, 'лицо': sourceRect(paths[6]), 'оборот': sourceRect(paths[8]) })
      .filter(panel => panel.id !== 'дно')
      .map(panel => ({ ...panel, id: `крышка-${panel.id}`, poses: panel.poses.map(at =>
        ({ ...at, y: at.y - (h + p.lid) / 2 + Math.min(h, p.lid) * .85, z: at.z + fit / 2 })) }));
    return volumeModel(paths, Math.max(w + fit, d + fit, h + p.lid), -d / 2,
      'Показаны корпус и крышка. Толщина прямоугольных деталей, склейка и посадка показаны условно.', [...walls, ...caps]);
  }
  const a = bounds([paths[0]]);
  if (id.endsWith('-Ж')) {
    const fit = 2 * (p.stock + p.clearance);
    w += fit;
    d += fit;
    sources = { 'лицо': texture(a.left, a.top + d / 2, w, h), 'оборот': texture(a.left + w + d, a.top + d / 2, w, h),
      'левый-бок': texture(a.left + 2 * w + d, a.top + d / 2, d, h),
      'правый-бок': texture(a.left + w, a.top + d / 2, d, h) };
  }
  if (id.endsWith('-1.1') || id.endsWith('-1.3')) {
    const fit = 2 * (p.stock + p.clearance);
    const lid = bounds([paths[1]]);
    const inset = p.lidHeight + (p.lidReturn ?? 0);
    if (id.endsWith('-1.3')) {
      sources = { 'верх': texture(lid.left + inset, lid.top + inset, w + fit, d + fit),
        'лицо': texture(a.left + d, a.top + p.flap, w, h),
        'оборот': texture(a.left + 2 * d + w, a.top + p.flap, w, h) };
    }
    w += fit;
    d += fit;
  }
  return volumeModel(paths, Math.max(w, h, d), -d / 2,
    'Показан условный наружный объём. Раскладка деталей видна на развёртке. Замки, посадку и порядок сборки проверь на образце.',
    solid(w, h, d, sources));
}

function partition(p, paths) {
  const { l, w, h, rows, columns } = p;
  const closed = paths.map((path, i) => {
    const a = bounds([path]);
    const across = i < rows - 1;
    const x = across ? -l / 2 : l * ((i - rows + 2) / columns - .5);
    const z = across ? -w * (i + 1) / rows : 0;
    return { id: `перегородка-${i}`, w: a.width, h, tint: palette[across ? 0 : 1],
      clip: outlineClip([path], a.left, a.top), poses: [pose(0, x, -h / 2, z, { ry: across ? 0 : 90 })] };
  });
  return volumeModel(paths, Math.max(l, w, h), -w / 2,
    'Перегородки соединяются прорезями до середины высоты. Толщина листа показана условно.', closed);
}

function coneFacetTexture(angle, halfAngle, radius, slant, width, height) {
  const corner = (r, offset, t) => [r * Math.sin(t), offset + 2 * r * Math.sin(t / 2) ** 2];
  const upper = [angle - halfAngle, angle + halfAngle].map(t => corner(radius, 0, t));
  const lower = [angle - halfAngle, angle + halfAngle].map(t => corner(radius - slant, slant, t));
  const corners = [...upper, ...lower];
  const left = Math.min(...corners.map(([x]) => x)), right = Math.max(...corners.map(([x]) => x));
  const top = Math.min(...corners.map(([, y]) => y)), bottom = Math.max(...corners.map(([, y]) => y));
  const [x0, y0] = upper[0];
  const scaleX = width / (2 * radius * Math.sin(halfAngle));
  const scaleY = height / (slant * Math.cos(halfAngle));
  const a = scaleX * Math.cos(angle), c = scaleX * Math.sin(angle);
  const b = -scaleY * Math.sin(angle), d = scaleY * Math.cos(angle);
  // Upper and lower chords are parallel. Both endpoints of each chord land on the facet corners.
  const matrix = [a, b, c, d, -a * x0 - c * y0, -b * x0 - d * y0];
  return { ...texture(left, top, right - left, bottom - top), matrix };
}

function tiltedFacetRotation(angle, pitch) {
  return {
    rx: Math.atan2(Math.sin(pitch), Math.cos(angle) * Math.cos(pitch)) / radians,
    ry: Math.asin(Math.sin(angle) * Math.cos(pitch)) / radians,
    rz: Math.atan2(-Math.sin(angle) * Math.sin(pitch), Math.cos(angle)) / radians,
  };
}
function revolution(p, paths) {
  const top = (p.diameter ?? p.top) / 2, bottom = (p.diameter ?? p.bottom) / 2;
  const { h, seam } = p;
  const sweep = 2 * Math.PI + Math.min(0, seam) / top;
  const facets = 36;
  const step = sweep / facets;
  const topWidth = 2 * top * Math.sin(step / 2);
  const bottomWidth = 2 * bottom * Math.sin(step / 2);
  const taper = (top - bottom) * Math.cos(step / 2);
  const slope = Math.hypot(h, taper);
  const trim = 100 * (1 - bottomWidth / topWidth) / 2;
  const developedSlope = Math.hypot(h, top - bottom);
  const developedRadius = top === bottom ? Infinity : top * developedSlope / (top - bottom);
  const originalHalfSweep = (2 * Math.PI * top + seam) / developedRadius / 2;
  const pitch = -Math.atan2(taper, h);
  const closed = Array.from({ length: facets }, (_, i) => {
    const a = (i + .5 - facets / 2) * step;

    const x = top * Math.cos(step / 2) * Math.sin(a);
    const z = top * Math.cos(step / 2) * Math.cos(a);
    const span = top * step;
    const sourceAngle = -originalHalfSweep + span * (i + .5) / developedRadius;
    const source = trim
      ? coneFacetTexture(sourceAngle, span / developedRadius / 2, developedRadius, developedSlope, topWidth, slope)
      : texture(i * span, 0, span, h);
    // Волокно грани наклоняется радиально. Порядок CSS-преобразований — X, Y, Z.
    const rotation = trim ? tiltedFacetRotation(a, pitch) : { ry: a / radians };
    return { id: `грань-${i}`, w: topWidth, h: slope, offsetX: -topWidth / 2, tint: palette[0], round: true,
      clip: trim ? polygon([[0, 0], [100, 0], [100 - trim, 100], [trim, 100]]) : undefined,
      texture: source, poses: [pose(0, x, -h / 2, z, rotation)] };
  });
  return volumeModel(paths, Math.max(2 * top, h), 0,
    top === bottom ? 'Этикетка оборачивается вокруг цилиндра по заданному диаметру. Нахлёст скрыт под поверхностью.' :
      'Показаны стенка и стык конической обёртки. Кривизна передана гранями, посадку оформления проверь на образце.',
    closed, 'Вид на изделии');
}

function containerPreview(id, p, paths) {
  const { diameter, h, seam, bodyHeight, labelBottom, capDiameter, capHeight } = p;
  const bottle = id === 'bottle-wrap';
  const shoulder = bottle ? p.shoulderHeight : 0;
  const neck = bottle ? p.neckHeight : 0;
  const radius = diameter / 2, neckRadius = bottle ? p.neckDiameter / 2 : radius;
  const capRadius = capDiameter / 2;
  const total = bodyHeight + shoulder + neck + capHeight;
  const ground = total / 2, coverTop = -ground, bodyTop = ground - bodyHeight;
  const count = 36;
  const sweep = 2 * Math.PI + Math.min(seam, 0) / radius;
  const step = sweep / count;
  const gap = 2 * Math.PI - sweep;

  function divide(start, angle, count) {
    return Array.from({ length: count }, (_, i) => ({
      angle: start + (i + .5) * angle / count, half: angle / count / 2,
    }));
  }
  const labelAngles = divide(-sweep / 2, sweep, count);
  const uncovered = gap > 0 ? divide(sweep / 2, gap, Math.ceil(gap / (2 * Math.PI / count))) : [];
  const allAngles = [...labelAngles, ...uncovered];
  const bodyTint = bottle ? '#aec9ce' : '#afc1ad';
  const lidTint = '#738087';

  function shell(name, top, bottom, height, y, tint, angles) {
    return angles.map(({ angle, half }, i) => {
      const topWidth = 2 * top * Math.sin(half), bottomWidth = 2 * bottom * Math.sin(half);
      const width = Math.max(topWidth, bottomWidth);
      const dx = (top - bottom) * Math.cos(half);
      const x = top * Math.cos(half) * Math.sin(angle), z = top * Math.cos(half) * Math.cos(angle);
      const pitch = -Math.atan2(dx, height);
      const rotation = dx ? tiltedFacetRotation(angle, pitch) : { ry: angle / radians };
      const a = 50 * (1 - topWidth / width), b = 50 * (1 - bottomWidth / width);
      return {
        id: `${name}-${i}`, w: width, h: Math.hypot(height, dx), offsetX: -width / 2, tint, round: true,
        clip: dx ? polygon([[a, 0], [100 - a, 0], [100 - b, 100], [b, 100]]) : undefined,
        poses: [pose(0, x, y, z, rotation)],
      };
    });
  }

  function disc(id, radius, y, tint) {
    const points = allAngles.map(({ angle, half }) => {
      const edge = angle - half;
      return [50 * (1 + Math.sin(edge)), 50 * (1 + Math.cos(edge))];
    });
    return { id, w: 2 * radius, h: 2 * radius, tint, round: true, clip: polygon(points),
      poses: [pose(0, -radius, y, -radius, { rx: 90 })] };
  }

  const body = shell('корпус', radius, radius, bodyHeight, bodyTop, bodyTint, allAngles);
  const upperBody = bottle ? [
    ...(shoulder || neckRadius !== radius ? shell('плечо', neckRadius, radius, shoulder, bodyTop - shoulder, bodyTint, allAngles) : []),
    ...(neck ? shell('горло', neckRadius, neckRadius, neck, coverTop + capHeight, bodyTint, allAngles) : []),
  ] : [];
  const lid = shell('крышка', capRadius, capRadius, capHeight, coverTop, lidTint, allAngles);
  const rim = neckRadius === capRadius ? [] : [disc('стык-крышки', Math.max(capRadius, neckRadius),
    coverTop + capHeight, capRadius > neckRadius ? lidTint : bodyTint)];
  // A thin visual offset keeps the label above the body without producing a gap at the facet boundaries.
  const labelRadius = radius + Math.min(.08, radius * .01);
  const label = shell('этикетка', labelRadius, labelRadius, h, ground - labelBottom - h, '#f4ecd8', labelAngles);
  const span = radius * step;
  for (const [i, facet] of label.entries()) facet.texture = texture(i * span, 0, span, h);
  return volumeModel(paths, Math.max(total, diameter, capDiameter), 0,
    'Тара показана условно. В SVG и PDF входит только этикетка для прямого цилиндрического участка.',
    [disc('основание', radius, ground, bodyTint), ...body, ...upperBody,
      ...rim, ...lid, disc('верх-крышки', capRadius, coverTop, lidTint), ...label], 'Этикетка на таре');
}

function envelope(p) {
  const { w, h, top, side, bottom } = p;
  const trim = (d, span) => 100 * Math.min(d / 2, span / 4) / span;
  const a = trim(top, w), b = trim(side, h), c = trim(bottom, w);
  const x = -w / 2, y = -h / 2;
  const flap = (id, w, h, x, y, { offsetX = 0, offsetY = 0, clip, step, rotation }) => ({
    id, parent: 'лицо', w, h, offsetX, offsetY, clip, tint: palette[step],
    texture: texture(x + offsetX, y + offsetY, w, h),
    poses: [pose(0, x, y), pose(step, x, y, -step * .2, rotation)],
  });
  const panels = [
    { id: 'лицо', w, h, texture: texture(0, 0, w, h), poses: [pose(0, x, y)] },
    flap('левый-клапан', side, h, 0, 0, { offsetX: -side, step: 1, rotation: { ry: -180 },
      clip: polygon([[100, 0], [100, 100], [0, 100 - b], [0, b]]) }),
    flap('правый-клапан', side, h, w, 0, { step: 1, rotation: { ry: 180 },
      clip: polygon([[0, 0], [100, b], [100, 100 - b], [0, 100]]) }),
    flap('нижний-клапан', w, bottom, 0, h, { step: 2, rotation: { rx: -180 },
      clip: polygon([[0, 0], [100, 0], [100 - c, 100], [c, 100]]) }),
    flap('верхний-клапан', w, top, 0, 0, { offsetY: -top, step: 3, rotation: { rx: 180 },
      clip: polygon([[a, 0], [100 - a, 0], [100, 100], [0, 100]]) }),
  ];
  return { grade: 'folding', note: 'Форма клапанов соответствует чертежу. Нахлёст показан условно.',
    steps: ['Развёртка', 'Подогнуть боковые клапаны', 'Подогнуть нижний клапан', 'Закрыть верхний клапан'],
    flatSpan: Math.max(w + 2 * side, top + h + bottom), closedSpan: Math.max(w, h),
    flatCenterY: (bottom - top) / 2, panels };
}

export function assemblyModel(id, values, geometry) {
  const paths = cutPaths(geometry);
  if (!paths.length) return undefined;
  if (/^gost-9142-a(?:-[БВГДЕИ]|-2\.4)?$/.test(id) || id === 'carton-belly-band') {
    return hingedStrip(paths, geometry.paths.filter(item => item.role === 'crease'), {
      sleeve: id === 'carton-belly-band', openBottom: id.endsWith('-И'),
      sliver: id === 'gost-9142-a' ? values.board / 2 : 0,
    });
  }
  if (['label-cylinder', 'label-cone', 'cup-artwork'].includes(id)) return revolution(values, paths);
  if (id === 'bottle-wrap' || id === 'jar-wrap') return containerPreview(id, values, paths);
  if (id === 'gost-33781-b-II-2') return foldingCartonAssembly(values,geometry);
  if (id === 'envelope-side') return envelope(values);
  if (id === 'partition-grid') return partition(values, paths);
  if (id.startsWith('gost-9142-a-') || id === 'rigid-base-and-lid') return constructedBox(id, values, paths);
  if (id === 'abc-doy' || id === 'abc-doy-window') return standingPouch(values, paths);
  if (['flowpack-lap', 'sachet-3', 'sachet-4', 'paperbag-gusset', 'abc-center', 'abc-stabilo', 'abc-quad',
    'abc-handle'].includes(id)) return flexible(id, values, paths, geometry);
  return sheetModel(paths);
}
