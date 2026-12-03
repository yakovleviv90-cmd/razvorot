import { bounds, line, path } from './geometry.mjs';
import { strokeText } from './panel-labels.mjs';

export function withMeasurements(geometry) {
  const subject = geometry.paths.filter(item => item.role === 'cut' || item.role === 'print');
  const box = subject.length ? bounds(subject) : geometry.area;
  const a = geometry.area;
  const size = Math.max(2.4, Math.min(7, Math.max(box.width, box.height) * .023));
  const y = a.top - size * 1.65, x = a.right + size * 1.65, tick = size * .30;
  const bottomText = strokeText(mm(box.width), box.left - size, y - size * 1.35, box.width + 2 * size, size, 'dimension');
  const rightText = strokeText(mm(box.height), -size, -size, box.height + 2 * size, size, 'dimension');
  const vertical = path('dimension', rightText.commands.map(([op,...coords]) => {
    const points = [];
    for (let i=0;i<coords.length;i+=2) points.push(x + 2 * size + coords[i+1], box.bottom - coords[i]);
    return [op,...points];
  }));
  const paths = [...geometry.paths,
    line('dimension',box.left,y,box.right,y),
    line('dimension',box.left,y-tick,box.left,y+tick),
    line('dimension',box.right,y-tick,box.right,y+tick), bottomText,
    line('dimension',x,box.top,x,box.bottom),
    line('dimension',x-tick,box.top,x+tick,box.top),
    line('dimension',x-tick,box.bottom,x+tick,box.bottom), vertical,
  ];
  return { ...geometry, paths, area:bounds(paths), sourcePage:undefined };
}

function mm(value) {
  return String(+value.toFixed(2)).replace('.',',') + ' мм';
}
