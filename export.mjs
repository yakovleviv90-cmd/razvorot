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
  dimension: { title: 'Размеры', color: '#555b62', width: 0.18 },
  annotation: { title: 'Названия панелей', color: '#5e5e55', width: 0.17 },
};
export const defaultLayers = Object.keys(roles);
export const productionLayers = ['cut', 'print', 'crease', 'seam', 'noPrint', 'glue'];
const belowArtwork = role => ['guide','grid','safe','annotation'].includes(role);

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
    const style=roles[role], settings=geometry.printColor?.technical?.[role];
    if (!paths.length) return [];
    return [{role,paths,...style,title:settings?.label||style.title,width:settings?.width??style.width}];
  });
}

function pageFor(geometry, layers) {
  if (!layers.length && !geometry.artwork?.length) throw new RangeError('В экспорте должен быть хотя бы один слой.');
  if (geometry.sourcePage) return geometry.sourcePage;
  const b = bounds(geometry.paths);
  const pad = 5;
  return { ...b, x: b.left - pad, y: b.top - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
}

export function exportPage(geometry,chosen) {
  return pageFor(geometry,layersFor(geometry,chosen));
}

function artworkSvg(artwork, page) {
  const clips = new Map();
  const content = artwork.map(item => {
    let clip = '';
    if (item.clip) {
      if (!clips.has(item.clip)) clips.set(item.clip, 'art-clip-' + clips.size);
      clip = ' clip-path="url(#' + clips.get(item.clip) + ')"';
    }
    return '<path fill="' + xml(item.color) + '" fill-rule="' + (item.evenOdd ? 'evenodd' : 'nonzero') +
      '" d="' + pathData(item.commands) + '"' + clip + '/>';
  }).join('\n');
  const definitions = clips.size ? '<defs id="artwork-clips">' + [...clips].map(([commands,id]) =>
    '<clipPath id="' + id + '"><path d="' + pathData(commands) + '"/></clipPath>').join('') + '</defs>\n' : '';
  return definitions + '<g id="artwork" inkscape:groupmode="layer" inkscape:label="Дизайн" transform="translate(' +
    number(-page.x) + ' ' + number(-page.y) + ')">' + content + '</g>\n';
}

export function makeSvg(geometry, chosen = defaultLayers) {
  const layers = layersFor(geometry, chosen);
  const page = pageFor(geometry, layers);
  const group = ({ role, title, paths, color, width, dash }) => [
    '<g id="' + role + '" inkscape:groupmode="layer" inkscape:label="' + xml(title) + '" sodipodi:insensitive="true" fill="none" stroke="' +
      xml(geometry.printColor?.technical?.[role]?.paint?.hex ?? color) + '" stroke-width="' + width + '" transform="translate(' + number(-page.x) + ' ' + number(-page.y) + ')"' +
      (dash ? ' stroke-dasharray="' + dash.join(' ') + '"' : '') + '>',
    ...paths.map(p => '<path d="' + pathData(p.commands) + '"/>'),
    '</g>',
  ].join('\n');
  const renderLayers = lower => layers.filter(({role}) => belowArtwork(role)===lower).map(group).join('\n');
  const underlays=renderLayers(true);
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ' +
    'xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" width="' + number(page.width) +
    'mm" height="' + number(page.height) + 'mm" viewBox="0 0 ' + number(page.width) + ' ' + number(page.height) +
    '"' + (geometry.artwork?.length ? ' data-razvorot-artwork="1"' : '') + '>\n' +
    '<title>' + xml(geometry.title) + '</title>\n' + (underlays ? underlays+'\n' : '') +
    (geometry.artwork?.length ? artworkSvg(geometry.artwork, page) :
      geometry.designLayer===false ? '' : '<g id="artwork" inkscape:groupmode="layer" inkscape:label="Дизайн"/>\n') +
    renderLayers(false) + '\n</svg>\n';
}

function utf16hex(s) {
  return '<FEFF' + s.split('').map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '>';
}

function pdfColor(hex) {
  return hex.match(/[0-9a-f]{2}/gi).map(pair => number(parseInt(pair, 16) / 255)).join(' ');
}

function pdfName(value) {
  return '/' + Array.from(new TextEncoder().encode(value), byte => {
    const character = String.fromCharCode(byte);
    return /[A-Za-z0-9_.-]/.test(character) ? character : '#' + byte.toString(16).padStart(2, '0').toUpperCase();
  }).join('');
}

function pdfPercent(value) {
  if (!Number.isFinite(value) || value < 0 || value > 100) throw new RangeError('Значение печатной краски должно быть от 0 до 100%.');
  return number(value / 100);
}

function pdfPaintResources() {
  const spots = new Map();
  function color(hex, paint, stroke = false) {
    if (!paint || paint.kind==='rgb') return pdfColor(paint?.hex ?? hex) + (stroke ? ' RG' : ' rg');
    if (!Array.isArray(paint.values) || paint.values.length !== 4) throw new TypeError('Для CMYK нужны четыре компонента.');
    const alternate = paint.values.map(pdfPercent).join(' ');
    if (paint.kind === 'cmyk') return alternate + (stroke ? ' K' : ' k');
    if (paint.kind !== 'spot' || typeof paint.name !== 'string' || !paint.name.trim() ||
        /[\u0000-\u001f\u007f]/.test(paint.name) || ['All','None'].includes(paint.name)) {
      throw new TypeError('Недопустимое имя смесевой краски.');
    }
    const ink = pdfName(paint.name);
    if (!spots.has(ink)) spots.set(ink, { resource:'/Spot' + spots.size, alternate });
    const spot = spots.get(ink);
    if (spot.alternate !== alternate) throw new RangeError('У одной смесевой краски должны совпадать значения CMYK.');
    return spot.resource + (stroke ? ' CS ' : ' cs ') + pdfPercent(paint.tint) + (stroke ? ' SCN' : ' scn');
  }
  function dictionary(overprint) {
    const separations = [...spots].map(([ink, { resource, alternate }]) => resource + ' [/Separation ' + ink +
      ' /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [' + alternate + '] /N 1 >>]');
    return (separations.length ? ' /ColorSpace << ' + separations.join(' ') + ' >>' : '') +
      (overprint ? ' /ExtGState << /InkOverprint << /Type /ExtGState /OP true /op true /OPM 1 >> >>' : '');
  }
  return { color, dictionary };
}

function pdfOutputIntent(profile, profileObject) {
  const raw = atob(profile.data);
  if (raw.length < 128 || raw.slice(16, 20) !== 'CMYK' || raw.slice(36, 40) !== 'acsp') {
    throw new TypeError('Для печати нужен корректный CMYK ICC-профиль.');
  }
  const table=Array.from({length:256},(_,byte)=>byte.toString(16).padStart(2,'0'));
  const blocks=[];
  for (let offset=0;offset<raw.length;offset+=8192) {
    let line='';
    for (let index=offset;index<Math.min(offset+8192,raw.length);index++) line+=table[raw.charCodeAt(index)];
    blocks.push(line);
  }
  const hex=blocks.join('\n')+'>\n';
  const condition = profile.condition || profile.name || 'CMYK';
  return {
    entry: ' /OutputIntents [<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier ' + utf16hex(condition) +
      ' /Info ' + utf16hex(profile.name || condition) + ' /DestOutputProfile ' + profileObject + ' 0 R >>]',
    object: '<< /N 4 /Alternate /DeviceCMYK /Filter /ASCIIHexDecode /Length ' + hex.length + ' >>\nstream\n' + hex + 'endstream',
  };
}

const operators = { M: 'm', L: 'l', C: 'c', Z: 'h' };
const pointsPerMillimetre = 72 / 25.4;

export function makePdf(geometry, chosen = defaultLayers) {
  const layers = layersFor(geometry, chosen);
  const page = pageFor(geometry, layers);
  const scale = pointsPerMillimetre;
  const toPoints = mm => number(mm * scale);
  const refs = layers.map((_, i) => (5 + i) + ' 0 R');
  const art = geometry.artwork ?? [];
  const hasDesign=art.length>0 || geometry.designLayer!==false;
  const design = (5 + layers.length) + ' 0 R';
  const props = layers.map(({ role }, i) => '/' + role + ' ' + refs[i]).join(' ');
  function pdfCommand([type, ...coordinates]) {
    const v = coordinates.map((coordinate, i) => i % 2 ? page.y + page.height - coordinate : coordinate - page.x);
    return (v.length ? v.map(toPoints).join(' ') + ' ' : '') + operators[type];
  }
  const paints = pdfPaintResources();
  const technical = geometry.printColor?.technical;
  const overprint = layers.some(({role}) => technical?.[role]?.overprint === true);
  const profile = geometry.printColor?.profile;
  const outputIntent = profile ? pdfOutputIntent(profile, 5 + layers.length + Number(hasDesign)) : null;
  const artStream = art.length ? ['/OC /artwork BDC', ...art.flatMap(item => [
    'q', ...(item.clip ? [...item.clip.map(pdfCommand), 'W n'] : []),
    paints.color(item.color, item.paint), ...item.commands.map(pdfCommand), item.evenOdd ? 'f*' : 'f', 'Q',
  ]), 'EMC', ''].join('\n') : '';
  const layerStream = ({ role, paths, color, width, dash = [] }) => [
    '/OC /' + role + ' BDC', 'q', ...(technical?.[role]?.overprint === true ? ['/InkOverprint gs'] : []),
    paints.color(color, technical?.[role]?.paint, true), toPoints(width) + ' w',
    '[' + dash.map(toPoints).join(' ') + '] 0 d', '1 J 1 j',
    ...paths.flatMap(({ commands }) => [
      ...commands.map(pdfCommand),
      'S',
    ]),
    'Q', 'EMC',
  ].join('\n')+'\n';
  const pdfPaths=layers.filter(({role})=>belowArtwork(role)).map(layerStream).join('') + artStream +
    layers.filter(({role})=>!belowArtwork(role)).map(layerStream).join('');
  const allRefs = (hasDesign ? [...refs, design] : refs).join(' ');
  const items = [
    '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [' + allRefs + '] /D << /Order [' + allRefs +
      '] /Locked [' + refs.join(' ') + '] >> >>' + (outputIntent?.entry ?? '') + ' >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + toPoints(page.width) + ' ' + toPoints(page.height) +
      '] /Resources << /Properties << ' + props + (art.length ? ' /artwork ' + design : '') +
      ' >>' + paints.dictionary(overprint) + ' >> /Contents 4 0 R >>',
    '<< /Length ' + pdfPaths.length + ' >>\nstream\n' + pdfPaths + 'endstream',
    ...(hasDesign ? [...layers.map(l => l.title), 'Дизайн'] : layers.map(l=>l.title))
      .map(title => '<< /Type /OCG /Name ' + utf16hex(title) + ' >>'),
    ...(outputIntent ? [outputIntent.object] : []),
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
