import { arc, ellipse, rect } from './geometry.mjs';

const rectangle = (x, y, w, h, r) => rect('art', x, y, w, h, r).commands;
const fill = (color, commands, clip) => ({ color, commands, clip });

function addRoom(rooms, zone, x, y, w, h) {
  if (w >= 12 && h >= 10) rooms.set(zone, { x, y, w, h });
}

function orbitBand(outer, upper, depth, start, end) {
  const edge = offset => angle => {
    const radius = outer - offset;
    return [radius * Math.sin(angle), offset + 2 * radius * Math.sin(angle / 2) ** 2];
  };
  const tangent = offset => angle => [(outer - offset) * Math.cos(angle), (outer - offset) * Math.sin(angle)];
  const lower = upper + depth;
  return [
    ['M', ...edge(upper)(start)], ...arc(edge(upper), tangent(upper), start, end),
    ['L', ...edge(lower)(end)], ...arc(edge(lower), tangent(lower), end, start), ['Z'],
  ];
}

function cupOrbit(zones, style, { values, clip }) {
  const front = zones.find(zone => zone.key === 'front');
  const back = zones.find(zone => zone.key === 'back');
  if (!front || !back) return null;
  const rooms = new Map(), art = [];
  for (const zone of [front, back]) {
    const x = Math.max(zone.inset, zone.width * (zone === front ? .07 : .04));
    const y = zone.inset;
    const h = zone.height * (zone === front ? .71 : .69) - y;
    addRoom(rooms, zone, x, y, zone.width - 2 * x, h);
  }

  const { top, bottom, h, seam } = values;
  const difference = (top - bottom) / 2;
  const slope = Math.hypot(h, difference);
  const rise = [0.740, 0.783, 0.827, 0.895];
  const depth = [.006, .012, .032, .075];
  const inkLayer = 2;

  if (difference === 0) {
    const width = Math.PI * top + Math.min(seam, 0);
    const gap = Math.min(3, width * .025);
    for (let i = 0; i < rise.length; i++) {
      art.push(fill(i === inkLayer ? style.ink : style.accent,
        rectangle(gap, rise[i] * h, width - gap * 2, Math.max(.22, depth[i] * h)), clip));
    }
    return { rooms, art };
  }

  const outer = top / 2 * slope / difference;
  const half = (Math.PI * top + seam) / outer / 2;
  const last = half - Math.max(0, seam) / outer;
  const angularGap = Math.min((last + half) * .025, 3 / (outer - slope));
  const start = -half + angularGap, end = last - angularGap;
  for (let i = 0; i < rise.length; i++) {
    art.push(fill(i === inkLayer ? style.ink : style.accent,
      orbitBand(outer, rise[i] * slope, Math.max(.22, depth[i] * slope), start, end), clip));
  }
  return { rooms, art };
}

function leaves(x, y, scale) {
  // Solid seed-shaped leaf pairs and a narrow stem keep their silhouette in one ink.
  const at = (u, v) => [x + u * scale, y + v * scale];
  const leaf = (side, lift) => [
    ['M', ...at(0, lift)],
    ['C', ...at(side * 1.6, lift - .2), ...at(side * 2.4, lift - 3.2), ...at(side * 5, lift - 2.5)],
    ['C', ...at(side * 4.7, lift), ...at(side * 2.2, lift + .9), ...at(0, lift)], ['Z'],
  ];
  return [
    ...rectangle(x - scale * .11, y - 5.2 * scale, scale * .22, scale * 5.2),
    ...leaf(-1, -1), ...leaf(1, -2.35),
    ...ellipse('art', x, y - 5.3 * scale, scale * .38, scale * .75).commands,
  ];
}

function pouchStory(zones, style, { clip }) {
  const front = zones.find(zone => zone.key === 'front');
  const back = zones.find(zone => zone.key === 'back');
  const window = front?.holes?.[0];
  if (!front || !back || !window) return null;
  const [windowX, windowY, windowW, windowH] = window;
  const rooms = new Map(), art = [];
  const pad = Math.max(3, front.width * .075);
  const reserve = Math.max(3, front.holeMargin ?? 2) + 1.5;
  addRoom(rooms, front, pad, pad, front.width - 2 * pad, windowY - front.y - reserve - pad - 2);
  const backPad = Math.max(3, back.width * .085);
  addRoom(rooms, back, backPad, backPad + 4, back.width - 2 * backPad, back.height - 2 * backPad - 4);

  const edge = Math.max(.3, Math.min(.65, windowW * .008));
  const frameX = windowX - reserve, frameW = windowW + 2 * reserve;
  for (const y of [windowY - reserve - edge, windowY + windowH + reserve]) {
    if (y < front.y || y + edge > front.y + front.h) continue;
    const start = Math.max(front.x, frameX), end = Math.min(front.x + front.w, frameX + frameW);
    if (end > start) art.push(fill(style.ink, rectangle(start, y, end - start, edge), clip));
  }

  const lower = windowY + windowH + reserve + 2;
  const available = front.y + front.h - lower - pad;
  const center = windowX + windowW / 2;
  const scale = Math.min(1.7, available / 6.05,
    (center - front.x - pad) / 5, (front.x + front.w - pad - center) / 5);
  if (scale >= .62) art.push(fill(style.accent, leaves(center, lower + 6.05 * scale, scale), clip));

  const ruleW = Math.min(22, (back.width - backPad * 2) * .3);
  if (rooms.has(back) && ruleW > 0) art.push(fill(style.accent,
    rectangle(back.x + backPad, back.y + backPad, ruleW, .45), clip));
  return { rooms, art };
}

export function surfaceDirection(preset, zones, style, context) {
  if (preset === 'cup-orbit' && ['cup-artwork', 'label-cone'].includes(context.id)) {
    return cupOrbit(zones, style, context);
  }
  if (preset === 'pouch-story' && context.id === 'abc-doy-window') {
    return pouchStory(zones, style, context);
  }
  return null;
}
