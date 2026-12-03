import { ellipse, rect } from './geometry.mjs';

const rectCommands = (x, y, w, h) => rect('art', x, y, w, h).commands;

function textRoom(zone, xRatio, topRatio, bottomRatio) {
  const x = Math.max(zone.inset, zone.width * xRatio);
  const y = Math.max(zone.inset, zone.height * topRatio);
  const bottom = Math.max(zone.inset, zone.height * bottomRatio);
  return { x, y, w: zone.width - 2 * x, h: zone.height - y - bottom };
}

function contourBand(start, segments, thickness) {
  const [x, y] = start;
  const [endX, endY] = segments.at(-1).slice(-2);
  const commands = [['M', x, y], ...segments, ['L', endX, endY + thickness]];
  for (let i = segments.length - 1; i >= 0; i--) {
    const [, ax, ay, bx, by] = segments[i];
    const [px, py] = i ? segments[i - 1].slice(-2) : start;
    commands.push(['C', bx, by + thickness, ax, ay + thickness, px, py + thickness]);
  }
  commands.push(['Z']);
  return commands;
}

function landscape(walls, accent, ink) {
  const [front, right, back, left] = walls;
  const y = front.y, h = front.h;
  const x0 = front.x, x1 = right.x, x2 = back.x, x3 = left.x, x4 = left.x + left.w;
  const point = (a, b, t, z) => [a + (b - a) * t, y + z * h];
  const clip = rectCommands(x0, y, x4 - x0, h);
  const hills = [];
  const paths = [];
  const lineWidth = Math.max(.22, Math.min(.60, h * .0045));

  for (let i = 0; i < 13; i++) {
    const layer = i / 12;
    const floor = .03 + .205 * layer;
    const start = point(x0, x1, 0, .76 + floor);
    const segments = [
      ['C', ...point(x0, x1, .21, .71 + floor), ...point(x0, x1, .27, .47 + floor), ...point(x0, x1, .53, .58 + floor)],
      ['C', ...point(x0, x1, .76, .68 + floor), ...point(x0, x1, .96, .75 + floor), ...point(x1, x2, .22, .590 + floor)],
      ['C', ...point(x1, x2, .41, .482 + floor), ...point(x1, x2, .60, .51 + floor + .04 * layer), ...point(x1, x2, .77, .626 + floor)],
      ['C', ...point(x1, x2, .95, .75 + floor), ...point(x2, x3, .035, .83 + floor), ...point(x2, x3, .28, .822 + floor)],
      ['C', ...point(x2, x3, .52, .815 + floor), ...point(x2, x3, .61, .758 + floor), ...point(x2, x3, .80, .771 + floor)],
      ['C', ...point(x3, x4, .11, .790 + floor), ...point(x3, x4, .30, .882 + floor), ...point(x3, x4, .52, .872 + floor)],
      ['C', ...point(x3, x4, .72, .863 + floor), ...point(x3, x4, .88, .805 + floor), ...point(x3, x4, 1, .76 + floor)],
    ];
    const band = contourBand(start, segments, lineWidth * (i === 3 ? 2 : 1));
    (i === 3 ? paths : hills).push(...band);
  }

  const [sunX, sunY] = point(x1, x2, .61, .355);
  const sunRadius = Math.min(right.w * .13, h * .095);
  const sun = ellipse('art', sunX, sunY, sunRadius, sunRadius).commands;
  return [
    { color: accent, commands: [...hills, ...sun], clip },
    { color: ink, commands: paths, clip },
  ];
}

export function directionPlan(id, zones, style, settings) {
  if (!['cover-type','cover-wrap','cover-band'].includes(id)) return null;
  const walls=zones.filter(zone=>zone.key!=='lid').sort((a,b)=>a.x-b.x);
  const [front, right, back, left] = walls;
  if (walls.length !== 4 || front.key !== 'front' || back.key !== 'back' ||
      walls.some((zone, i) => zone.turn || zone.y !== front.y || zone.h !== front.h ||
        (i > 0 && Math.abs(zone.x - walls[i - 1].x - walls[i - 1].w) > .001))) return null;

  const wrap = id === 'cover-wrap', band = id === 'cover-band';
  const rooms = new Map([
    [front, textRoom(front, wrap ? .07 : .085, wrap ? .09 : .12, wrap ? .50 : band ? .34 : .13)],
    [back, textRoom(back, .085, .12, wrap ? .26 : band ? .34 : .13)],
  ]);
  if (band) {
    const width=left.x+left.w-front.x;
    return {rooms,art:[{color:style.accent,commands:rectCommands(front.x,front.y+front.h*.70,width,front.h*.22)}]};
  }
  if (wrap) return { rooms, art: landscape(walls, settings?.color || style.accent, style.ink) };

  const frontRoom = rooms.get(front);
  const ruleY = front.y + front.h - Math.max(front.inset, front.h * .084);
  const ruleHeight = Math.max(.22, Math.min(.72, front.h * .0055));
  const art = [{ color: style.ink,
    commands: rectCommands(front.x + frontRoom.x, ruleY, frontRoom.w, ruleHeight) }];
  return { rooms, art };
}
