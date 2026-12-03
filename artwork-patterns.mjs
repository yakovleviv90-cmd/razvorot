import { ellipse, poly, rect } from './geometry.mjs';

const polygon = points => poly('art', points).commands;
const box = (x, y, w, h = w) => rect('art', x, y, w, h).commands;
const dot = (x, y, rx, ry = rx) => ellipse('art', x, y, rx, ry).commands;
const diamond = (x, y, r, h = r) => polygon([[x, y-h], [x+r, y], [x, y+h], [x-r, y]]);
const star = (x, y, r) => polygon(Array.from({ length: 8 }, (_, i) => {
  const size = i % 2 ? r * .25 : r;
  return [x + Math.sin(i * Math.PI / 4) * size, y - Math.cos(i * Math.PI / 4) * size];
}));

export const patterns = [
  ['dots', 'Точки', () => dot(.5, .5, .19)],
  ['grid', 'Клетка', () => [...box(0, .45, 1, .10), ...box(.45, 0, .10, .45), ...box(.45, .55, .10, .45)]],
  ['bars', 'Полосы', () => box(.32, 0, .25, 1)],
  ['slashes', 'Диагонали', () => polygon([[0,.74],[.74,0],[1,0],[1,.26],[.26,1],[0,1]])],
  ['bricks', 'Кирпич', row => box(row % 2 ? .27 : .07, .27, .65, .35)],
  ['checks', 'Шашки', (row, col) => (row + col) % 2 ? [] : box(0, 0, 1)],
  ['diamonds', 'Ромбы', () => diamond(.5, .5, .39)],
  ['crosses', 'Кресты', () => [...box(.42,.12,.16,.76), ...box(.12,.42,.3,.16), ...box(.58,.42,.30,.16)]],
  ['chevrons', 'Зигзаг', () => polygon([[.06,.7],[.5,.18],[.94,.7],[.8,.82],[.5,.47],[.2,.82]])],
  ['triangles', 'Треугольники', row => polygon(row % 2 ? [[.08,.22],[.92,.22],[.5,.84]] : [[.5,.12],[.92,.76],[.08,.76]])],
  ['rings', 'Кольца', () => [...dot(.5,.5,.38), ...dot(.5,.5,.28)]],
  ['grains', 'Зёрна', row => dot(.5,.5,row % 2 ? .36 : .16,row % 2 ? .16 : .36)],
  ['seeds', 'Семена', (row, col) => {
    const shift = (Math.sin((row + 1) * 127.1 + (col + 2) * 311.7) + 1) * .15;
    return [...dot(.2+shift,.23,.09), ...dot(.75-shift,.72,.13)];
  }],
  ['stairs', 'Ступени', () => polygon([[.12,.8],[.12,.58],[.34,.58],[.34,.36],[.56,.36],[.56,.14],[.78,.14],[.78,.36],[.56,.36],[.56,.58],[.34,.58],[.34,.8]])],
  ['fans', 'Капли', row => polygon(row % 2 ? [[.5,.92],[.12,.25],[.5,.09],[.88,.25]] : [[.5,.08],[.88,.75],[.5,.91],[.12,.75]])],
  ['arches', 'Арки', () => [...dot(.5,.68,.39,.39), ...dot(.5,.68,.31,.31), ...box(.02,.71,.96,.29)]],
  ['stars', 'Звёзды', (row,col) => star(.5,.5,(row+col)%2 ? .23 : .43)],
  ['cables', 'Плетение', (row,col) => (row+col)%2 ? [...box(.25,0,.14,1), ...box(.61,0,.14,1)] : [...box(0,.25,1,.14), ...box(0,.61,1,.14)]],
  ['squares', 'Рамки', () => [...box(.13,.13,.74),...box(.23,.23,.54)]],
  ['petals', 'Лепестки', () => [...dot(.26,.26,.16),...dot(.74,.26,.16),...dot(.26,.74,.16),...dot(.74,.74,.16),...dot(.5,.5,.09)]],
].map(([id, name, tile]) => ({ id, name, tile }));

export function mapCommands(commands, map) {
  return commands.map(([op, ...v]) => {
    const coords = [];
    for (let i = 0; i < v.length; i += 2) coords.push(...map(v[i], v[i+1]));
    return [op, ...coords];
  });
}

export function patternCommands(id, box, scale, density, rotation) {
  const tile = patterns.find(item => item.id === id)?.tile;
  if (!tile) return [];
  const { left, top, width, height } = box;
  const diagonal = Math.hypot(width, height);
  const radians = rotation * Math.PI / 180, a = Math.cos(radians), b = Math.sin(radians);
  const step = Math.max(Math.max(12,diagonal/16) * scale / density, diagonal / 26);
  const extent = Math.ceil(diagonal / step / 2) + 1;
  const reach = step * (Math.abs(a) + Math.abs(b)) / 2;
  const cx = left + width / 2, cy = top + height / 2, paths = [];
  for (let row = -extent; row < extent; row++) {
    for (let col = -extent; col < extent; col++) {
      const colCenter = step * (col + .5), rowCenter = step * (row + .5);
      const xCenter = cx + a * colCenter - b * rowCenter, yCenter = cy + b * colCenter + a * rowCenter;
      if (xCenter + reach < left || xCenter - reach > left + width ||
          yCenter + reach < top || yCenter - reach > top + height) continue;
      paths.push(...mapCommands(tile(row, col), (u, v) => {
        const x = step * (col + u), y = step * (row + v);
        return [cx + a * x - b * y, cy + b * x + a * y];
      }));
    }
  }
  return paths;
}

export function illustration(box, seed, complexity, rotation = 0) {
  const { left, top, width, height } = box;
  const paths = [];
  let state = seed >>> 0;
  function random() {
    state = Math.imul(1664525, state) + 1013904223 >>> 0;
    return state / 4294967296;
  }
  for (let i = 0; i < Math.round(12 + complexity * 24); i++) {
    const x = left + width * random(), y = top + height * random();
    const r = Math.min(width, height) * (.02 + .065 * random());
    paths.push(...(i % 3 === 0 ? star(x, y, r) : diamond(x, y, r, r * .7)));
  }
  if (!rotation) return paths;
  const cx=left+width/2, cy=top+height/2, radians=rotation*Math.PI/180, a=Math.cos(radians), b=Math.sin(radians);
  return mapCommands(paths,(x,y)=>[cx+a*(x-cx)-b*(y-cy), cy+b*(x-cx)+a*(y-cy)]);
}
