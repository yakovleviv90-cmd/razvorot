import { bounds, rect } from './geometry.mjs';
import { defaultFont, defaultFontId, googleFonts } from './artwork-fonts.mjs';
import { illustration, mapCommands, patternCommands, patterns } from './artwork-patterns.mjs';
import { printZones } from './artwork-zones.mjs';
import { wrapPrintClip } from './templates.mjs';
import { directionPlan } from './artwork-directions.mjs';
import { surfaceDirection } from './artwork-surface-directions.mjs';
import { cleanPrintColor, colorForExport, defaultPrintColor, outputInk, resolvePalette } from './print-color.mjs';
import { QrCode, QrSegment } from './artwork-qr.mjs';
import { styles } from './artwork-palettes.mjs';
import { panelDirection, panelPresets } from './artwork-panel-directions.mjs';
import { defaultLeading, leadingBlock, validateLeading } from './artwork-leading.mjs';
import { coffeeTemplate, coffeeFields, coffeeDesigns, coffeeDesign, coffeeDecoration, coffeeFaceSlots } from './coffee-design.mjs';
import { assignProductFields, demoLogo, fieldInPreset, studioExample, studioPattern, studioSystem, systemsForTemplate, warehouseContour, warehouseRibbon } from './artwork-studio.mjs';

export const artworkVersion = 1;
const generatedByGeometry = new WeakMap();
export { styles };

export const fields = [
  ['title','Название продукта',140], ['description','Короткое описание',260], ['details','Реквизиты и технический текст',680],
  ['manufacturer','Производитель',150], ['sku','Артикул',60],
  ['barcode','Цифры штрихкода',13], ['qr','Содержимое QR',330],
  ['batch','Партия',50], ['quantity','Количество',50],
  ...coffeeFields,
];
export const warehouse = id => id.startsWith('gost-9142-a');
export function presetsFor(id) {
  const layouts = composedPresets(id);
  return id === 'partition-grid' ? layouts : [...layouts,...panelPresets,{ id:'blank',name:'Бланк для заполнения' }];
}

function composedPresets(id) {
  if (id === 'partition-grid') return [{ id: 'plain', name: 'Чистая деталь' }];
  if (['gost-9142-a-1.1','gost-9142-a-1.3'].includes(id)) {
    return [{ id: 'repeat', name: 'Название на крышке' }, { id: 'info', name: 'Крышка и торец' }];
  }
  if (warehouse(id)) {
    const name = id.endsWith('2.4') ? 'Название на стенках' : 'Название на двух сторонах';
    const variants = [{ id: 'repeat', name }, { id: 'info', name: 'Название и складская отметка' }];
    if (id === 'gost-9142-a') variants.push({ id:'cover-contour', name:'Контур и диагональ' },
      { id:'warehouse-form', name:'Бланк и складской код' },
      { id:'cover-type', name:'Крупное название' }, { id:'cover-wrap', name:'Рисунок через сгиб' },
      { id:'cover-band', name:'Полоса вокруг короба' });
    return variants;
  }
  if (id==='abc-doy-window') return [{id:'repeat',name:'Название над окном'},{id:'info',name:'Лицо и информация'},
    {id:'pouch-story',name:'Окно в центре'}];
  if (id==='cup-artwork'||id==='label-cone') return [{id:'repeat',name:'Логотип и подпись'},{id:'info',name:'Логотип, узор и QR'},
    {id:'cup-orbit',name:'Полосы вокруг стакана'}];
  if (id===coffeeTemplate) return [
    {id:'repeat',name:'Название по центру'},{id:'info',name:'Название и информация'},
    ...coffeeDesigns.map(({id,name})=>({id,name})),
  ];
  return [{ id: 'repeat', name: 'Название по центру' }, { id: 'info', name: 'Название и информация' }];
}

export function defaultArtwork() {
  return {
    preset: 'info', style: 'plain', font: defaultFontId, bodyFont:'', showTech: true, barcodeType: 'ean13', manual: false,
    studio:'', demoFields:{}, leading:{}, guidePalette:'',
    content: Object.fromEntries(fields.map(([key]) => [key, ''])),
    enabled: Object.fromEntries(fields.map(([key]) => [key, true])),
    rotations: Object.fromEntries([...fields.map(([key]) => key),'blank'].map(key => [key,0])),
    logos: [], placements:{}, graphics: [], graphicTarget:'', titleScale:1, printColor:defaultPrintColor(), pattern: 'none', scale: 1, density: 1, rotation: 0, seed: 1, complexity: .7, color: '',
  };
}

export function applyArtworkFields(state,mapped,{demo=false,barcodeType}={}) {
  assignProductFields(state,fields,mapped,{demo});
  if (Object.hasOwn(mapped,'barcode')&&typeof mapped.barcode==='string'&&['ean8','ean13'].includes(barcodeType)) {
    state.barcodeType=barcodeType;
  }
  return state;
}

export function demoArtwork(id) {
  const example=studioExample(id),state=defaultArtwork();
  state.studio=example.system;
  state.preset=example.preset;
  state.style=example.style;
  state.showTech=true;
  state.leading={...defaultLeading};
  applyArtworkFields(state,example.content,{demo:true});
  if (example.mark) state.logos.push({name:'Учебный знак',xml:demoLogo,turn:0,on:true,demo:true});
  return state;
}

export function demoArtworkIssues(id,state) {
  if (!state) return [];
  const labels=fields.filter(([key])=>fieldInPreset(id,state.preset,key)&&state.enabled[key]&&
    state.demoFields?.[key]&&state.content[key]?.trim()).map(([,label])=>label);
  if (!['blank','warehouse-form'].includes(state.preset)&&id!=='partition-grid') {
    for (const asset of [...state.logos,...state.graphics]) if (asset.on&&asset.demo) labels.push(asset.name);
  }
  return labels.length ? ['Учебные данные в печати: '+labels.join(', ')+'. Замени их своими или выключи печать этих элементов.'] : [];
}

function bounded(value, fallback, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

export function quarterTurn(degrees) {
  return [0,90,180,270].includes(degrees) ? degrees : 0;
}

export function validateArtwork(value, id) {
  const clean = defaultArtwork();
  if (!value || typeof value !== 'object') return clean;
  for (const [key] of fields) {
    if (typeof value.content?.[key] === 'string') clean.content[key] = value.content[key];
    clean.enabled[key] = value.enabled?.[key] !== false;
    if (value.demoFields?.[key]===true) clean.demoFields[key]=true;
    clean.rotations[key] = quarterTurn(value.rotations?.[key]);
    if (isPanel(value.placements?.[key])) clean.placements[key]=value.placements[key];
  }
  clean.style = styles.some(style => style.id === value.style) ? value.style : clean.style;
  if (value.guidePalette===clean.style) clean.guidePalette=clean.style;
  if (systemsForTemplate(id).some(system=>system.id===value.studio)||id==='partition-grid'&&value.studio==='internal') clean.studio=value.studio;
  if (value.font && !googleFonts.some(item => item.id === value.font)) throw new Error('Шрифт сохранённого проекта отсутствует в каталоге.');
  clean.font = value.font || clean.font;
  if (value.bodyFont && !googleFonts.some(item=>item.id===value.bodyFont)) throw new Error('Шрифт основного текста отсутствует в каталоге.');
  clean.bodyFont=value.bodyFont||'';
  clean.preset = presetsFor(id).some(preset => preset.id === value.preset) ? value.preset : presetsFor(id)[0].id;
  clean.pattern = value.pattern === 'illustration' || patterns.some(item => item.id === value.pattern) ? value.pattern : clean.pattern;
  clean.color = typeof value.color === 'string' && /^#[a-f0-9]{6}$/i.test(value.color) ? value.color : '';
  clean.showTech = value.showTech !== false;
  clean.printColor=cleanPrintColor(value.printColor);
  clean.titleScale = bounded(value.titleScale, 1, .7, 1.4);
  clean.leading = validateLeading(value.leading);
  clean.graphicTarget = graphicTargetId(value.graphicTarget, '');
  clean.manual = value.manual === true;
  clean.rotations.blank = quarterTurn(value.rotations?.blank);
  clean.barcodeType = value.barcodeType === 'ean8' ? 'ean8' : 'ean13';
  clean.scale = bounded(value.scale, 1, .6, 2.5);
  clean.density = bounded(value.density, 1, .5, 1.5);
  clean.rotation = bounded(value.rotation, 0, 0, 359);
  clean.seed = Math.round(bounded(value.seed, 1, 0, 999999));
  clean.complexity = bounded(value.complexity, .7, 0, 1);
  if (Array.isArray(value.logos)) clean.logos = value.logos.slice(0, 3).map(logo => {
    if (typeof logo?.xml !== 'string' || logo.xml.length > 200000) throw new RangeError('Логотип в проекте повреждён или слишком велик.');
    return { name: typeof logo.name === 'string' ? logo.name.slice(0, 120) : 'Логотип', xml: logo.xml, on: logo.on !== false, turn:quarterTurn(logo.turn), ...(logo.demo===true?{demo:true}:{}), ...(isPanel(logo.target)?{target:logo.target}:{}) };
  });
  if (Array.isArray(value.graphics)) clean.graphics = value.graphics.slice(0, 3).map(graphic => {
    if (typeof graphic?.xml !== 'string' || graphic.xml.length > 200000) throw new RangeError('Графика в проекте повреждена или слишком велика.');
    return { name:typeof graphic.name === 'string' ? graphic.name.slice(0, 120) : 'Графика', xml:graphic.xml,
      on:graphic.on !== false, target:graphicTargetId(graphic.target,'all'), fit:graphic.fit === 'cover' ? 'cover' : 'contain',
      use:graphic.use === 'layout' ? 'layout' : 'art', turn:quarterTurn(graphic.turn),
      scale:bounded(graphic.scale,1,.6,2.5), x:bounded(graphic.x,0,-100,100), y:bounded(graphic.y,0,-100,100),
      bleed:graphic.bleed===true, ...(graphic.demo===true?{demo:true}:{}),
      colorMode:['ink','accent','paper'].includes(graphic.colorMode)?graphic.colorMode:'source',
      colorMap:Object.fromEntries(Object.entries(graphic.colorMap??{}).slice(0,12)
        .filter(([hex,key])=>/^#[\da-f]{6}$/.test(hex)&&['ink','accent','paper'].includes(key))) };
  });
  return clean;
}

function isPanel(value) {
  return typeof value==='string' && /^panel:\d{1,2}$/.test(value);
}

function graphicTargetId(value, fallback) {
  return typeof value === 'string' && /^(?:all|wrap|panel:\d{1,2})$/.test(value) ? value : fallback;
}

const polygonRect = (x, y, w, h) => rect('art', x, y, w, h).commands;
function fill(ink,commands,clip,evenOdd=false) {
  return typeof ink==='string' ? {color:ink,commands,clip,evenOdd}
    : {color:ink.hex,paint:ink,commands,clip,evenOdd};
}
const codeInk = {kind:'cmyk',values:[0,0,0,100],hex:'#000000'};
const leftCodes = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const parity = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
const inverse = bits => bits.replace(/[01]/g, bit => bit === '0' ? '1' : '0');

export function eanBits(value, type = 'ean13') {
  const eight = type === 'ean8', length = eight ? 8 : 13, label = eight ? 'EAN-8' : 'EAN-13';
  if (!/^\d+$/.test(value) || value.length !== length) throw new Error('Введи ровно ' + length + ' цифр ' + label + '.');
  const numbers = [...value].map(Number);
  const sum = numbers.slice(0,-1).reduce((total, digit, i) => total + digit * ((length - 2 - i) % 2 ? 1 : 3), 0);
  if ((10 - sum % 10) % 10 !== numbers.at(-1)) throw new Error('Проверь контрольную цифру ' + label + '.');
  const left = eight
    ? numbers.slice(0,4).map(digit => leftCodes[digit])
    : numbers.slice(1,7).map((digit,i) => parity[numbers[0]][i] === 'L' ? leftCodes[digit] : [...inverse(leftCodes[digit])].reverse().join(''));
  return '101' + left.join('') + '01010' + numbers.slice(eight ? 4 : 7).map(digit => inverse(leftCodes[digit])).join('') + '101';
}

function textWidth(text, size, weight, fonts = defaultFont) {
  const font = fonts[weight];
  return [...text].reduce((width, symbol) => {
    if (!font[symbol]) throw new Error('Выбранный шрифт не содержит символ «' + symbol + '» в тексте.');
    return width + font[symbol][0] * size;
  }, 0);
}

function outlineText(text, x, baseline, size, weight, fonts = defaultFont, glyphs) {
  const font = fonts[weight], commands = [];
  for (const symbol of text) {
    const [advance, glyph] = font[symbol];
    const outline=mapCommands(glyph,(u,v)=>[x+u*size,baseline+v*size]);
    commands.push(...outline);
    if(glyphs&&outline.length)glyphs.push(bounds([{commands:outline}]));
    x += advance * size;
  }
  return commands;
}

function linesFor(text, width, size, weight, fonts) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    if (!paragraph.trim()) { lines.push(''); continue; }
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      if (textWidth(word, size, weight, fonts) > width - .4) throw new Error('Длинное слово не помещается. Сократи его или увеличь панель.');
      const combined = line ? line + ' ' + word : word;
      if (line && textWidth(combined, size, weight, fonts) > width - .4) { lines.push(line); line = word; }
      else line = combined;
    }
    lines.push(line);
  }
  return lines;
}

function* coffeeLines(text,width,size,weight,fonts) {
  const first=linesFor(text,width,size,weight,fonts);
  if (first.length<=4) yield first;
  if (text.includes('\n')||first.length<2) return;
  const words=text.trim().split(/\s+/), choices=[];
  function collect(start,lines) {
    if (choices.length>=100||lines.length===4) return;
    for (let end=start+1;end<=words.length;end++) {
      const line=words.slice(start,end).join(' ');
      if (textWidth(line,size,weight,fonts)>width-.4) break;
      if (end===words.length) {choices.push([...lines,line]);break;}
      if (!/^(?:—|–|-|и|в|с|для)$/i.test(words[end-1])) collect(end,[...lines,line]);
    }
  }
  collect(0,[]);
  choices.sort((a,b)=>a.length-b.length||
    a.reduce((score,line)=>score+(width-textWidth(line,size,weight,fonts))**2,0)-
    b.reduce((score,line)=>score+(width-textWidth(line,size,weight,fonts))**2,0));
  yield* choices;
}

function coffeeTextShape(text,width,height,size,weight,fonts,step,role) {
  const title=role==='title';
  const variants=title?coffeeLines(text,width,size,weight,fonts):[linesFor(text,width,size,weight,fonts)];
  let failure=new Error('Слишком много строк. Сократи поле или увеличь панель.');
  for (const lines of variants) {
    if (lines.length>(title?4:2)) continue;
    const rows=lines.map(line=>{
      const glyphs=[];
      return {advance:textWidth(line,size,weight,fonts),ink:outlineText(line,0,0,size,weight,fonts,glyphs),glyphs};
    });
    for (const leading of title&&step<95?[step,95]:[step]) {
      try {
        const block=leadingBlock(rows,size,leading,width,role);
        if (block.height>height) throw new Error('Не хватает высоты. Сократи поле или увеличь панель.');
        return block;
      } catch (error) { failure=error; }
    }
  }
  throw failure;
}

function eanBlock(value, type) {
  const bits = eanBits(value,type), bars = [], digits = [];
  const eight = type === 'ean8', groups = eight ? 4 : 6, quiet = eight ? 7 : 11;
  const w = eight ? 26.73 : 37.29, barHeight = eight ? 18.23 : 22.85, h = barHeight + 3.45;
  for (const [i, bit] of [...bits].entries()) if (bit === '1') {
    const guard = i < 3 || i >= 3 + 7 * groups && i < 8 + 7 * groups || i >= bits.length - 3;
    bars.push(...polygonRect((quiet + i) * .33, 0, .33, guard ? barHeight + 1.65 : barHeight));
  }
  const centers = [
    ...(eight ? [] : [1.8]),
    ...Array.from({ length:groups }, (_,i) => (quiet+6.5 + 7*i)*.33),
    ...Array.from({ length:groups }, (_,i) => (quiet+11.5+7*groups + 7*i)*.33),
  ];
  [...value].forEach((symbol,i) => {
    const size = 2.8;
    digits.push(...outlineText(symbol, centers[i] - textWidth(symbol,size,400)/2, barHeight+2.9, size, 400));
  });
  return { w,h,draw: () => [fill('#ffffff', polygonRect(0,0,w,h)),fill('#000000',[...bars,...digits])] };
}

function qrBlock(text) {
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > 640) throw new Error('Сократи содержимое QR до 640 байт.');
  const code = QrCode.encodeSegments([QrSegment.makeEci(26), QrSegment.makeBytes(bytes)], QrCode.Ecc.MEDIUM);
  const unit = .50, side = (code.size + 8) * unit, commands = [];
  for (let y = 0; y < code.size; y++) {
    for (let x = 0; x < code.size; x++) {
      if (!code.getModule(x, y)) continue;
      const start = x;
      while (x + 1 < code.size && code.getModule(x + 1, y)) x++;
      commands.push(...polygonRect((start + 4) * unit, (y + 4) * unit, (x - start + 1) * unit, unit));
    }
  }
  return { w: side, h: side, draw: () => [fill('#ffffff',polygonRect(0,0,side,side)), fill('#000000',commands)] };
}

function toWorld(z, x, y) {
  if (z.angle !== undefined) {
    const a = Math.cos(z.angle), b = Math.sin(z.angle), dx = x - z.width / 2, dy = y - z.height / 2;
    return [z.cx + a * dx - b * dy, z.cy + b * dx + a * dy];
  }
  switch (z.turn) {
    case 90: return [z.x + z.w - y, z.y + x];
    case 180: return [z.x + z.w - x, z.y + z.h - y];
    case 270: return [z.x + y, z.y + z.h - x];
    default: return [z.x + x, z.y + y];
  }
}

function area(x, y, w, h) {
  return { x,y,w,h };
}

function subtract(a, [x, y, w, h]) {
  const l = Math.max(a.x,x), t = Math.max(a.y,y), r = Math.min(a.x+a.w,x+w), b = Math.min(a.y+a.h,y+h);
  if (l >= r || t >= b) return [a];
  return [area(a.x,a.y,a.w,t-a.y),area(a.x,b,a.w,a.y+a.h-b),
    area(a.x,t,l-a.x,b-t),area(r,t,a.x+a.w-r,b-t)].filter(a => a.w > 0 && a.h > 0);
}

function available(z, padding, againstHoles) {
  let rooms = [area(padding,padding,z.width-2*padding,z.height-2*padding)];
  for (const [x,y,w,h] of z.holes ?? []) {
    const margin = againstHoles;
    rooms = rooms.flatMap(a => subtract(a, [x-z.x-margin,y-z.y-margin,w+2*margin,h+2*margin]));
  }
  return rooms.filter(a => a.w > 0 && a.h > 0).sort((a,b) => b.w * b.h - a.w * a.h);
}

function designSurface(z, edge = Math.min(1.5,z.width*.04,z.height*.04)) {
  if (z.surface) return z.surface;
  return available(z,edge,z.holeMargin??2).flatMap(a=>mapCommands(polygonRect(a.x,a.y,a.w,a.h),(x,y)=>toWorld(z,x,y)));
}

function backgroundSurface(z) {
  if (!z.background) return designSurface(z,0);
  let rooms=[area(...z.background)];
  for (const [x,y,w,h] of z.holes??[]) {
    const margin=z.holeMargin??2;
    rooms=rooms.flatMap(room=>subtract(room,[x-margin,y-margin,w+2*margin,h+2*margin]));
  }
  return rooms.flatMap(({x,y,w,h})=>polygonRect(x,y,w,h));
}

function graphicTargets(id, zones, geometry, values) {
  const individual = zones.flatMap((z,i) => {
    const clip = designSurface(z);
    return clip.length ? [{ id:'panel:'+i, name:z.name, zones:[z], clip }] : [];
  });
  if (!individual.length) return [];
  let clip=individual.flatMap(target=>target.clip), bleed;
  if (['cup-artwork','label-cone','label-cylinder','bottle-wrap','jar-wrap'].includes(id)) {
    clip=wrapPrintClip(values);
    if (values.bleed) bleed=wrapPrintClip(values,values.bleed);
  } else if (id==='label-rectangle') {
    clip=geometry.paths.find(path=>path.role==='cut').commands;
    bleed=geometry.paths.find(path=>path.role==='bleed')?.commands;
    individual[0].clip=clip;
    individual[0].bleed=bleed;
  }
  if (id==='abc-center') clip=polygonRect(values.seal,values.seal,2*(values.w+values.d),values.h-2*values.seal);
  if (['gost-9142-a','gost-33781-b-II-2'].includes(id)) {
    const walls=zones.filter(zone=>zone.key!=='lid');
    const first=walls[0],last=walls.at(-1);
    clip=polygonRect(first.x,first.y,last.x+last.w-first.x,first.h);
    return [{id:'all',name:'Полоса всех стенок',zones:walls,clip},
      {id:'wrap',name:'Лицо, правый торец и оборот',zones:walls.slice(0,3),
        clip:polygonRect(first.x,first.y,walls[2].x+walls[2].w-first.x,first.h)},...individual];
  }
  return [{id:'all',name:'Все печатные зоны',zones,clip,bleed},...individual];
}

function placeGraphic(graphic,target,style) {
  const box = bounds([{commands:target.clip}]);
  const source = graphic.geometry.sourcePage;
  const turn = graphic.turn;
  const rotated = turn === 90 || turn === 270;
  const w = rotated ? source.height : source.width, h = rotated ? source.width : source.height;
  const scale = (graphic.fit === 'cover' ? Math.max : Math.min)(box.width/w,box.height/h)*graphic.scale;
  const left=(box.left+box.right-w*scale)/2+box.width*graphic.x/100;
  const top=(box.top+box.bottom-h*scale)/2+box.height*graphic.y/100;
  function point(x,y) {
    if (turn===90) return [left+(source.height-y)*scale,top+x*scale];
    if (turn===180) return [left+(source.width-x)*scale,top+(source.height-y)*scale];
    if (turn===270) return [left+y*scale,top+(source.width-x)*scale];
    return [left+x*scale,top+y*scale];
  }
  return graphic.geometry.paths.map(item=>{
    const key=graphic.colorMap?.[item.color]??graphic.colorMode;
    return fill(style[key]??item.color,mapCommands(item.commands,point),target.clip,item.evenOdd);
  });
}

function rotateBlock(item, turn) {
  if (!turn) return item;
  const {w,h}=item;
  function point(x,y) {
    if (turn===90) return [h-y,x];
    if (turn===180) return [w-x,h-y];
    return [y,w-x];
  }
  return { w:turn%180 ? h:w, h:turn%180 ? w:h, draw:() =>
    item.draw().map(item=>({...item,commands:mapCommands(item.commands,point)})) };
}

function logoBlock(logo,width,height,ink,{widthRatio=.65,heightRatio=.16,sourceLimit=45}={}) {
  const {area:box,turn=0}=logo;
  const availableWidth=turn%180 ? height : width, availableHeight=turn%180 ? width : height;
  const scale=Math.min(availableWidth*widthRatio/box.width,availableHeight*heightRatio/box.height,sourceLimit/box.width);
  if (!Number.isFinite(scale)||scale*box.height<2) throw new Error('Логотип слишком мал на этой панели.');
  const w=box.width*scale, h=box.height*scale;
  return rotateBlock({w,h,draw:()=>logo.paths.map(item=>
    fill(ink,mapCommands(item.commands,(x,y)=>[(x-box.left)*scale,(y-box.top)*scale]),undefined,item.evenOdd))},turn);
}

function blockContent(content, logos, width, height, style, center, manual, barcodeType, blank, fonts, turns, heading = {}) {
  const items=logos.map(logo=>logoBlock(logo,width,height,style.ink));
  const addText = (text, weight, size, key) => {
    if (!text) return;
    const turn = quarterTurn(turns[key]);
    const maxWidth = turn%180 ? height : width;
    const role=key==='title'?'title':'body';
    const percent=heading.leading?.[role];
    if (heading.coffeeTitle&&role==='title') {
      const block=coffeeTextShape(text,maxWidth,height,size,weight,fonts,percent??90,role);
      items.push(rotateBlock({w:block.width,h:block.height,draw:()=>[fill(style.ink,block.ink)]},turn));
      return;
    }
    const lines=linesFor(text,maxWidth,size,weight,fonts);
    if (percent!==undefined) {
      const needsGlyphBounds=role==='title'&&heading.preciseTitle&&lines.length>1;
      const rows=lines.map(line=>{
        const glyphs=needsGlyphBounds?[]:undefined;
        return {advance:textWidth(line,size,weight,fonts),ink:outlineText(line,0,0,size,weight,fonts,glyphs),glyphs};
      });
      const block=leadingBlock(rows,size,percent,maxWidth,role);
      items.push(rotateBlock({w:block.width,h:block.height,draw:()=>block.ink.length?[fill(style.ink,block.ink)]:[]},turn));
      return;
    }
    let blockWidth = 0, blockHeight = 0;
    const block = [];
    for (const line of lines) {
      const advance = textWidth(line,size,weight,fonts);
      let ink = outlineText(line,0,size*.9,size,weight,fonts);
      let w=advance, h=size*1.23;
      if (ink.length) {
        const extent = bounds([{commands:ink}]);
        const left = Math.min(0, extent.left), top = Math.min(0, extent.top);
        w = Math.max(advance, extent.right) - left;
        h = Math.max(h, extent.bottom - top);
        if (w > maxWidth) throw new Error('Строка не помещается в выбранном направлении.');
        if (left || top) ink = mapCommands(ink,(x,y)=>[x-left,y-top]);
      }
      if (ink.length) block.push(...mapCommands(ink,(x,y)=>[x,y+blockHeight]));
      blockWidth=Math.max(blockWidth,w);
      blockHeight+=h;
    }
    items.push(rotateBlock({w:blockWidth,h:blockHeight,draw:()=>block.length ? [fill(style.ink,block)] : []},turn));
  };
  const size=heading.surface ? Math.min(18,width*.15,height*.28) : heading.wrap ? Math.min(19,width*.14,height*.29) : heading.cover ? Math.min(32,width*.21,height*.34)
    : heading.back ? Math.min(10,width*.12,height*.18) : heading.dominant ? Math.min(37,width*.30,height*.43)
    : Math.min(28,width*.13,height*.18);
  let titleSize=size*style.headline*(heading.scale??1);
  if ((heading.cover||heading.back||heading.dominant) && content.title) {
    const longest=Math.max(...content.title.split(/\s+/).map(word=>textWidth(word,1,700,fonts)));
    const line=turns.title%180 ? height : width;
    titleSize=Math.min(titleSize,line/longest*.96);
  }
  addText(content.title,700,Math.max(heading.studio ? 4.2 : 3.2,titleSize),'title');
  for (const [key,label] of coffeeFields) {
    if (content[key]) addText(key==='netWeight'||key==='productType'?content[key]:label+' · '+content[key],
      key==='netWeight'?700:400,key==='netWeight'?4.2:3.3,key);
  }
  addText(content.description,400, Math.max(2.9, Math.min(heading.cover ? 6.4 : 5.5,width*(heading.cover?.046:.035))),'description');
  addText(content.details,400,heading.back ? Math.max(3.1,Math.min(5.2,width*.057)) : 3.1,'details');
  if (content.manufacturer) addText(content.manufacturer,400,3.1,'manufacturer');
  if (content.sku) addText('Арт. '+content.sku,400,3.1,'sku');
  const writeIn = [['batch','Партия'],['quantity','Количество']];
  if (blank) writeIn.unshift(['title','Наименование']);
  for (const [key,label] of writeIn) {
    if (content[key]) addText(label + ': ' + content[key],400,3.2,key);
    else if (manual) {
      const turn = blank ? 0 : quarterTurn(turns[key]);
      const rowWidth = (blank ? quarterTurn(turns.blank) : turn)%180 ? height : width;
      const fontSize = 3.2, textWidthMm = textWidth(label,fontSize,400,fonts), barWidth = rowWidth - textWidthMm - 5;
      if (barWidth < 10) throw new Error('Для ручной записи нужна более широкая панель.');
      items.push(rotateBlock({ w:rowWidth,h:6,draw: () => [fill(style.ink,outlineText(label,0,3.5,fontSize,400,fonts)),
        fill(style.ink,polygonRect(textWidthMm+3,4,barWidth,.3))] },turn));
    }
  }
  const machineCodes = [];
  function addCode(code, turn, name) {
    const item=rotateBlock(code,quarterTurn(turn));
    if (item.w>width || item.h>height) throw new Error(name+' не помещается со свободным полем. Увеличь панель или выбери более широкое место для кода.');
    machineCodes.push({...item,draw:()=>item.draw().map(path=>{
      if (path.color==='#ffffff') return fill(style.codePaper,path.commands,path.clip,path.evenOdd);
      return heading.print ? {...path,paint:codeInk}:path;
    })});
  }
  if (content.barcode) addCode(eanBlock(content.barcode,barcodeType),turns.barcode,'Штрихкод');
  if (content.qr) addCode(qrBlock(content.qr),turns.qr,'QR');
  const gap = Math.min(3, height * .035);
  if (blank && turns.blank) {
    const lines = [...items];
    items.length=0;
    const blockHeight=lines.reduce((total,row)=>total+row.h,0)+gap*Math.max(0,lines.length-1);
    items.push(rotateBlock({ w:lines[0]?.w ?? width,h:blockHeight,draw:()=>{
      let travelled=0;
      return lines.flatMap(row=>{
        const elements=row.draw().map(item=>({...item,commands:mapCommands(item.commands,(x,y)=>[x,y+travelled])}));
        travelled+=row.h+gap;
        return elements;
      });
    } },quarterTurn(turns.blank)));
  }
  const all = [...items,...machineCodes];
  const total = all.reduce((sum,item) => sum + item.h, 0) + gap * Math.max(0, all.length - 1);
  if (total > height || all.some(item => item.w > width)) throw new Error('Не хватает места. Сократи текст, выключи необязательный блок или увеличь панель.');
  let y = center ? (height-total)/2 : Math.min(height*.08, (height-total)/3);
  const art = [];
  function place(item, x) {
    art.push(...item.draw().map(item => ({ ...item, commands: mapCommands(item.commands, (u,v)=>[u+x,v+y]) })));
    y += item.h + gap;
  }
  for (const item of items) place(item,center ? (width-item.w)/2 : 0);
  if (!center) y = height - machineCodes.reduce((sum,item) => sum + item.h,0) - gap * Math.max(0,machineCodes.length-1);
  for (const item of machineCodes) place(item,center ? (width-item.w)/2 : width-item.w);
  return art;
}

function coffeeFace(zone,design,data,logos,style,settings,fonts,report) {
  const slots=coffeeFaceSlots[design.id];
  const art=[];
  function slot(key) {
    const [x,y,w,h]=slots[key];
    return {x:x*zone.w,y:y*zone.h,w:w*zone.w,h:h*zone.h};
  }
  function place(block,room,align) {
    const left=room.x+(align==='center'?(room.w-block.w)/2:align==='right'?room.w-block.w:0);
    const top=room.y+(room.h-block.h)/2;
    art.push(...block.draw().map(item=>({...item,commands:mapCommands(item.commands,(x,y)=>toWorld(zone,x+left,y+top))})));
  }
  if (logos.length) {
    const room=slot('logo'), width=room.w/logos.length;
    const logoInk=design.id==='coffee-color'?style.paper:style.ink;
    logos.forEach((logo,index)=>{
      try {
        const logoRoom={...room,x:room.x+index*width,w:width};
        const block=logoBlock(logo,width,room.h,logoInk,{widthRatio:.86,heightRatio:.78,sourceLimit:50});
        place(block,logoRoom,'left');
      } catch (reason) { report(zone,reason.message); }
    });
  }
  function text(key,text,target,desired,weight,align,ink) {
    if (!text) return;
    const room=slot(target), turn=quarterTurn(settings.rotations[key]);
    const w=turn%180?room.h:room.w, h=turn%180?room.w:room.h;
    const title=key==='title',min=title?6:key==='netWeight'?3.4:2.9;
    const max=Math.max(min,desired);
    const step=title?settings.leading?.title??defaultLeading.title:settings.leading?.body??defaultLeading.body;
    let failure;
    for (const ratio of [1,.93,.85,.77,.68,.59,.51,.43,.35,.29,.23]) {
      const size=Math.max(min,max*ratio);
      try {
        const block=coffeeTextShape(text,w,h,size,weight,fonts,step,title?'title':'body');
        place(rotateBlock({w:block.width,h:block.height,draw:()=>[fill(ink,block.ink)]},turn),room,align);
        return;
      } catch (error) { failure=error; }
      if(size===min)break;
    }
    report(zone,fields.find(([field])=>field===key)[1]+'. '+failure.message);
  }
  const color=design.id==='coffee-color';
  const footer=color?style.paper:style.ink;
  if(color&&data.origin) {
    const room=slot('origin');
    const pad=Math.min(3,room.w*.05);
    art.push(fill(style.ink,polygonRect(zone.x+room.x-pad,zone.y+room.y,room.w+pad*2,room.h)));
    text('origin',data.origin,'origin',Math.min(4.4,zone.w*.053),700,'left',style.paper);
  }
  text('productType',data.productType,'type',Math.min(5.2,zone.w*.06),700,slots.align,style.ink);
  text('title',data.title,'title',Math.min(28,zone.w*slots.size*(settings.titleScale??1)),700,slots.align,style.ink);
  text('netWeight',data.netWeight,'mass',Math.min(10,zone.w*.108),700,'left',footer);
  text('roast',data.roast,'mark',Math.min(4.2,zone.w*.047),400,'right',footer);
  return art;
}

function generatedGraphic(geometry, clip, graphic, settings) {
  const {rotation, seed, complexity, scale, density}=settings;
  const signature=JSON.stringify(graphic==='illustration' ? [graphic,rotation,seed,complexity] : [graphic,rotation,scale,density]);
  let cache=generatedByGeometry.get(geometry);
  if (cache?.signature!==signature) {
    cache={signature,commands:new Map()};
    generatedByGeometry.set(geometry,cache);
  }
  const box=bounds([{commands:clip}]);
  const key=[box.left,box.top,box.width,box.height].join(',');
  if (!cache.commands.has(key)) {
    cache.commands.set(key,graphic==='illustration'
      ? illustration(box,seed,complexity,rotation)
      : patternCommands(graphic,box,scale,density,rotation));
  }
  return cache.commands.get(key);
}

export function composeArtwork(id, values, geometry, settings, parsedLogos = [], fonts = defaultFont, parsedGraphics = []) {
  if (id==='partition-grid'&&settings.studio==='internal') {
    const {l,h}=values, gap=Math.min(6,h*.1), size=3.8;
    const label=settings.enabled.title ? settings.content.title.trim() : '';
    const issues=[];
    let artwork=[];
    const zone={key:'front',name:'Цельная часть первой планки',x:gap,y:h/2+gap,w:l-2*gap,h:h/2-2*gap,
      width:l-2*gap,height:h/2-2*gap,inset:0,turn:0,holes:[]};
    if (label) {
      try {
        if (textWidth(label,size,700,fonts)>zone.w||zone.h<size*1.25) throw new Error('Сократи служебную надпись или увеличь высоту перегородки.');
        artwork=[fill('#161616',outlineText(label,zone.x,zone.y+size,size,700,fonts))];
      } catch (reason) { issues.push(reason.message); }
    }
    return {artwork,zones:[zone],targets:[],issues,issueZones:[],demoIssues:demoArtworkIssues(id,settings),
      ...colorForExport(settings.printColor??defaultPrintColor(),artwork,geometry.paths)};
  }
  const zones=printZones(id,values,geometry);
  const targets=graphicTargets(id,zones,geometry,values);
  const front=zones.find(z=>z.key==='front');
  if (!front) return { artwork:[], zones, targets, issues:[], issueZones:[] };

  const palette=styles.find(style=>style.id===settings.style) ?? styles[0];
  const config=settings.printColor??defaultPrintColor();
  const colors=resolvePalette(config,palette,settings.color);
  const system=studioSystem(settings.studio);
  const style={...palette,headline:palette.headline*(system?.weight??1),
    ...Object.fromEntries(Object.entries(colors).map(([key,color])=>[key,outputInk(color,config)]))};
  const side=zones.find(z=>z.key==='side'), back=zones.find(z=>z.key==='back');
  const contour=id==='gost-9142-a'&&settings.preset==='cover-contour';
  const coffee=id===coffeeTemplate&&coffeeDesign(settings.preset);
  const specialized=contour ? warehouseContour(zones,style,targets[0]?.clip)
    : surfaceDirection(settings.preset,zones,style,{id,values,geometry,clip:targets[0]?.clip});
  const direction=specialized??directionPlan(settings.preset,zones,style,{...settings,color:style.accent});
  const info=(direction ? back : warehouse(id) ? side ?? back : back ?? side) ?? front;
  const blank=settings.preset==='blank', codedForm=settings.preset==='warehouse-form';
  const form=blank||codedForm;
  const graphic=form ? 'none' : settings.pattern;
  const coverage=graphic==='none' ? undefined :
    targets.find(target=>target.id===settings.graphicTarget)??(direction?targets[0]:undefined);
  const panelPreset=panelPresets.some(({id})=>id===settings.preset);
  const issues=[], issueZones=[], warnings=[], warningZones=[], backgrounds=[], generated=[], decorations=[], pasted=[], print=[], replace=new Set(), artUnderlay=new Set();
  const activeGraphics=form ? [] : parsedGraphics.filter(item=>item.on);
  for (const item of activeGraphics) {
    let target=targets.find(target=>target.id===item.target);
    if (!target) { issues.push('Выбери другую зону для файла «'+item.name+'». Эта зона недоступна на текущем размере.'); continue; }
    if (item.bleed&&target.bleed) target={...target,clip:target.bleed};
    const placed=placeGraphic(item,target,style);
    const graphicBox=bounds(placed);
    const area=bounds([{commands:target.clip}]);
    if (graphicBox.left>=area.right || graphicBox.right<=area.left || graphicBox.top>=area.bottom || graphicBox.bottom<=area.top) {
      issues.push('Файл «'+item.name+'» целиком вышел за пределы печати. Сбрось смещение или измени масштаб.');
      issueZones.push({name:target.name,commands:target.clip});
      continue;
    }
    for (const zone of target.zones) for (const [x,y,w,h] of zone.holes??[]) {
      if (graphicBox.right<=x || graphicBox.left>=x+w || graphicBox.bottom<=y || graphicBox.top>=y+h) continue;
      warnings.push(zone.name+'. Проверь «'+item.name+'» вокруг окна или выреза. Эта зона исключена из печати.');
      warningZones.push({name:zone.name,commands:polygonRect(x,y,w,h)});
    }
    if (item.use==='layout') {
      pasted.push(fill(style.paper,target.clip));
      for (const zone of target.zones) replace.add(zone);
    } else for (const zone of target.zones) artUnderlay.add(zone);
    pasted.push(...placed);
  }

  function report(z, message) {
    issues.push(z.name+'. '+message);
    if (!issueZones.some(zone=>zone.name===z.name)) issueZones.push({name:z.name,commands:designSurface(z)});
  }
  function drawGraphic(clip) {
    const commands=generatedGraphic(geometry,clip,graphic,settings);
    if (commands.length) generated.push(fill(style.accent,commands,clip,true));
  }
  if (coverage&&!activeGraphics.length) drawGraphic(coverage.clip);
  const motif=!form&&!direction&&graphic==='none'&&system?.id==='gift'&&!activeGraphics.length
    ? studioPattern(id,zones,style) : [];
  const relaxed=new Set();

  const allowed=key=>fieldInPreset(id,settings.preset,key);
  const content=Object.fromEntries(fields.filter(([key])=>allowed(key)).map(([key])=>
    [key, !settings.enabled[key] || !settings.content[key].trim() ? '' :
      key==='qr' ? settings.content[key] : settings.content[key].normalize('NFC').trim()]));
  const manual=form||warehouse(id)&&settings.manual;
  const logos=form ? [] : parsedLogos.filter(logo=>logo.on);
  const wantsBackground=!form && (settings.style!=='plain'||config.inks.paper||direction||coffee||panelPreset||graphic!=='none'||
    Object.values(content).some(Boolean)||logos.length||pasted.length||manual);
  const backgroundTarget=targets[0];
  if (wantsBackground && backgroundTarget) {
    const sharedClip=['cup-artwork','label-cone','label-cylinder','bottle-wrap','jar-wrap',
      'gost-9142-a','gost-33781-b-II-2','abc-center'].includes(id);
    const paper=sharedClip ? [...backgroundTarget.clip,...zones.filter(zone=>!backgroundTarget.zones.includes(zone)).flatMap(backgroundSurface)]
      : zones.flatMap(backgroundSurface);
    if (paper.length) backgrounds.push(fill(style.paper,paper));
  }
  const repeat=id==='abc-reel';
  const panelTargets=new Map(targets.filter(target=>isPanel(target.id)).map(target=>[target.id,target.zones[0]]));
  for (const [key,label] of fields) {
    const target=settings.placements?.[key];
    if (content[key]&&target&&!panelTargets.has(target)) issues.push(label+'. Выбранная сторона недоступна на этих размерах.');
  }
  for (const logo of logos) {
    if (logo.target&&!panelTargets.has(logo.target)) issues.push('Логотип «'+logo.name+'». Выбранная сторона недоступна на этих размерах.');
  }
  for (const z of zones) {
    if (replace.has(z)) continue;
    const face=z.key==='front'||(z.key==='back'&&settings.preset==='repeat'&&warehouse(id));
    const showInfo=z===(form ? front : info)||repeat;
    function gets(key) {
      const explicit=settings.placements?.[key];
      if (explicit) return panelTargets.get(explicit)===z;
      if(coffee) {
        if(key==='title'||key==='productType'||key==='netWeight'||key==='roast')return face||z===back;
        if(key==='origin'&&coffee.id==='coffee-color')return face||z===back;
        return z===back;
      }
      return key==='title' ? face || (!!direction&&!specialized&&z===back) : key==='description' ? face : showInfo;
    }
    const data=Object.fromEntries(Object.entries(content).filter(([key])=>gets(key)));
    const panelLogos=logos.filter(logo=>logo.target ? panelTargets.get(logo.target)===z : face);
    for (const [key,label,limit] of fields) {
      if (data[key]?.trim().length>limit) {
        report(z,label+'. Оставь не больше '+limit+' символов или выключи поле.');
        delete data[key];
      }
    }
    const hasContent=Object.values(data).some(Boolean)||panelLogos.length||(showInfo&&manual);
    const clip=designSurface(z);
    const panelGraphic=!coverage&&!activeGraphics.length&&graphic!=='none'&&(z.key!=='lid'||hasContent);
    if (clip.length && !coverage?.zones.includes(z) && (hasContent||panelGraphic)) {
      if (!wantsBackground) backgrounds.push(fill(style.paper,clip));
      if (panelGraphic) drawGraphic(clip);
    }
    if (!hasContent&&(!panelPreset||z!==front)) continue;
    if(coffee&&z===front) {
      const frontFields=['title','productType','netWeight','roast',...(coffee.id==='coffee-color'?['origin']:[])];
      const unsupported=Object.keys(data).filter(key=>data[key]&&!frontFields.includes(key));
      for (const key of unsupported) report(z,fields.find(([field])=>field===key)[1]+'. Перенеси это поле на оборот.');
      print.push(...coffeeFace(z,coffee,data,panelLogos,style,settings,fonts,report));
      continue;
    }
    let rooms = available(z,z.inset,z.holeMargin??2);
    if(coffee&&z===back) {
      const pad=Math.max(2,z.w*.09),bottom=z.h*(settings.preset==='coffee-color'?.78:.768);
      rooms=available(z,pad,z.holeMargin??2).map(room=>({...room,h:Math.min(room.h,bottom-room.y)}))
        .filter(room=>room.h>14);
    }
    const plainRooms=rooms;
    const motifOnZone=motif.some(item=>item.zone===z);
    if (motifOnZone&&hasContent&&!showInfo) rooms=rooms.map(room=>({...room,h:Math.min(room.h,z.height*.50-room.y)}))
      .filter(room=>room.h>=10);
    if (direction?.rooms.has(z) || (specialized&&(z===front||z===back))) {
      const room=direction.rooms.get(z);
      rooms = room&&room.w>0&&room.h>0 ? [room] : [];
    }
    if (id==='abc-doy-window' && face) rooms=rooms.filter(room=>z.y+room.y+room.h<=values.windowY);
    const panelLayout=panelPreset && z===front && rooms[0] && panelDirection(settings.preset,rooms[0],style);
    let compactLogos=panelLogos;
    if (panelLayout) {
      const safe=backgroundSurface(z), logoRoom=panelLayout.logoRoom;
      if (logoRoom&&panelLogos.length) {
        try {
          const symbol=logoBlock(panelLogos[0],logoRoom.w,logoRoom.h,style.ink,
            {widthRatio:.86,heightRatio:.82,sourceLimit:90});
          const x=logoRoom.x+(logoRoom.w-symbol.w)/2, y=logoRoom.y+(logoRoom.h-symbol.h)/2;
          compactLogos=panelLogos.slice(1);
          decorations.push(...symbol.draw().map(item=>({zone:z,item:{...item,
            commands:mapCommands(item.commands,(u,v)=>toWorld(z,x+u,y+v)),clip:safe}})));
        } catch (reason) { report(z,reason.message); }
      } else if (!system||(!artUnderlay.has(z)&&graphic==='none')||settings.preset==='framed') {
        decorations.push(...panelLayout.art.map(item=>({zone:z,item:fill(item.color,mapCommands(item.commands,(x,y)=>toWorld(z,x,y)),safe,item.evenOdd)})));
      }
      rooms=[panelLayout.room];
    }
    if (!hasContent) continue;
    const warehouseBand=system?.id==='warehouse'&&z===front&&settings.preset==='info'&&!direction
      &&graphic==='none'&&!activeGraphics.length&&colors.paper.kind!=='none'&&data.title&&rooms[0];
    if (warehouseBand) {
      const room=rooms[0], left=room.x+room.w*.075, top=room.y+room.h*.16;
      const bandHeight=room.h*.61, inner=room.h*.05;
      const wrap=id==='gost-9142-a';
      if (wrap) {
        const wallClip=targets[0].clip;
        decorations.push(...warehouseRibbon(zones,z.y+top,bandHeight,style)
          .map(({color,commands})=>({zone:z,item:fill(color,commands,wallClip)})));
      } else {
        decorations.push({zone:z,item:fill(style.ink,
          mapCommands(polygonRect(room.x,top,room.w,bandHeight),(x,y)=>toWorld(z,x,y)),clip)});
      }
      rooms=[{x:left,y:top+inner,w:room.w*.85,h:bandHeight*(wrap ? .73 : 1)-2*inner,band:true}];
    }
    if (!contour&&system&&data.title&&id!=='abc-doy-window'&&(warehouseBand||motifOnZone||panelLayout||direction)&&plainRooms[0]) {
      rooms=[...rooms,{...plainRooms[0],relaxed:true}];
    }
    let error = new Error('В печатной зоне мало места. Измени размеры или положение окна.');
    let placed=false;
    const scales=contour?[1,.92,.84,.76,.68]:[1,.86,.73];
    for (const room of rooms.flatMap(room=>system&&data.title&&!form
      ? scales.map(scale=>({...room,scale})) : [room])) {
      const underGraphic=panelGraphic||coverage&&!activeGraphics.length&&coverage.zones.includes(z)
        ||system&&artUnderlay.has(z)||motifOnZone&&showInfo&&!room.relaxed;
      const pad=underGraphic ? Math.min(3,room.w*.06,room.h*.06) : 0;
      try {
        const centeredWrap=z===front && ['cup-artwork','label-cone','label-cylinder','bottle-wrap','jar-wrap'].includes(id);
        const center=!form&&!coffee && (centeredWrap||(!direction&&((!panelPreset&&settings.preset!=='info')||repeat||z===front&&panelPreset)));
        const w=room.w-2*pad, h=room.h-2*pad;
        const typography=room.band ? {...style,ink:style.paper} : style;
        const placedItems=blockContent(data,room.relaxed?panelLogos:compactLogos,w,h,typography,center||room.band,manual&&showInfo,settings.barcodeType,
          form&&showInfo,fonts,settings.rotations??{},{ cover:!!direction&&z===front, wrap:settings.preset==='cover-wrap'&&z===front,
            back:(coffee||!!direction)&&z===back, surface:!!specialized&&!contour&&z===front,
            preciseTitle:contour&&z===front, coffeeTitle:coffee&&z===back,
            dominant:z===front&&(!!room.band||system?.id==='gift'&&motifOnZone),
            scale:(z===front?settings.titleScale:coffee&&z===back?.73:1)*(room.scale??1), studio:!!system, print:config.mode==='print',
            leading:coffee&&z===back?{title:95,body:settings.leading?.body??120}:settings.leading });
        if (room.relaxed) relaxed.add(z);
        if (pad&&!system) print.push(fill(style.paper,mapCommands(polygonRect(room.x,room.y,room.w,room.h),(x,y)=>toWorld(z,x,y))));
        if (pad&&system) for (const item of placedItems) {
          const extent=bounds([item]);
          const frame=polygonRect(room.x+extent.left,room.y+extent.top,extent.width+2*pad,extent.height+2*pad);
          print.push(fill(style.paper,mapCommands(frame,(x,y)=>toWorld(z,x,y))));
        }
        print.push(...placedItems.map(item=>({...item,commands:mapCommands(item.commands,(x,y)=>toWorld(z,x+room.x+pad,y+room.y+pad))})));
        placed=true;
        break;
      } catch (reason) { error=reason; }
    }
    if (!placed) report(z,error.message);
  }
  const authored=(!activeGraphics.length&&!relaxed.size&&(graphic==='none'||settings.preset==='cover-type') ? direction?.art??[] : [])
    .map(item=>fill(item.color,item.commands,item.clip,item.evenOdd));
  if (coffee) {
    authored.push(...coffeeDecoration(zones,style,coffee.id,backgroundSurface)
      .map(item=>fill(item.color,item.commands,item.clip,item.evenOdd)));
  }
  authored.push(...motif.filter(item=>item.commands.length&&!relaxed.has(item.zone))
    .map(item=>fill(item.color,item.commands,designSurface(item.zone,0))));
  const artwork=[...backgrounds,...generated,...authored,...decorations.filter(({zone})=>!relaxed.has(zone)).map(({item})=>item),
    ...pasted,...print].filter(item=>item.paint?.kind!=='none');
  if (colors.paper.kind==='none'&&(content.barcode||content.qr)&&config.mode==='print'&&colors.codePaper.kind!=='spot') {
    warnings.push('На прозрачном фоне проверь подложку для кодов. Если нужны белила, назначь отдельную плашку в поле «Подложка кодов».');
  }
  return { artwork, zones, targets, issues, issueZones, warnings:[...new Set(warnings)], warningZones,
    demoIssues:demoArtworkIssues(id,settings), ...colorForExport(config,artwork,geometry.paths) };
}
