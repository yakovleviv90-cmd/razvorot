import { bounds, rect } from './geometry.mjs';
import { foldingCartonDimensions } from './folding-carton.mjs';

const gap = 12;
const boxNames = ['Лицевая стенка', 'Правый торец', 'Оборотная стенка', 'Левый торец'];

function zone(key, name, x, y, w, h, turn = 0, inset = 3, surface, holes = []) {
  const horizontal = turn === 90 || turn === 270;
  return { key, name, x, y, w, h, turn, inset, surface, holes,
    width: horizontal ? h : w, height: horizontal ? w : h };
}

function strip(positions, x, y, h, names = boxNames, inset = 3) {
  return positions.slice(1).map((right, index) =>
    zone(['front', 'side', 'back', 'side'][index], names[index], x + positions[index], y, right - positions[index], h, 0, inset));
}

function flatFace(key, name, geometry, inset, fitEllipse = false) {
  const outline = geometry.paths.find(p => p.role === 'bleed') ?? geometry.paths.find(p => p.role === 'cut' || p.role === 'print');
  const real = geometry.paths.find(p => p.role === 'safe') ?? geometry.paths.find(p => p.role === 'cut' || p.role === 'print');
  const a = bounds([real]);
  const insetX = fitEllipse ? a.width * .15 : 0, insetY = fitEllipse ? a.height * .15 : 0;
  return zone(key, name, a.left + insetX, a.top + insetY, a.width - 2 * insetX, a.height - 2 * insetY, 0, inset, outline.commands);
}

function flippedStrip(base, x, y, lengths, name) {
  const positions = [0];
  for (const w of lengths) positions.push(positions.at(-1) + w);
  return [
    zone('front', 'Лицевая стенка', x + positions[1], y, lengths[1], base, 90),
    zone('back', 'Крышка', x + positions[2], y, lengths[2], base, 90),
    zone('side', name, x + positions[3], y, lengths[3], base, 270),
  ];
}

const linedBox = /^gost-9142-a-[БВГДЕЖИ]$/;
function corrugated(id, p, geometry) {
  const cut = geometry.paths.filter(item => item.role === 'cut');
  const a = bounds(cut.slice(0, 1));
  if (id === 'gost-9142-a') {
    const { l, w, h, board, heightFactor } = p;
    const walls=strip([0,l+board/2,l+w+board*1.5,2*l+w+board*2.5,2*(l+w)+board*3],0,0,h+board*heightFactor);
    const [front,,back]=walls, depth=(w+board)/2, halfSlot=p.slot/2;
    return [...walls,
      zone('lid','Крышка со стороны лица',front.x,-depth,front.w-halfSlot,depth),
      zone('lid','Крышка со стороны оборота',back.x+halfSlot,-depth,back.w-p.slot,depth)];
  }
  if (linedBox.test(id)) {
    const expansion = id.endsWith('Ж') ? 2 * (p.stock + p.clearance) : 0;
    const l = p.l + expansion, b = p.b + expansion;
    const folds = geometry.paths.filter(item => item.role === 'crease' && item.commands[0][2] === item.commands[1]?.[2]);
    const y = Math.min(...folds.slice(0, 4).map(item => item.commands[0][2]));
    return strip([0, l, l + b, 2 * l + b, 2 * (l + b)], a.left, y, p.h);
  }
  if (id.endsWith('1.1')) {
    const lid = bounds(cut.slice(1, 2));
    return [
      zone('front', 'Крышка', lid.left + p.lidHeight, lid.top + p.lidHeight, lid.width - p.lidHeight * 2, lid.height - p.lidHeight * 2),
      zone('side', 'Открытый участок стенки', a.left, a.top + p.h, p.h - p.lidHeight, p.l, 90),
    ];
  }
  if (id.endsWith('1.3')) {
    const lid = bounds(cut.slice(1, 2)), outer = p.lidHeight + p.lidReturn;
    const body = strip([0, p.b, p.b + p.l, 2 * p.b + p.l, 2 * (p.b + p.l)], a.left,
      a.top + p.flap + p.lidHeight, p.h - p.lidHeight - p.bottomHeight, ['Левый торец', 'Лицевая стенка', 'Правый торец', 'Оборотная стенка']);
    body.forEach((face, i) => { face.key = ['side', 'side', 'side', 'back'][i]; });
    return [zone('front', 'Крышка', lid.left + outer, lid.top + outer, lid.width - 2 * outer, lid.height - 2 * outer), ...body];
  }
  if (id.endsWith('2.1')) {
    const x = a.left + p.h + p.b / 2, y = a.top + p.h + p.l / 2;
    return [
      zone('front', 'Левая стенка', x - p.h, y, p.h, p.l, 270),
      zone('back', 'Правая стенка', x + p.b, y, p.h, p.l, 90),
      zone('side', 'Верхний торец', x, y - p.h, p.b, p.h),
      zone('side', 'Нижний торец', x, y + p.l, p.b, p.h, 180),
    ];
  }
  if (id.endsWith('2.4')) {
    return [
      zone('front', 'Лицевая стенка', a.left, a.top + p.h, p.h, p.l, 90),
      zone('back', 'Оборотная стенка', a.left + p.h + p.b, a.top + p.h, p.h, p.l, 270),
    ];
  }
  const main = flippedStrip(p.l, a.left, a.top, [p.b / 2, p.h, p.b, p.h], 'Оборотная стенка');
  main.splice(1, 1);
  main[1].key = 'back';
  if (id.endsWith('2.2')) {
    const end = bounds(cut.slice(1, 2));
    main.push(zone('side', 'Цельный торец', end.left + p.l / 2, end.top, p.h, p.b, 90));
  } else {
    for (const part of cut.slice(1)) {
      const end = bounds([part]);
      main.push(zone('side', 'Цельный торец', end.left, end.top + p.returnDepth, p.b, p.h - 2 * p.returnDepth));
    }
  }
  return main;
}

function uprightPouch(id, p) {
  const { w, h, d, seal, safe, zip = 0 } = p;
  const top = Math.max(seal, zip) + Math.max(2, safe);
  const x = seal + Math.max(2, safe), width = w - 2 * x;
  const frontX = 0, backX = id === 'abc-stabilo' ? w + d + 2 * gap : w + gap;
  const window = id === 'abc-doy-window' ? [[p.windowX, p.windowY, p.windowW, p.windowH]] : [];
  const valve = p.valve ? [[backX + (w - p.valve) / 2, p.valveY - p.valve / 2, p.valve, p.valve]] : [];
  const handle = id === 'abc-handle' ? [seal + 5, p.handleHeight] : null;
  const from = handle ? Math.max(top, handle[0] + handle[1] + x) : top;
  const frontZone=zone('front','Лицо',frontX+x,from,width,h-from-x,0,0,null,window);
  const backZone=zone('back','Оборот',backX+x,from,width,h-from-x,0,0,null,valve);
  const paperTop=Math.max(seal,zip);
  frontZone.background=[frontX+seal,paperTop,w-2*seal,h-seal-paperTop];
  backZone.background=[backX+seal,paperTop,w-2*seal,h-seal-paperTop];
  const zones=[frontZone,backZone];
  for (const panel of zones) panel.holeMargin = Math.max(2, safe);
  if (id === 'abc-quad' || id === 'abc-stabilo') {
    const left = id === 'abc-quad' ? 2 * (w + gap) : w + gap;
    const right = id === 'abc-quad' ? left + d + gap : backX + w + gap;
    const leftZone=zone('side','Левый бок',left+x,x,d-2*x,h-2*x,0,0);
    const rightZone=zone('side','Правый бок',right+x,x,d-2*x,h-2*x,0,0);
    leftZone.background=[left+seal,seal,d-2*seal,h-2*seal];
    rightZone.background=[right+seal,seal,d-2*seal,h-2*seal];
    zones.push(leftZone,rightZone);
  }
  if (id!=='abc-stabilo') {
    const bottom=zone('bottom','Дно',x,h+gap+x,w-2*x,d-2*x,0,0);
    bottom.background=[seal,h+gap+seal,w-2*seal,d-2*seal];
    zones.push(bottom);
  }
  return zones;
}

export function printZones(id, p, g) {
  if (id.startsWith('gost-9142-a')) return corrugated(id, p, g);
  if (['abc-quad','abc-doy','abc-doy-window','abc-stabilo','abc-handle'].includes(id)) return uprightPouch(id, p);
  if (id === 'partition-grid') return [];
  const { w, h } = p;
  switch (id) {
    case 'gost-33781-b-II-2': {
      const {edges,lidDepth,clearance}=foldingCartonDimensions(p);
      const walls=strip(edges,0,0,h);
      return [...walls,zone('lid','Крышка',clearance,-lidDepth,edges[1]-2*clearance,lidDepth)];
    }
    case 'label-rectangle': {
      const a = flatFace('front', 'Этикетка', g, p.safe ? 0 : 1);
      const corner = Math.max(0, p.radius - p.safe) * .30;
      a.inset = Math.max(a.inset, corner);
      return [a];
    }
    case 'label-ellipse':
    case 'abc-lid': return [flatFace('front', id === 'abc-lid' ? 'Крышка' : 'Этикетка', g, 1, true)];
    case 'hang-tag': {
      const a = flatFace('front', 'Ниже отверстия', g, 2);
      const before = a.y;
      a.y = Math.max(a.y, p.inset + p.hole / 2 + 2);
      a.h -= a.y - before;
      a.height = a.h;
      a.surface = rect('print', a.x, a.y, a.w, a.h).commands;
      return [a];
    }
    case 'bottle-wrap':
    case 'jar-wrap':
    case 'label-cylinder':
    case 'label-cone':
    case 'cup-artwork': return conicalZones(p, g);
    case 'carton-belly-band': {
      const zones = strip([0, p.l, p.l + w, 2 * p.l + w, 2 * (p.l + w)], 0, 0, h);
      if (p.window) zones[0].holes.push([(p.l - p.window) / 2, (h - p.windowHeight) / 2, p.window, p.windowHeight]);
      return zones;
    }
    case 'envelope-side': return [zone('front', 'Лицевая панель', 0, 0, w * .55, h * .55)];
    case 'paperbag-gusset': return [
      zone('front', 'Лицо', 0, 0, w, h), zone('back', 'Оборот', w + p.sides, 0, w, h)];
    case 'sachet-3':
    case 'sachet-4': {
      const inset = p.seal + 1;
      const front = zone('front', 'Лицо', inset, inset, w - 2 * inset, h - 2 * inset, 0, 0);
      const back = id === 'sachet-3'
        ? zone('back', 'Оборот', inset, h + inset, w - 2 * inset, h - 2 * inset, 180, 0)
        : zone('back', 'Оборот', w + 10 + inset, inset, w - 2 * inset, h - 2 * inset, 0, 0);
      return [front, back];
    }
    case 'flowpack-lap': return [
      zone('front', 'Лицо', 0, p.end, w, h),
      zone('back', 'Оборот', w + p.depth, p.end, w, h, 180),
    ];
    case 'rigid-base-and-lid': {
      const fit = 2 * (p.stock + p.clearance);
      return [zone('front', 'Верх крышки', 0, w + 2 * h + 36, p.l + fit, w + fit),
        zone('side', 'Длинная сторона корпуса', 0, w + 12, p.l, h)];
    }
    case 'abc-center': {
      const { d, safe, seal } = p, pad = Math.max(2, safe);
      const face=(key,name,x,width)=>{
        const part=zone(key,name,x+pad,seal+pad,width-2*pad,h-2*(seal+pad),0,0);
        part.background=[x,seal,width,h-2*seal];
        return part;
      };
      return [face('front','Лицо',seal+w/2+d,w),face('back','Половина оборота',seal,w/2),
        face('side','Левый бок',seal+w/2,d),face('side','Правый бок',seal+1.5*w+d,d),
        face('back-half','Вторая половина оборота',seal+1.5*w+2*d,w/2)];
    }
    case 'abc-reel': return Array.from({ length: p.count }, (_, i) =>
      zone('front', 'Повтор ' + (i + 1), p.edge, i * p.repeat, w - 2 * p.edge, p.repeat));
    default: throw new Error('Для этой конструкции не заданы стороны.');
  }
}

function conicalZones(p, g) {
  if (p.diameter || p.top === p.bottom) {
    const width = Math.PI * (p.diameter ?? p.top) + Math.min(p.seam, 0);
    return [
      zone('front', 'Лицо напротив стыка', width / 4, 0, width / 2, p.h, 0, Math.max(2, p.safe)),
      zone('back', 'Дополнительная зона', 0, 0, width / 4, p.h, 0, Math.max(2, p.safe)),
    ];
  }
  const difference = (p.top - p.bottom) / 2, slope = Math.hypot(p.h, difference);
  const outer = (p.top / 2) * slope / difference;
  const half = (Math.PI * p.top + p.seam) / outer / 2;
  const end = half - Math.max(0, p.seam) / outer;
  const pad = Math.max(2, p.safe);
  const printable = g.paths.find(path => path.role === 'safe') ?? g.paths.find(path => path.role === 'print' || path.role === 'cut');
  function sectorFace(key, name, lo, hi, surface) {
    const angle = (lo + hi) / 2;
    const y = (slope / 2) + (2 * (outer - slope / 2) * Math.sin(angle / 2) ** 2);
    const x = (outer - slope / 2) * Math.sin(angle);
    const height = slope * .65, radial = outer - slope / 2 - height / 2;
    const width = Math.min(2 * radial * Math.tan(Math.min((hi - lo) / 2, .5)),
      2 * Math.sqrt(Math.max(0, (outer - pad) ** 2 - (outer - slope / 2 + height / 2) ** 2)));
    return { key, name, width, height, inset: pad, angle, cx: x, cy: y, surface };
  }
  const mid = (-half + end) / 2, span = end + half;
  return [
    sectorFace('front', 'Лицо напротив стыка', mid - span * .24, mid + span * .24, p.safe || p.seam <= 0 ? printable.commands : undefined),
    sectorFace('back', 'Боковая зона QR', -half + span * .04, mid - span * .25),
  ];
}
