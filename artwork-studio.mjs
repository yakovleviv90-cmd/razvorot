import { ellipse, rect } from './geometry.mjs';
import { isSimpleProductField, simpleProductTemplates } from './coffee-design.mjs';

export const studioSystems = Object.freeze([
  { id:'contour', template:'gost-9142-a', name:'Контур', role:'Диагонали через сгиб', preset:'cover-contour', palette:'ember', font:'noto-sans', bodyFont:'', weight:1.04 },
  { id:'warehouse', name:'Склад', role:'Название и маркировка', preset:'info', palette:'store', font:'noto-sans', bodyFont:'', weight:1.04 },
  { id:'retail', name:'Полка', role:'Крупное название и цветовое поле', preset:'framed', palette:'marine', font:'noto-sans', bodyFont:'', weight:1.13 },
  { id:'gift', name:'Подарочная', role:'Выразительное название и мотив на стенках', preset:'repeat', palette:'oat', font:'noto-serif', bodyFont:'noto-sans', weight:1.19 },
]);
export const studioSystem = id => studioSystems.find(system=>system.id===id);
export const systemsForTemplate = id => studioSystems.filter(system=>!system.template||system.template===id);
export const demoLogo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 42 13"><path d="M1 12 10 2l9 10h-4l-5-6-5 6zM17 12 25 3l8 9h-4l-4-5-4 5zM35 2h5v5h-5z"/></svg>';

const coffee = ['abc-quad','abc-center','abc-stabilo'];
const pouches = ['abc-doy','abc-doy-window','abc-handle'];
const cups = ['label-cone','cup-artwork'];
const gifts = ['rigid-base-and-lid','gost-33781-b-II-2','carton-belly-band','paperbag-gusset','hang-tag','envelope-side','abc-lid'];

export function studioExample(id) {
  if (id==='gost-9142-a') return {system:'contour',preset:'cover-contour',style:'ember',
    content:{title:'Чай листовой',description:'Транспортный короб',sku:'0042',barcode:'4601234567893'}};
  if (id.startsWith('gost-9142-a')) return {system:'warehouse',preset:'info',style:'store',
    content:{title:'Чай листовой',description:'Транспортный короб',sku:'0042',barcode:'4601234567893'}};
  if (coffee.includes(id)) return {system:'gift',preset:'repeat',style:'oat',mark:id==='abc-quad',
    content:{title:'УТРО',description:'Кофе в зёрнах',details:'250 г · Средняя обжарка'}};
  if (pouches.includes(id)) return {system:'retail',preset:id==='abc-doy-window'?'pouch-story':'framed',style:'pine',
    content:{title:'Лесной сбор',description:'Травяной чай',details:'50 г · Листовой'}};
  if (cups.includes(id)) return {system:'gift',preset:'cup-orbit',style:'warm',
    content:{title:'Тёплый круг',description:'Кофе с собой'}};
  if (gifts.includes(id)) return {system:'gift',preset:'repeat',style:'plum',
    content:{title:'Вереск',description:'Подарочная серия'}};
  if (id==='partition-grid') return {system:'internal',preset:'plain',style:'plain',
    content:{title:'Секция 01'}};
  if (id==='bottle-wrap') return {system:'retail',preset:'framed',style:'marine',
    content:{title:'Север',description:'Напиток',details:'330 мл'}};
  if (id==='jar-wrap') return {system:'retail',preset:'framed',style:'rose',
    content:{title:'Морошка',description:'Ягодный джем'}};
  if (id.startsWith('sachet-')||id==='flowpack-lap'||id==='abc-reel') return {system:'retail',preset:'repeat',style:'citrus',
    content:{title:'Цедра',description:'Лимон и имбирь'}};
  return {system:'retail',preset:'framed',style:'pine',
    content:{title:'Вереск',description:'Листовой чай'}};
}

export function fieldInPreset(id,preset,key) {
  if (id==='partition-grid') return key==='title';
  if (preset==='blank') return false;
  if (preset==='warehouse-form') return key==='barcode'||key==='qr';
  if (isSimpleProductField(key)) return simpleProductTemplates.includes(id);
  return id.startsWith('gost-9142-a')||!['batch','quantity'].includes(key);
}

export function assignProductFields(state, pairs, mapped, {demo=false}={}) {
  for (const [key] of pairs) {
    if (!Object.hasOwn(mapped,key)||typeof mapped[key]!=='string') continue;
    state.content[key]=mapped[key];
    if (demo&&mapped[key].trim()) state.demoFields[key]=true;
    else delete state.demoFields[key];
    if (mapped[key].trim()) state.enabled[key]=true;
  }
}

export function warehouseRibbon(zones,top,height,style) {
  const walls=zones.filter(zone=>zone.key!=='lid');
  const [front,right]=walls;
  const left=front.x, width=walls.at(-1).x+walls.at(-1).w-left;
  const count=Math.ceil(width/4), depth=front.w+right.w;
  const curves=[];
  for (let layer=0;layer<3;layer++) {
    const points=Array.from({length:count+1},(_,i)=>{
      const x=width*i/count, cycle=x/depth;
      const y=top+height*(.84+.049*Math.cos(Math.PI*2*(cycle-.02-layer*.045))
        +.018*Math.cos(Math.PI*4*(cycle+.23)) + layer*.044);
      return [left+x,y];
    });
    const edge=height*[.012,.025,.014][layer];
    curves.push(['M',...points[0]],...points.slice(1).map(point=>['L',...point]),
      ...points.toReversed().map(([x,y])=>['L',x,y+edge]),['Z']);
  }
  const dot=Math.min(right.w*.14,height*.078);
  curves.push(...ellipse('art',right.x+right.w*.56,top+height*.56,dot,dot).commands);
  return [
    {commands:[['M',left,top],['L',left+width,top],['L',left+width,top+height],['L',left,top+height],['Z']],color:style.ink},
    {commands:curves,color:style.accent},
  ];
}


const outline = coordinates => [['M',...coordinates[0]],...coordinates.slice(1).map(point=>['L',...point]),['Z']];
const box = (x,y,w,h) => rect('art',x,y,w,h).commands;

function angularRings(cx,cy,rx,ry) {
  const shape=[[-.42,-1],[.42,-1],[1,-.42],[1,.42],[.42,1],[-.42,1],[-1,.42],[-1,-.42]];
  return [1,.81,.65,.46,.29].flatMap(factor=>outline(shape.map(([x,y])=>[cx+x*rx*factor,cy+y*ry*factor])));
}

export function warehouseContour(zones,style,wallClip) {
  const walls=zones.filter(zone=>zone.key!=='lid');
  if (walls.length!==4 || !wallClip?.length) return null;
  const [front,right,back,left]=walls;
  const top=front.y+front.h*.07, height=front.h*.86;
  const width=left.x+left.w-front.x;
  const rooms=new Map();
  const art=[{color:style.accent,commands:box(front.x,top,width,height),clip:wallClip}];

  // Bands share one coordinate system across the right corner and the back wall.
  const stripX=right.x, stripRight=left.x;
  const stripClip=box(stripX,top,stripRight-stripX,height);
  const stripes=[], run=height*.75, step=height*.225, stroke=step*.52;
  for (let x=stripX-run;x<stripRight;x+=step) {
    stripes.push(...outline([[x,top+height],[x+stroke,top+height],[x+run+stroke,top],[x+run,top]]));
  }
  art.push({color:style.ink,commands:stripes,clip:stripClip});

  for (const [zone,ratio,radius] of [[front,.735,.225],[left,.55,.365]]) {
    art.push({color:style.ink,evenOdd:true,
      commands:angularRings(zone.x+zone.w*.5,top+height*ratio,zone.w*.4,height*radius),clip:wallClip});
  }

  for (const [zone,plateX,plateY,plateW,plateH] of [[front,.07,.07,.86,.40],[back,.11,.11,.64,.34]]) {
    const x=zone.w*plateX, y=top-zone.y+height*plateY, w=zone.w*plateW, h=height*plateH;
    const inset=Math.max(zone.inset,Math.min(w,h)*.07);
    if (w-2*inset<20 || h-2*inset<14) continue;
    rooms.set(zone,{x:x+inset,y:y+inset,w:w-2*inset,h:h-2*inset});
    art.push({color:style.paper,commands:box(zone.x+x,zone.y+y,w,h),clip:wallClip});
  }
  return {rooms,art};
}

// The repeat has the same phase at connected corners. Unprinted gaps don't consume graphic width.
export function studioPattern(id, zones, style) {
  const horizontal=zones.filter(zone=>!zone.turn&&zone.key!=='lid'&&zone.key!=='bottom'
    &&zone.angle===undefined&&zone.width>=16&&zone.height>=30);
  const front=horizontal.find(zone=>zone.key==='front');
  if (!front) return [];
  let ordered=horizontal;
  if (['abc-quad','abc-stabilo'].includes(id) && horizontal.length===4) {
    ordered=[horizontal[0],horizontal[3],horizontal[1],horizontal[2]];
  }
  if (id==='abc-center'&&horizontal.length===5) {
    ordered=[horizontal[0],horizontal[3],horizontal[4],horizontal[1],horizontal[2]];
  }
  const perimeter=ordered.reduce((sum,z)=>sum+z.width,0);
  const top=Math.max(...ordered.map(z=>z.y));
  const height=Math.min(...ordered.map(z=>z.y+z.height))-top;
  if (height<30) return [];
  let progress=0;
  return ordered.flatMap(zone=>{
    const start=progress/perimeter,end=(progress+zone.width)/perimeter;
    progress+=zone.width;
    const count=Math.max(2,Math.ceil(zone.width/6));
    const at=(i,t)=>[zone.x+i/count*zone.width,top+t*height];
    const waves=[];
    for (let layer=0;layer<9;layer++) {
      const curve=i=>{
        const position=start+(end-start)*i/count;
        const crest=Math.sin(Math.PI*2*(position*2+.18+layer*.007))*.055
          +Math.sin(Math.PI*2*(position*3.0-.12))*.028;
        return at(i,.69+crest+layer*.020);
      };
      const coordinates=Array.from({length:count+1},(_,i)=>curve(i));
      const edge=height*.004;
      waves.push(['M',...coordinates[0]],...coordinates.slice(1).map(point=>['L',...point]),
        ...coordinates.toReversed().map(([x,y])=>['L',x,y+edge]),['Z']);
    }
    const marks=zone===front ? ellipse('art',zone.x+zone.width*.66,zone.y+zone.height*.56,
      Math.min(zone.width*.093,zone.height*.058),Math.min(zone.width*.093,zone.height*.058)).commands : [];
    return [{zone,commands:waves,color:style.ink},{zone,commands:marks,color:style.accent}];
  });
}
