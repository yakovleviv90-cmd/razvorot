import { bounds } from './geometry.mjs';

const film = '#e5dac4';
const sideFilm = '#ddd0b6';
const seamFilm = '#c9b99b';
const zipperFilm = '#c4b397';
const windowFilm = 'rgba(191,224,220,.25)';
const radians = Math.PI / 180;
const meshClips = [
  'polygon(0 0, 100% 0, 100% 100%)',
  'polygon(0 0, 100% 100%, 0 100%)',
];

const sizeOf = path => bounds([path]);
const blend = (a, b, t) => a + (b - a) * t;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const edge = u => u === 0 || u === 1 ? 0 : Math.sin(Math.PI * u);
const smooth = (from, to, n) => {
  const x = clamp((n - from) / (to - from), 0, 1);
  return x * x * (3 - 2 * x);
};
const knots = (...positions) => positions.flat().filter(value => value >= 0 && value <= 1)
  .sort((a, b) => a - b).filter((value, i, sorted) => !i || value - sorted[i - 1] > 1e-7);
const box = (left, top, width, height) => ({ left, top, width, height });
const pose = (step, x, y, z = 0, rotation = {}) => ({ step, x, y, z, ...rotation });
const bands = fraction => knots(0, fraction, .32, .64, 1 - fraction, 1);
const bodyColumns = [0, .25, .5, .75, 1];
const gussetColumns = [0, .5, 1];

function rotate(a, b, angle = 0) {
  const t = angle * radians;
  return [a * Math.cos(t) - b * Math.sin(t), a * Math.sin(t) + b * Math.cos(t)];
}

function relativePoint([x, y, z], anchor) {
  x -= anchor.x;
  y -= anchor.y;
  z -= anchor.z;
  [y, z] = rotate(y, z, -(anchor.rx ?? 0));
  [z, x] = rotate(z, x, -(anchor.ry ?? 0));
  return [x, y, z];
}

function affinePose(step, corners, dx, dy, triangle) {
  const [a, b, c, d] = corners;
  const u = (triangle ? c : b).map((value, axis) => (value - (triangle ? d : a)[axis]) / dx);
  const v = (triangle ? d : c).map((value, axis) => (value - (triangle ? a : b)[axis]) / dy);
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const length = Math.hypot(...normal);
  return { ...pose(step, ...a), affine: [...u, 0, ...v, 0, ...(length > 1e-12 ? normal.map(value => value / length) : [0, 0, 1]), 0, ...a, 1] };
}

function buildModel(paths, span, steps, note) {
  const area = bounds(paths);
  const centre = [area.left + area.width / 2, area.top + area.height / 2];
  const panels = [];
  function addSurface(id, src, xs, ys, pointsAt, { anchors, tint = film, material } = {}) {
    const parent = anchors ? 'опора-' + id : undefined;
    if (anchors) {
      panels.push({ id: parent, w: 1, h: 1, visibleUntil: -1, poses: anchors });
    }
    const grid = steps.map((_, step) => ys.map(v => xs.map(u => {
      const absolute = step ? pointsAt(step, u, v) : [src.left + u * src.width - centre[0], src.top + v * src.height - centre[1], 0];
      return anchors ? relativePoint(absolute, anchors[step]) : absolute;
    })));
    for (let i = 0; i < xs.length - 1; i++) {
      for (let j = 0; j < ys.length - 1; j++) {
        const [u0, u1, v0, v1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
        const w = (u1 - u0) * src.width, h = (v1 - v0) * src.height;
        const materialTint = material?.((u0 + u1) / 2, (v0 + v1) / 2) ?? tint;
        const original = box(src.left + u0 * src.width, src.top + v0 * src.height, w, h);
        const transparent = materialTint === windowFilm;
        const corners = grid.map(rows => [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]]);
        for (const triangle of [0, 1]) {
          const vertices = triangle ? [[0, 0, 0], [w, h, 0], [0, h, 0]] : [[0, 0, 0], [w, 0, 0], [w, h, 0]];
          panels.push({ id: [id, i, j, triangle].join('-'), surface: id, parent, w, h, vertices, clip: meshClips[triangle],
            tint: materialTint, ...(transparent ? { transparentSource:original } : { texture:original }), poses: corners.map((points, step) => affinePose(step, points, w, h, triangle)) });
        }
      }
    }
  }
  function anchor(src, steps, pivotY = .5) {
    return [pose(0, src.left + src.width / 2 - centre[0], src.top + src.height * pivotY - centre[1]),
      ...steps.map(([x, y, z, rotation], step) => pose(step + 1, x, y, z, rotation))];
  }
  return { addSurface, anchor, model: { grade: 'shape', deforming: true, steps, note, flatSpan: Math.max(area.width, area.height), closedSpan: span, panels } };
}

const incompatibleForm = { limit: 'При таких пропорциях сгибы нельзя надёжно показать без растяжения плёнки. Доступна схема в исходных размерах.' };

const angleEasing=.10;
const sealedAngle=Math.acos(.003);

function formingBands({w,h,d,seal}, flatBase) {
  // Reserve enough height for the gusset to turn through its angle at nearly constant speed.
  const length=(d/2)*sealedAngle/(.94*h*(1-angleEasing));
  const top=Math.max(.31,length);
  const bottom=flatBase ? 0 : Math.max(.18,length);
  if (top+bottom>1-2*seal/h || d>.86*w) return undefined;
  return {top,bottom};
}

function foldedAngle(v, from, width) {
  const t=clamp((v-from)/width,0,1);
  const edge=Math.min(t,1-t);
  const ease=(edge<angleEasing ? edge**2/(2*angleEasing) : edge-angleEasing/2)/(1-angleEasing);
  return sealedAngle*(t<=.5 ? 1-ease : ease);
}

function formationKnots(seal, {top,bottom}) {
  const breaks=[angleEasing,1-angleEasing,1];
  return [...breaks.map(f=>seal+top*f),...breaks.map(f=>1-seal-bottom*f)];
}

// All four faces use the same cross-section. Its adjoining endpoints stay coincident while the gussets move.
function fourSides({w,h,d,seal}, forming) {
  const cap=seal/h, span=w/2;
  const profiles=Array.from({length:4},()=>new Map());
  const sections=knots(formationKnots(cap,forming));
  function ring(step,v) {
    const cache=profiles[step];
    if (!cache.has(v)) {
      const head=step===3 ? foldedAngle(v,cap,forming.top) : 0;
      const foot=forming.bottom&&step>1 ? foldedAngle(1-v,cap,forming.bottom) : 0;
      const angle=Math.max(head,foot), opening=Math.cos(angle);
      const bulge=step===3 ? Math.min(w,d)*.065*edge(v)*opening : 0;
      cache.set(v,{depth:d*opening/2,inset:d*Math.sin(angle)/2,bulge});
    }
    return cache.get(v);
  }

  return (step, side, u, v) => {
    const lateral=side.endsWith('бок');
    const sign=side==='лицо'||side==='правый-бок' ? 1 : -1;
    const crease=1-Math.abs(2*u-1);
    const section=t=>{
      const {depth,inset,bulge}=ring(step,t);
      return lateral ? [sign*(span-crease*(inset-bulge*.48)),sign*depth*(1-2*u)]
        : [sign*span*(2*u-1),sign*(depth+bulge*edge(u))];
    };
    const [x,z]=section(v);
    // Each line of the film keeps its own length. Both panels evaluate a common seam at identical X and Z.
    return [x,projectedHeight(v,h,section,sections),z];
  };
}


function zipperBand(h, seal, zip) {
  if (!zip) return [];
  const half = Math.min(.42, seal / 4);
  return [(zip - half) / h, (zip + half) / h];
}

function rectangularPouch(id, p, paths) {
  const { w, h, d, seal } = p;
  const quad = id === 'abc-quad';
  const forming=formingBands(p,quad);
  if (!forming) return incompatibleForm;
  const surfacePoint=fourSides(p,forming);
  const steps = ['Развёртка', 'Совместить четыре продольных шва',
    quad ? 'Соединить стенки с отдельным дном' : 'Свести боковые складки в нижнем шве',
    'Наполнить и запаять верх'];
  const note = quad
    ? 'Условно наполненный квадропак. Четыре боковых соединения и отдельное плоское дно. Форма верха зависит от наполнения и сварки.'
    : 'Условно наполненный пакет стабило. Четыре продольных шва и складки в нижней запайке. Основание показано по схеме печатных панелей.';
  const { addSurface, anchor, model } = buildModel(paths, Math.max(w, h, d), steps, note);
  const sides = quad ? ['лицо', 'оборот', 'левый-бок', 'правый-бок'] : ['лицо', 'левый-бок', 'оборот', 'правый-бок'];
  const zipper = zipperBand(h, seal, p.zip);
  const ys = knots(bands(seal / h),zipper,formationKnots(seal/h,forming));
  for (const [i, id] of sides.entries()) {
    const src = sizeOf(paths[i]);
    const lateral = id.endsWith('бок');
    const ry = { 'лицо': 0, 'оборот': 180, 'левый-бок': -90, 'правый-бок': 90 }[id];
    addSurface(id, src, lateral ? gussetColumns : bodyColumns, ys,
      (step, u, v) => surfacePoint(step, id, u, v), {
        tint: lateral ? sideFilm : film, anchors: anchor(src, Array.from({ length: 3 }, (_, i) =>
          [...surfacePoint(i + 1, id, .5, .5), { ry }])),
        material: (u,v) => v < seal / h || !quad && v > 1 - seal / h ? seamFilm :
          !lateral && v > zipper[0] && v < zipper[1] ? zipperFilm : undefined,
      });
  }
  if (quad) {
    const src = sizeOf(paths[4]);
    addSurface('дно', src, bodyColumns, gussetColumns,
      (step, u, v) => step === 1 ? [w * (u - .5), h / 2 + 12 + v * d, 0]
        : [w * (u - .5), h / 2, d * (.5 - v)],
      { tint: sideFilm, anchors: anchor(src, [[0, h / 2 + 12 + d / 2, 0, {}],
        [0, h / 2, 0, { rx: -90 }], [0, h / 2, 0, { rx: -90 }]]) });
  }
  return model;
}

function tubularPouch(id, p, paths) {
  const isFlow = id === 'flowpack-lap', paper = id === 'paperbag-gusset';
  const { w } = p, d = isFlow ? p.depth : paper ? p.sides : p.d, seal = isFlow ? p.end : paper ? p.seam : p.seal;
  const h = isFlow ? p.h + 2 * p.end : p.h;
  const dimensions={w,h,d,seal};
  const forming=paper ? {top:.31,bottom:0} : formingBands(dimensions,false);
  if (!forming) return incompatibleForm;
  const shell=fourSides(dimensions,forming);
  const roles = isFlow || paper
    ? [['лицо', w], ['правый-бок', d], ['оборот', w], ['левый-бок', d]]
    : [['кромка-1', seal], ['половина-оборота-1', w / 2], ['левый-бок', d], ['лицо', w],
      ['правый-бок', d], ['половина-оборота-2', w / 2], ['кромка-2', seal]];
  if (isFlow || paper) roles.push(['нахлёст', p.seam]);
  const steps = paper ? ['Развёртка', 'Свести полотно по боковому нахлёсту'] : [
    'Развёртка', isFlow ? 'Свернуть плёнку с продольным нахлёстом' : 'Обернуть полотно и свести задний шов',
    'Сложить фальцы в нижнем шве', 'Наполнить и запаять верх',
  ];
  const note = paper ? 'Показано открытое горло бумажного пакета. Нижняя полоса — запас на выбранный способ склейки, точная форма дна требует схемы производства.' :
    isFlow ? 'Плёнка условно огибает продукт указанной толщины. Продольный нахлёст и две торцевые запайки показаны по разметке; сторону подачи проверь по машине.' :
      'Условный объём сыпучей фасовки. Два края полотна соединены сзади, основание образуют фальцы и поперечная запайка. Устойчивость зависит от продукта.';
  const { addSurface, model } = buildModel(paths, Math.max(w, h, d), steps, note);
  let x = 0;
  const ys = paper ? [0, .5, 1] : knots(bands(seal / h),formationKnots(seal/h,forming));
  for (const [surface, width] of roles) {
    const lateral = surface.endsWith('бок');
    const world = (step, u, v) => {
      if (surface === 'половина-оборота-1') return shell(step, 'оборот', .5 + u / 2, v);
      if (surface === 'половина-оборота-2') return shell(step, 'оборот', u / 2, v);
      if (surface === 'кромка-1' || surface === 'кромка-2') {
        const [backX, y, z] = shell(step, 'оборот', .5, v);
        const visible = step === 1 ? 1 : smooth(0, seal / h, v) * smooth(0, seal / h, 1 - v);
        const beyond = seal * visible * (surface === 'кромка-1' ? 1 - u : u);
        return [backX, y, z - beyond];
      }
      if (surface === 'нахлёст') {
        const [startX, y, z] = shell(step, 'лицо', 0, v);
        const [endX, , endZ] = shell(step, 'лицо', Math.min(1, width / w), v);
        // This strip is beneath the first part of the web, rather than a second visible printed layer.
        const inset = Math.min(.05, d * .01) * Math.sin(Math.PI * u / 2);
        return [blend(startX, endX, u), y, blend(z, endZ, u) - inset];
      }
      return shell(step, surface, u, v);
    };
    const cols = lateral ? gussetColumns : surface.startsWith('половина') ? [0, .5, 1] :
      surface.startsWith('кромка') || surface === 'нахлёст' ? [0, 1] : bodyColumns;
    addSurface(surface, box(x, 0, width, h), cols, ys, world,
      { tint: lateral ? sideFilm : film, material: (u,v) => surface.startsWith('кромка') || surface === 'нахлёст' ||
        !paper && (v < seal / h || v > 1 - seal / h) ? seamFilm : undefined });
    if (paper) {
      addSurface(surface + '-подгиб', box(x, h, width, p.bottom), cols, [0, 1], (step, u, v) => {
        const [px, y, z] = world(step, u, 1);
        return [px, y + p.bottom * v, z];
      }, { tint: sideFilm });
    }
    x += width;
  }
  return model;
}

function pillow(id, p, paths) {
  const { w, h, seal } = p;
  const folded = id === 'sachet-3', depth = Math.min(w, h) * .085;
  const steps = folded
    ? ['Развёртка', 'Сложить полотно по сгибу', 'Наполнить и запаять три кромки']
    : ['Развёртка', 'Совместить полотна, запаять боковые края и низ', 'Наполнить и запаять верх'];
  const note = folded
    ? 'Условно тонкое наполненное саше. Одно полотно сгибается по линии дна, три остальные кромки запаиваются.'
    : 'Условно тонкое наполненное саше из двух полотен. Четыре зоны запайки лежат по периметру.';
  const { addSurface, anchor, model } = buildModel(paths, Math.max(w, h), steps, note);
  const xs = knots(bodyColumns, seal / w, 1 - seal / w);
  const frontRows = folded ? knots(0, seal / h, .34, .68, 1) : bands(seal / h);
  const front = box(0, 0, w, h), rear = folded ? box(0, h, w, h) : sizeOf(paths[1]);
  const skin = (step, u, v, sign) => {
    const cross = smooth(seal / w, Math.min(.5, seal / w + .28), Math.min(u, 1 - u));
    const longitudinal = smooth(seal / h, Math.min(.63, seal / h + .29), v) *
      smooth(folded ? 0 : seal / h, Math.min(.63, seal / h + .25), 1 - v);
    const opening = !folded && step === 1 ? depth * .34 * cross * (1 - smooth(0, .28, v)) : 0;
    const swell = step === 2 ? depth / 2 * cross * longitudinal : 0;
    const edging = Math.min(w, h, 1) * .04 * (folded ? smooth(0, .04, 1 - v) : 1);
    return [w * (u - .5), h * (v - .5), sign * (opening + swell + edging)];
  };
  const seam = (u,v) => u < seal / w || u > 1 - seal / w || v < seal / h ||
    !folded && v > 1 - seal / h ? seamFilm : undefined;
  addSurface('лицо', front, xs, frontRows, (step,u,v)=>skin(step,u,v,1), { material: seam });
  if (folded) {
    // At v=0 the back is attached to the bottom fold. The design file intentionally rotates back text 180°.
    const rows = frontRows.map(v => 1 - v).reverse();
    addSurface('оборот', rear, xs, rows, (step,u,v) => {
      if (step === 2) return skin(step,u,1-v,-1);
      const [y, z] = rotate(h * v, 0, -156);
      return [w * (u - .5), h / 2 + y, z];
    }, { material: (u,v)=>seam(u,1-v),
      anchors: anchor(rear, [[0, h / 2, 0, { rx: -156 }], [0, h / 2, 0, { rx: -180 }]], 0) });
  } else {
    addSurface('оборот', rear, xs, frontRows, (step,u,v)=>skin(step,1-u,v,-1), { material: seam,
      anchors: anchor(rear, [[0, 0, 0, { ry: 180 }], [0, 0, 0, { ry: 180 }]]) });
  }
  return model;
}

function integrate(from, to, sample) {
  const interval = (to - from) / 12;
  let sum = 0;
  for (let i = 0; i <= 12; i++) {
    const weight = i === 0 || i === 12 ? 1 : i % 2 ? 4 : 2;
    sum += weight * sample(from + i * interval);
  }
  return sum * interval / 3;
}

function membraneX(u, w, amplitude) {
  // Keep the length of the horizontal material line while curving it into depth.
  const ratio = amplitude * Math.PI / w;
  return w * integrate(.5,u,t=>Math.sqrt(1 - (ratio * Math.cos(Math.PI * t)) ** 2));
}

function projectedHeight(v, h, section, sections = []) {
  // Inclining the seam in X or Z shortens its projected height without stretching the film.
  const projected=t=>{
    const a=clamp(t-.00005,0,1),b=clamp(t+.00005,0,1);
    const left=section(a),right=section(b);
    const slope=Math.hypot(right[0]-left[0],right[1]-left[1])/(b-a);
    return Math.sqrt(Math.max((h*.15)**2,h*h-slope*slope));
  };
  let top=v,distance=0;
  for (const stop of [...sections,1]) {
    if (stop<=top) continue;
    distance+=integrate(top,stop,projected);
    top=stop;
  }
  return h/2-distance;
}


function standUp(id, p, paths) {
  const { w, h, d, seal } = p;
  const steps = ['Развёртка', 'Совместить боковые швы и сложить донную вставку',
    'Раскрыть донную складку', 'Наполнить и закрыть верх'];
  const depth = Math.min(d, w * .60,h * .72);
  const note = id === 'abc-handle'
    ? 'Условно наполненный стоячий пакет. Основание раскрывается по донной складке. Точная вырубка ручки требует чертежа поставщика.'
    : 'Условно наполненный дойпак. Лицо и оборот соединены боковыми швами, донная W-складка раскрывается. Наполнение и плёнка меняют силуэт.';
  const limit = depth < d ? ' При широкой вставке раскрытие в 3D ограничено шириной плёнки.' : '';
  const { addSurface, anchor, model } = buildModel(paths, Math.max(w, h, d), steps, note + limit);
  const [front, back, base] = paths.map(sizeOf);
  const opening = id === 'abc-doy-window' && box(p.windowX / w, p.windowY / h, p.windowW / w, p.windowH / h);
  const xs = knots(bodyColumns, .125, .375, .625, .875, seal / w, 1 - seal / w,
    opening ? [opening.left, opening.left + opening.width] : []);
  const backXs = xs.map(u => 1 - u).reverse();
  const zs = opening ? [opening.top, opening.top + opening.height] : [];
  const zipper = zipperBand(h, seal, p.zip);
  const ys = knots(bands(seal / h), zs, zipper);
  const curve = (step, v) => {
    const phi = [0, .075, .74, 1][step];
    const lip = step === 2 ? .16 : step === 3 ? .006 : .042;
    return blend(lip, phi, smooth(seal / h, Math.min(.9, seal / h + .65), v));
  };
  const membranes = Array.from({ length: steps.length },()=>new Map());
  const shell = (step, u, v, sign) => {
    const cache=membranes[step], key=u+','+v;
    if (!cache.has(key)) {
      const section=t=>{
        const amplitude=depth / 2 * curve(step,t);
        return [membraneX(u,w,amplitude),edge(u)*amplitude];
      };
      const [x,z]=section(v);
      cache.set(key,[x,projectedHeight(v,h,section),z]);
    }
    const [x,y,z]=cache.get(key);
    return [x,y,sign*z];
  };
  const material = (u,v) => u < seal / w || u > 1 - seal / w || v < seal / h ? seamFilm :
    v > zipper[0] && v < zipper[1] ? zipperFilm : undefined;
  addSurface('лицо', front, xs, ys, (step,u,v)=>shell(step,u,v,1), {
    material: (u,v) => opening && u > opening.left && u < opening.left + opening.width &&
      v > opening.top && v < opening.top + opening.height ? windowFilm : material(u,v),
  });
  addSurface('оборот', back, backXs, ys, (step,u,v)=>shell(step,1-u,v,-1), {
    material, anchors: anchor(back, Array.from({ length: 3 }, () => [0, 0, 0, { ry: 180 }])),
  });
  addSurface('донная-складка', base, xs, gussetColumns, (step,u,v) => {
    const [x, , z] = shell(step,u,1,1);
    const lift = [0, Math.min(depth * .45,h * .45), depth * .105, depth * .055][step] * edge(u);
    return [x, h / 2 - lift * (1 - Math.abs(2 * v - 1)), z * (1 - 2 * v)];
  }, { tint: sideFilm, anchors: anchor(base, Array.from({ length: 3 }, () => [0, h / 2, 0, { rx: -90 }])) });
  return model;
}

export function flexibleAssembly(id, p, paths) {
  switch (id) {
    case 'sachet-3': case 'sachet-4': return pillow(id, p, paths);
    case 'abc-quad': case 'abc-stabilo': return rectangularPouch(id, p, paths);
    case 'abc-doy': case 'abc-doy-window': case 'abc-handle': return standUp(id, p, paths);
    case 'abc-center': case 'flowpack-lap': case 'paperbag-gusset': return tubularPouch(id, p, paths);
  }
  return undefined;
}
