export function path(role, commands) {
  return { role, commands };
}

export function poly(role, points, closed = true) {
  const commands = points.map(([x, y], i) => [i ? 'L' : 'M', x, y]);
  if (closed) commands.push(['Z']);
  return path(role, commands);
}

export function line(role, x1, y1, x2, y2) {
  return poly(role, [[x1, y1], [x2, y2]], false);
}

export function rect(role, x, y, w, h, r = 0) {
  if (!r) return poly(role, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
  const a = x + w, b = y + h, c = r * 0.5522847498307936;
  return path(role, [
    ['M', x + r, y], ['L', a - r, y], ['C', a - r + c, y, a, y + r - c, a, y + r],
    ['L', a, b - r], ['C', a, b - r + c, a - r + c, b, a - r, b],
    ['L', x + r, b], ['C', x + r - c, b, x, b - r + c, x, b - r],
    ['L', x, y + r], ['C', x, y + r - c, x + r - c, y, x + r, y], ['Z'],
  ]);
}

export function ellipse(role, x, y, rx, ry) {
  const point = t => [x + rx * Math.cos(t), y + ry * Math.sin(t)];
  const tangent = t => [-rx * Math.sin(t), ry * Math.cos(t)];
  return path(role, [['M', x + rx, y], ...arc(point, tangent, 0, Math.PI * 2), ['Z']]);
}

export function arc(point, tangent, start, end) {
  const n = Math.ceil(Math.abs(end - start) / (Math.PI / 8));
  if (!n) return [];
  const step = (end - start) / n;
  const scale = 4 / 3 * Math.tan(step / 4);
  return Array.from({ length: n }, (_, i) => {
    const a = start + i * step, b = a + step;
    const p = point(a), q = point(b), u = tangent(a), v = tangent(b);
    return ['C', p[0] + scale * u[0], p[1] + scale * u[1], q[0] - scale * v[0], q[1] - scale * v[1], ...q];
  });
}

function cubicAt(a, b, c, d, t) {
  const s = 1 - t;
  return s ** 3 * a + 3 * s ** 2 * t * b + 3 * s * t ** 2 * c + t ** 3 * d;
}

function cubicExtrema(a, b, c, d) {
  const p = -a + 3 * b - 3 * c + d, q = 2 * (a - 2 * b + c), r = b - a;
  const discriminant = q * q - 4 * p * r;
  const roots = Math.abs(p) < 1e-10
    ? (Math.abs(q) < 1e-10 ? [] : [-r / q])
    : (discriminant < 0 ? [] : [(-q + Math.sqrt(discriminant)) / (2 * p), (-q - Math.sqrt(discriminant)) / (2 * p)]);
  return roots.filter(t => t > 0 && t < 1).map(t => cubicAt(a, b, c, d, t));
}

export function bounds(paths) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  function add(x, y) {
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  for (const { commands } of paths) {
    let point;
    for (const [type, ...v] of commands) {
      if (type === 'Z') continue;
      const end = v.slice(-2);
      add(...end);
      if (type === 'C') {
        for (const x of cubicExtrema(point[0], v[0], v[2], v[4])) add(x, end[1]);
        for (const y of cubicExtrema(point[1], v[1], v[3], v[5])) add(end[0], y);
      }
      point = end;
    }
  }
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

export function requireFit(condition, message) {
  if (!condition) throw new RangeError(message);
}

export function artworkRect(paths, x, y, w, h, radius, bleed, safe) {
  if (bleed) paths.push(rect('bleed', x - bleed, y - bleed, w + bleed * 2, h + bleed * 2, radius ? radius + bleed : 0));
  if (safe) {
    requireFit(w > safe * 2 && h > safe * 2, 'Безопасное поле не помещается внутри детали.');
    paths.push(rect('safe', x + safe, y + safe, w - safe * 2, h - safe * 2, Math.max(radius - safe, 0)));
  }
}

const geometryEpsilon = 1e-6;
const pointDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const midpoint = (a, b) => a.map((v, i) => (v + b[i]) / 2);

function cross(a, b, point) {
  return (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
}

function flattenCurve(a, b, c, d, points, depth = 0) {
  const length = pointDistance(a, d);
  const run = pointDistance(a, b) + pointDistance(b, c) + pointDistance(c, d);
  const departure = Math.max(Math.abs(cross(a, d, b)), Math.abs(cross(a, d, c)));
  if (depth === 10 || (run - length <= 0.02 && departure <= 0.02 * length)) {
    points.push(d);
    return;
  }
  const ab = midpoint(a, b), bc = midpoint(b, c), cd = midpoint(c, d);
  const p = midpoint(ab, bc), q = midpoint(bc, cd), m = midpoint(p, q);
  flattenCurve(a, ab, p, m, points, depth + 1);
  flattenCurve(m, q, cd, d, points, depth + 1);
}

function cutEdges(paths) {
  const edges = [];
  function finish(points, closed) {
    const subpath = [];
    for (let i = 1; i < (points?.length ?? 0); i++) {
      const a = points[i - 1], b = points[i];
      if (pointDistance(a, b) <= geometryEpsilon) continue;
      subpath.push({ a, b, i: subpath.length, id: subpath, closed,
        left: Math.min(a[0], b[0]), right: Math.max(a[0], b[0]),
        top: Math.min(a[1], b[1]), bottom: Math.max(a[1], b[1]) });
    }
    edges.push(...subpath);
  }
  for (const { commands } of paths) {
    let points;
    for (const [type, ...v] of commands) {
      if (type === 'M') {
        finish(points, false);
        points = [v];
      } else if (type === 'Z') {
        points.push(points[0]);
        finish(points, true);
        points = [points[0]];
      } else if (type === 'C') {
        flattenCurve(points.at(-1), v.slice(0, 2), v.slice(2, 4), v.slice(4), points);
      } else {
        points.push(v);
      }
      requireFit((points?.length ?? 0) <= 12000, 'Контур реза слишком сложен для проверки.');
    }
    finish(points, false);
    requireFit(edges.length <= 12000, 'Слишком много участков реза для проверки.');
  }
  return edges;
}

function edgesConflict(a, b) {
  if (a.bottom < b.top - geometryEpsilon || b.bottom < a.top - geometryEpsilon ||
      b.right < a.left - geometryEpsilon) return false;
  const adjacent = a.id === b.id && (Math.abs(a.i - b.i) === 1 ||
    (a.closed && Math.abs(a.i - b.i) === a.id.length - 1));
  const loose = edge => edge.closed ? [] : [
    ...(edge.i === 0 ? [edge.a] : []),
    ...(edge.i === edge.id.length - 1 ? [edge.b] : []),
  ];
  const joint = a.id !== b.id && loose(a).some(p => loose(b).some(q => pointDistance(p, q) <= geometryEpsilon));
  const p = pointDistance(a.a, a.b), q = pointDistance(b.a, b.b);
  const side = (u, v, t, len) => {
    const deviation = cross(u, v, t) / len;
    return Math.abs(deviation) <= geometryEpsilon ? 0 : Math.sign(deviation);
  };
  const ab = [side(a.a, a.b, b.a, p), side(a.a, a.b, b.b, p)];
  const ba = [side(b.a, b.b, a.a, q), side(b.a, b.b, a.b, q)];
  if (ab.every(s => s === 0) && ba.every(s => s === 0)) {
    const overlap = Math.abs(a.a[0] - a.b[0]) >= Math.abs(a.a[1] - a.b[1])
      ? Math.min(a.right, b.right) - Math.max(a.left, b.left)
      : Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    requireFit(overlap <= geometryEpsilon, 'Обнаружены совпадающие участки реза.');
    return !adjacent && !joint && overlap >= -geometryEpsilon;
  }
  return !adjacent && !joint && ab[0] * ab[1] <= 0 && ba[0] * ba[1] <= 0;
}

function cubicByAxis(curve, axis, t) {
  return cubicAt(...curve.map(p => p[axis]), t);
}

function derivative([a, b, c, d], axis, t) {
  return 3 * ((1 - t) ** 2 * (b[axis] - a[axis]) +
    2 * (1 - t) * t * (c[axis] - b[axis]) + t ** 2 * (d[axis] - c[axis]));
}

function cubicSection(curve, start, end) {
  const step = (end - start) / 3;
  const p = [0, 1].map(axis => cubicByAxis(curve, axis, start));
  const q = [0, 1].map(axis => cubicByAxis(curve, axis, end));
  return [p, p.map((v, axis) => v + step * derivative(curve, axis, start)),
    q.map((v, axis) => v - step * derivative(curve, axis, end)), q];
}

function parametersAt(curve, target) {
  const extent = axis => Math.max(...curve.map(p => p[axis])) - Math.min(...curve.map(p => p[axis]));
  const axis = extent(0) >= extent(1) ? 0 : 1;
  const [a, b, c, d] = curve.map(p => p[axis]);
  const p = -a + 3 * b - 3 * c + d, q = 2 * (a - 2 * b + c), r = b - a;
  const disc = q * q - 4 * p * r;
  const roots = Math.abs(p) < 1e-10
    ? (Math.abs(q) < 1e-10 ? [] : [-r / q])
    : (disc < 0 ? [] : [(-q + Math.sqrt(disc)) / (2 * p), (-q - Math.sqrt(disc)) / (2 * p)]);
  const edges = [0, ...roots.filter(t => t > 0 && t < 1).sort((a, b) => a - b), 1];
  const points = [];
  for (let i = 1; i < edges.length; i++) {
    let lo = edges[i - 1], hi = edges[i];
    const u = cubicByAxis(curve, axis, lo), v = cubicByAxis(curve, axis, hi), aim = target[axis];
    if (aim < Math.min(u, v) - geometryEpsilon || aim > Math.max(u, v) + geometryEpsilon) continue;
    for (let j = 0; j < 42; j++) {
      const m = (lo + hi) / 2;
      if ((cubicByAxis(curve, axis, m) < aim) === (u < v)) lo = m;
      else hi = m;
    }
    const t = (lo + hi) / 2;
    if (pointDistance([cubicByAxis(curve, 0, t), cubicByAxis(curve, 1, t)], target) <= geometryEpsilon) points.push(t);
  }
  return points;
}

function overlappingCurves(a, b) {
  const common = [
    ...[0, 1].flatMap(t => parametersAt(b, a[t * 3]).map(u => [t, u])),
    ...[0, 1].flatMap(t => parametersAt(a, b[t * 3]).map(u => [u, t])),
  ];
  for (let i = 0; i < common.length; i++) {
    const [a0, b0] = common[i];
    for (const [a1, b1] of common.slice(i + 1)) {
      if (Math.abs(a1 - a0) < 1e-7 || Math.abs(b1 - b0) < 1e-7) continue;
      const firstPart = cubicSection(a, a0, a1), secondPart = cubicSection(b, b0, b1);
      if (firstPart.every((p, index) => pointDistance(p, secondPart[index]) <= geometryEpsilon)) return true;
    }
  }
  return false;
}

export const maxDrawingSize = 4900;

export function assertGeometry(paths) {
  requireFit(paths.length > 0, 'Нет контуров для экспорта.');
  const segments = new Set(), curves = [];
  for (const item of paths.filter(p => p.role === 'cut')) {
    let current, start;
    for (const [op, ...v] of item.commands) {
      if (op === 'M') {
        start = current = v;
        continue;
      }
      const target = op === 'Z' ? start : v.slice(-2);
      if (op === 'Z' && target.every((n, i) => Math.abs(n - current[i]) < 1e-7)) continue;
      const forward = [...current, ...v.slice(0, -2), ...target].map(n => (+n.toFixed(7)).toString()).join(',');
      const reverse = [...target, ...(op === 'C' ? [...v.slice(2, 4), ...v.slice(0, 2)] : []), ...current]
        .map(n => (+n.toFixed(7)).toString()).join(',');
      const key = forward < reverse ? forward : reverse;
      requireFit(!segments.has(key), 'Обнаружен повторный участок реза.');
      segments.add(key);
      if (op === 'C') {
        const curve = [current, v.slice(0, 2), v.slice(2, 4), target];
        const x = curve.map(p => p[0]), y = curve.map(p => p[1]);
        curves.push({ curve, left: Math.min(...x), right: Math.max(...x), top: Math.min(...y), bottom: Math.max(...y) });
      }
      current = target;
    }
  }
  const b = bounds(paths);
  requireFit([b.left, b.top, b.width, b.height].every(Number.isFinite) && b.width > 0 && b.height > 0, 'Габариты чертежа недопустимы.');
  requireFit(b.width <= maxDrawingSize && b.height <= maxDrawingSize, 'Габарит развёртки превышает ' + maxDrawingSize + ' мм.');
  curves.sort((a, b) => a.left - b.left);
  let curveChecks = 0;
  for (let i = 0; i < curves.length; i++) {
    const first = curves[i];
    for (let j = i + 1; j < curves.length && curves[j].left <= first.right + geometryEpsilon; j++) {
      const second = curves[j];
      if (first.bottom < second.top - geometryEpsilon || second.bottom < first.top - geometryEpsilon) continue;
      requireFit(++curveChecks <= 25_000, 'Слишком много близких кривых реза. Упрости контур.');
      requireFit(!overlappingCurves(first.curve, second.curve), 'Обнаружены совпадающие участки кривых реза.');
    }
  }
  const edges = cutEdges(paths.filter(p => p.role === 'cut')).sort((a, b) => a.left - b.left);
  let edgeChecks = 0;
  for (let i = 0; i < edges.length; i++) {
    const first = edges[i];
    for (let j = i + 1; j < edges.length && edges[j].left <= first.right + geometryEpsilon; j++) {
      requireFit(++edgeChecks <= 2_000_000, 'Слишком много близких участков реза. Упрости контур.');
      requireFit(!edgesConflict(first, edges[j]), 'Линии реза пересекаются или касаются.');
    }
  }
  return b;
}
