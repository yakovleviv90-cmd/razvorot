import { roles } from './export.mjs';

export const profileLimit = 3 * 1024 * 1024;
export const projectLimit = 6 * 1024 * 1024;
export const outputConditions = [
  ['','Профиль типографии'],
  ['FOGRA51','PSO Coated v3 · FOGRA51 · мелованная бумага, офсет'],
  ['FOGRA52','PSO Uncoated v3 · FOGRA52 · белая немелованная бумага, офсет'],
  ['FOGRA39','ISO Coated v2 · FOGRA39 · мелованная бумага, прежние условия офсета'],
];

export const designColorRoles = [
  ['ink','Текст и логотипы'], ['accent','Узор и иллюстрация'], ['paper','Фон'], ['codePaper','Подложка кодов'],
];

const pressPalettes = {
  plain: { ink:[0,0,0,100], accent:[0,0,0,35], paper:[0,0,0,0] },
  store: { ink:[85,62,20,45], accent:[48,28,12,10], paper:[0,2,7,0] },
  warm: { ink:[18,72,72,56], accent:[12,58,66,8], paper:[0,6,14,0] },
};
const defaultComponents = [0,0,0,100];
const hexPattern = /^#[\da-f]{6}$/i;
const percent = (value, fallback) => Number.isFinite(value) && value>=0 && value<=100 ? value : fallback;
const componentHex = value => Math.round(value).toString(16).padStart(2,'0');
const textValue = (value,length) => typeof value==='string' ? value.replace(/[\u0000-\u001f\u007f]/g,'').slice(0,length) : '';

function wash(hex,tint) {
  return '#'+hex.slice(1).match(/../g).map(pair=>componentHex(255-(255-parseInt(pair,16))*tint/100)).join('');
}

function approximate(values) {
  const [c,m,y,k]=values.map(value=>value/100);
  return '#'+[c,m,y].map(value=>componentHex(255*(1-value)*(1-k))).join('');
}

export function cleanInk(value) {
  if (value?.kind==='none') return {kind:'none',hex:'#ffffff'};
  if (!value || !['rgb','cmyk','spot'].includes(value.kind)) return undefined;
  const values=defaultComponents.map((fallback,index)=>percent(value.values?.[index],fallback));
  const auto=value.kind==='cmyk' && value.auto===true;
  const hex=!auto && hexPattern.test(value.hex) ? value.hex.toLowerCase() : approximate(values);
  if (value.kind==='rgb') return {kind:'rgb',hex};
  if (value.kind==='cmyk') return {kind:'cmyk',values,hex,...(auto?{auto:true}:{})};
  return {kind:'spot',name:textValue(value.name,120),values,hex,tint:percent(value.tint,100)};
}

export function defaultInk(config, palette, key) {
  const hex=palette[key]??'#ffffff';
  return config.mode==='print'
    ? {kind:'cmyk',values:pressPalettes[palette.id][key]??[0,0,0,0],hex}
    : {kind:'rgb',hex};
}

export function inkForDisplay(spec) {
  if (!spec || spec.kind!=='spot') return spec?.hex;
  return wash(spec.hex,spec.tint);
}

export function resolvePalette(config,palette,legacyGraphicColor) {
  return Object.fromEntries(designColorRoles.map(([key])=>{
    let spec=config.inks[key]??defaultInk(config,palette,key);
    if (!config.inks[key]&&key==='accent'&&legacyGraphicColor) spec={kind:'rgb',hex:legacyGraphicColor};
    return [key,{ ...spec, hex:inkForDisplay(spec) }];
  }));
}

export function outputInk(spec,config) {
  if (!spec) return spec;
  return spec.kind==='none'||(config.mode==='print'&&spec.kind!=='rgb') ? spec : spec.hex;
}

export function defaultPrintColor() {
  return {mode:'rgb',inks:{},technical:{},condition:'',profile:null};
}

export function cleanPrintColor(value) {
  const clean=defaultPrintColor();
  if (!value || typeof value!=='object') return clean;
  clean.mode=value.mode==='print' ? 'print' : 'rgb';
  clean.condition=outputConditions.some(([key])=>key===value.condition) ? value.condition : '';
  for (const [key] of designColorRoles) {
    const paint=cleanInk(value.inks?.[key]);
    if (paint&&(paint.kind!=='none'||key==='paper')) clean.inks[key]=paint;
  }
  for (const key of Object.keys(roles)) {
    const current=value.technical?.[key],candidate=cleanInk(current?.paint);
    const paint=candidate?.kind==='none'?undefined:candidate;
    const label=textValue(current?.label,80).trim();
    const width=Number.isFinite(current?.width)&&current.width>=.02&&current.width<=2 ? current.width : undefined;
    if (paint||label||width!==undefined||current?.overprint===true) {
      clean.technical[key]={paint,label,width,overprint:current?.overprint===true};
    }
  }
  if (value.profile) {
    const data=value.profile.data;
    const validBase64=typeof data==='string' && data.length<=Math.ceil(profileLimit/3)*4 &&
      data.length%4===0 && /^[A-Za-z0-9+/]+={0,2}$/.test(data);
    if (!validBase64) throw new RangeError('ICC-профиль проекта повреждён или слишком велик.');
    const bytes=Uint8Array.from(atob(data),symbol=>symbol.charCodeAt(0));
    const metadata=validateProfile(bytes);
    clean.profile={ name:textValue(value.profile.name,120)||'Профиль типографии',data,...metadata };
  }
  return clean;
}

export function validateProfile(bytes) {
  if (!(bytes instanceof Uint8Array)||bytes.length<132||bytes.length>profileLimit) {
    throw new RangeError('Подойдёт профиль ICC или ICM размером до 3 МБ.');
  }
  const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const signature=offset=>String.fromCharCode(...bytes.subarray(offset,offset+4));
  const count=header.getUint32(128);
  if (signature(36)!=='acsp'||header.getUint32(0)!==bytes.length||![2,4].includes(bytes[8])
    ||signature(12)!=='prtr'||signature(16)!=='CMYK'||!['Lab ','XYZ '].includes(signature(20))
    ||count===0||count>(bytes.length-132)/12) {
    throw new Error('Для PDF нужен профиль вывода CMYK ICC v2 или v4. RGB и DeviceLink не подходят.');
  }
  const tableEnd=132+12*count;
  let description='';
  for (let index=0;index<count;index++) {
    const offset=header.getUint32(136+index*12), size=header.getUint32(140+index*12);
    if (offset<tableEnd||offset%4!==0||size<8||offset+size>bytes.length) throw new Error('Таблица данных ICC повреждена.');
    if (signature(132+index*12)!=='desc') continue;
    if (signature(offset)==='desc' && size>=12) {
      const length=header.getUint32(offset+8);
      if (length>0 && 12+length<=size) description=new TextDecoder().decode(bytes.subarray(offset+12,offset+12+length-1));
    } else if (signature(offset)==='mluc' && size>=28 && header.getUint32(offset+8)>0 && header.getUint32(offset+12)>=12) {
      const length=header.getUint32(offset+20), start=header.getUint32(offset+24);
      if (start>=28 && length%2===0 && start+length<=size) description=new TextDecoder('utf-16be').decode(bytes.subarray(offset+start,offset+start+length));
    }
  }
  description=textValue(description,180);
  const known=[ [/fogra\s*52|pso\s*uncoated\s*v3/i,'FOGRA52'], [/fogra\s*51|pso\s*coated\s*v3/i,'FOGRA51'],
    [/fogra\s*39|iso\s*coated\s*v2/i,'FOGRA39'] ].find(([pattern])=>pattern.test(description));
  return {description,identifiedCondition:known?.[1]??''};
}

export function profileFromFile(name,bytes) {
  const metadata=validateProfile(bytes);
  const blocks=[];
  for (let start=0;start<bytes.length;start+=16384) {
    blocks.push(String.fromCharCode(...bytes.subarray(start,start+16384)));
  }
  return {name:textValue(name,120)||'Профиль типографии',data:btoa(blocks.join('')),...metadata};
}

export function printColorIssues(printColor,artwork,chosen) {
  if (!printColor) return [];
  const {technical,profile}=printColor;
  const techPaint=(chosen??Object.keys(technical)).map(role=>technical[role]?.paint);
  const spots=[...artwork.map(item=>item.paint),...techPaint]
    .filter(paint=>paint?.kind==='spot');
  const alternatives=new Map(), printIssues=[];
  if (profile?.condition&&profile.identifiedCondition&&profile.condition!==profile.identifiedCondition) {
    printIssues.push('Условия печати и вложенный профиль ICC различаются. Выбери условия '+profile.identifiedCondition+' или загрузи другой профиль.');
  }
  for (const {name,values} of spots) {
    if (!name.trim() || ['All','None'].includes(name) || name.includes('\uFFFD') || /[\uD800-\uDFFF]/u.test(name)) {
      printIssues.push('Укажи название плашки. Имена All и None зарезервированы в PDF.');
      continue;
    }
    const previous=alternatives.get(name);
    if (previous&&previous.some((value,i)=>value!==values[i])) printIssues.push('У плашки «'+name+'» заданы разные значения замены CMYK.');
    alternatives.set(name,values);
  }
  return [...new Set(printIssues)];
}

export function colorForExport(config,artwork,paths) {
  if (config.mode!=='print') return {printColor:undefined,printIssues:[]};
  const knownRoles=new Set(paths.map(path=>path.role));
  const technical=Object.fromEntries(Object.entries(config.technical).filter(([role])=>knownRoles.has(role))
    .map(([role,entry])=>[role,{...entry,
      paint:entry.paint ? {...entry.paint,hex:inkForDisplay(entry.paint)} : undefined}]));
  const profile=config.profile?{...config.profile,condition:config.condition||config.profile.identifiedCondition}:undefined;
  const printColor={technical,profile};
  return {printColor,printIssues:printColorIssues(printColor,artwork)};
}
