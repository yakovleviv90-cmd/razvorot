import { bounds } from './geometry.mjs';

export const roles = {
  cut: { title: 'Рез', color: '#181811', width: 0.26 },
  print: { title: 'Контур оформления', color: '#181811', width: 0.26 },
  crease: { title: 'Биговка', color: '#263ce0', width: 0.22, dash: [3, 1.8] },
  seam: { title: 'Шов и зоны без печати', color: '#a25015', width: 0.18, dash: [2, 1.6] },
  noPrint: { title: 'Зона без печати', color: '#80511f', width: 0.18, dash: [2, 1.6] },
  glue: { title: 'Клей', color: '#946000', width: 0.18, dash: [2, 1.6] },
  bleed: { title: 'Вылет', color: '#b44132', width: 0.16, dash: [2.4, 1.7] },
  safe: { title: 'Безопасная зона', color: '#337551', width: 0.16, dash: [2.4, 1.7] },
  grid: { title: 'Сетка по форме', color: '#52629a', width: 0.14, dash: [1, 1.3] },
  guide: { title: 'Служебные линии', color: '#69717b', width: 0.16, dash: [1, 1.4] },
  annotation: { title: 'Названия и размеры панелей', color: '#5e5e55', width: 0.17 },
};
export const defaultLayers = Object.keys(roles);
export const productionLayers = ['cut', 'print', 'crease', 'seam', 'noPrint', 'glue'];

export function number(value) {
  if (Math.abs(value) < 0.00000005) return '0';
  return value.toFixed(7).replace(/0+$/, '').replace(/\.$/, '');
}

function xml(value) {
  return String(value).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'}[c]));
}

export function pathData(commands) {
  return commands.map(([type, ...coordinates]) => type + (coordinates.length ? ' ' + coordinates.map(number).join(' ') : '')).join(' ');
}

function layersFor(geometry, chosen) {
  return chosen.flatMap(role => {
    const paths = geometry.paths.filter(p => p.role === role);
    return paths.length ? [{ role, paths, ...roles[role] }] : [];
  });
}

function pageFor(geometry, layers) {
  if (!layers.length) throw new RangeError('В экспорте должен быть хотя бы один слой.');
  if (geometry.sourcePage) return geometry.sourcePage;
  const b = bounds(geometry.paths);
  const pad = 5;
  return { ...b, x: b.left - pad, y: b.top - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
}

export function makeSvg(geometry, chosen = defaultLayers) {
  const layers = layersFor(geometry, chosen);
  const page = pageFor(geometry, layers);
  const grouped = layers.map(({ role, title, paths, color, width, dash }) => [
    '<g id="' + role + '" inkscape:groupmode="layer" inkscape:label="' + xml(title) + '" sodipodi:insensitive="true" fill="none" stroke="' +
      color + '" stroke-width="' + width + '" transform="translate(' + number(-page.x) + ' ' + number(-page.y) + ')"' +
      (dash ? ' stroke-dasharray="' + dash.join(' ') + '"' : '') + '>',
    ...paths.map(p => '<path d="' + pathData(p.commands) + '"/>'),
    '</g>',
  ].join('\n')).join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ' +
    'xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" width="' + number(page.width) +
    'mm" height="' + number(page.height) + 'mm" viewBox="0 0 ' + number(page.width) + ' ' + number(page.height) + '">\n' +
    '<title>' + xml(geometry.title) + '</title>\n' +
    '<g id="artwork" inkscape:groupmode="layer" inkscape:label="Дизайн"/>\n' +
    grouped + '\n</svg>\n';
}

function utf16hex(s) {
  return '<FEFF' + s.split('').map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '>';
}

function pdfColor(hex) {
  return hex.match(/[0-9a-f]{2}/gi).map(pair => number(parseInt(pair, 16) / 255)).join(' ');
}

const operators = { M: 'm', L: 'l', C: 'c', Z: 'h' };
const pointsPerMillimetre = 72 / 25.4;

export function makePdf(geometry, chosen = defaultLayers) {
  const layers = layersFor(geometry, chosen);
  const page = pageFor(geometry, layers);
  const scale = pointsPerMillimetre;
  const toPoints = mm => number(mm * scale);
  const refs = layers.map((_, i) => (5 + i) + ' 0 R');
  const design = (5 + layers.length) + ' 0 R';
  const props = layers.map(({ role }, i) => '/' + role + ' ' + refs[i]).join(' ');
  const pdfPaths = layers.map(({ role, paths, color, width, dash = [] }) => [
    '/OC /' + role + ' BDC', 'q', pdfColor(color) + ' RG', toPoints(width) + ' w',
    '[' + dash.map(toPoints).join(' ') + '] 0 d', '1 J 1 j',
    ...paths.flatMap(({ commands }) => [
      ...commands.map(([type, ...v]) => {
        const adjusted = v.map((coordinate, i) => i % 2 ? page.y + page.height - coordinate : coordinate - page.x);
        return (adjusted.length ? adjusted.map(toPoints).join(' ') + ' ' : '') + operators[type];
      }),
      'S',
    ]),
    'Q', 'EMC',
  ].join('\n')).join('\n') + '\n';
  const allRefs = [...refs, design].join(' ');
  const items = [
    '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [' + allRefs + '] /D << /Order [' + allRefs +
      '] /Locked [' + refs.join(' ') + '] >> >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + toPoints(page.width) + ' ' + toPoints(page.height) +
      '] /Resources << /Properties << ' + props + ' >> >> /Contents 4 0 R >>',
    '<< /Length ' + pdfPaths.length + ' >>\nstream\n' + pdfPaths + 'endstream',
    ...[...layers.map(l => l.title), 'Дизайн'].map(title => '<< /Type /OCG /Name ' + utf16hex(title) + ' >>'),
    '<< /Title ' + utf16hex(geometry.title) + ' /Creator (Razvorot) >>',
  ];
  let output = '%PDF-1.6\n';
  const offsets = [0];
  for (const [i, body] of items.entries()) {
    offsets.push(output.length);
    output += (i + 1) + ' 0 obj\n' + body + '\nendobj\n';
  }
  const start = output.length;
  output += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n' +
    offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R /Info ' + items.length + ' 0 R >>\nstartxref\n' + start + '\n%%EOF\n';
  return new TextEncoder().encode(output);
}
