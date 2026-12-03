import {ellipse,rect} from './geometry.mjs';
import {mapCommands} from './artwork-patterns.mjs';

export const coffeeTemplate='abc-quad';
export const coffeeFields=[
  ['productType','Вид продукта',60], ['netWeight','Масса нетто',24],
  ['roast','Обжарка',60], ['origin','Происхождение',110],
];
export const coffeeDesigns=[
  {id:'coffee-type',name:'Крупный набор',hint:'Название держит всю композицию',palette:'oat',font:'noto-serif',bodyFont:'noto-sans'},
  {id:'coffee-color',name:'Цвет сорта',hint:'Цветная полоса различает сорта',palette:'marine',font:'noto-sans',bodyFont:''},
  {id:'coffee-branch',name:'Кофейная ветвь',hint:'Рисунок кофейной ветви на лицевой стороне',palette:'warm',font:'noto-sans',bodyFont:''},
];
export const coffeeDesign=id=>coffeeDesigns.find(design=>design.id===id);
export const simpleProductTemplates=[coffeeTemplate,'gost-9142-a','label-cylinder'];
export const isSimpleProductField=key=>coffeeFields.some(([field])=>field===key);
export function chooseCoffeeDesign(state,id,palette) {
  const design=coffeeDesign(id);
  if(!design)return state;
  return {...state,preset:id,studio:'',style:palette??design.palette,font:design.font,bodyFont:design.bodyFont};
}
export const coffeeSample={
  title:'Эфиопия Гуджи',productType:'Кофе в зёрнах',netWeight:'250 г',roast:'Средняя',
  origin:'Эфиопия, регион Гуджи',
  details:'Кофе для фильтра. Хранить в сухом прохладном месте. После вскрытия плотно закрывать пакет.',
  barcode:'0012345678905',
};

const box=(x,y,w,h)=>rect('art',x,y,w,h).commands;
const path=(...commands)=>commands;
const leaf=(x,y,tipX,tipY,bend)=>{
  const u=tipX-x,v=tipY-y;
  const a=(t,s)=>[x+u*t-v*s*bend,y+v*t+u*s*bend];
  return path(['M',x,y],['C',...a(.18,1.15),...a(.72,1.05),tipX,tipY],
    ['C',...a(.78,-.20),...a(.34,-.88),x,y],['Z']);
};
const vein=(x,y,tipX,tipY)=>{
  const u=tipX-x,v=tipY-y;
  const start=[x,y],tip=[x+u*.83,y+v*.83];
  const curve=(a,c,b)=>['C',...a.map((k,i)=>(k+c[i]*2)/3),...b.map((k,i)=>(k+c[i]*2)/3),...b];
  return path(['M',...start],curve(start,[x+u*.58-v*.035,y+v*.58+u*.035],tip),
    curve(tip,[x+u*.54-v*.008,y+v*.54+u*.008],start),['Z']);
};
const branchLeaves=[
  [.32,.76,.04,.68,.26],[.40,.64,.20,.43,.27],[.48,.55,.44,.28,.25],
  [.58,.46,.88,.40,.24],[.65,.36,.83,.14,.23],[.72,.26,.65,.08,.28],
  [.38,.67,.67,.74,.24],
];
const branchStem=path(['M',.115,.92],['C',.35,.76,.54,.52,.76,.17],
  ['C',.58,.51,.42,.76,.13,.935],['Z']);
const cherries=[[.52,.62,.050],[.57,.67,.043],[.63,.65,.045],[.57,.56,.042],[.21,.79,.032]];

function branch(zone, style, ornaments, clip) {
  const point=(x,y)=>[zone.x+(ornaments.x+x*ornaments.w)*zone.w,zone.y+(ornaments.y+y*ornaments.h)*zone.h];
  return [
    {color:style.ink,commands:mapCommands([...branchStem,...branchLeaves.flatMap(args=>leaf(...args))],point),clip},
    {color:style.paper,commands:mapCommands(branchLeaves.flatMap(args=>vein(...args.slice(0,4))),point),clip},
    {color:style.accent,commands:mapCommands(cherries.flatMap(([x,y,r])=>ellipse('art',x,y,r,r*.91).commands),point),clip},
  ];
}

export function coffeeDecoration(zones, style, design, surface) {
  const walls=zones.filter(zone=>zone.key!=='bottom');
  const top=Math.max(...walls.map(zone=>zone.y)),bottom=Math.min(...walls.map(zone=>zone.y+zone.h));
  const face=zones.find(zone=>zone.key==='front'),back=zones.find(zone=>zone.key==='back');
  const height=bottom-top;
  const art=[];
  if(design==='coffee-color') {
    for (const zone of walls) {
      const [x,y,width,h]=zone.background??[zone.x,zone.y,zone.w,zone.h];
      const clip=surface(zone);
      const split=top+height*.48, foot=top+height*.84;
      art.push({color:style.accent,commands:box(x,y,width,split-y),clip});
      art.push({color:style.ink,commands:box(x,foot,width,y+h-foot),clip});
      if(zone===back)art.push({color:style.paper,
        commands:box(zone.x+zone.w*.065,zone.y+zone.h*.045,zone.w*.87,zone.h*.76),clip});
      if(zone.key==='side')art.push({color:style.ink,commands:box(x+width*.48,split+height*.095,width*.04,height*.16),clip});
    }
    const point=(u,v)=>[face.x+u*face.w,face.y+v*face.h];
    const stamps=[
      [[.08,.241],[.22,.241],[.32,.154],[.45,.154],[.55,.089],[.71,.089],
        [.71,.112],[.58,.112],[.48,.178],[.35,.178],[.25,.264],[.08,.264]],
      [[.27,.275],[.42,.275],[.52,.212],[.63,.212],[.73,.165],[.73,.187],
        [.66,.232],[.55,.232],[.45,.295],[.27,.295]],
    ];
    art.push({color:style.paper,clip:surface(face),
      commands:stamps.flatMap(points=>points.map(([x,y],index)=>[index?'L':'M',...point(x,y)]).concat([['Z']]))});
  } else {
    const relative=design==='coffee-type'?.81:.83;
    for(const zone of walls) {
      const [x,,width]=zone.background??[zone.x,zone.y,zone.w];
      const clip=surface(zone), y=top+height*relative;
      art.push({color:style.accent,commands:box(x,y,width,Math.min(.62,height*.007)),clip});
      if(design==='coffee-type')art.push({color:style.ink,commands:box(x,y+height*.022,width,Math.min(.32,height*.004)),clip});
    }
    if(design==='coffee-branch') {
      art.push(...branch(face,style,{x:.06,y:.35,w:.94,h:.46},surface(face)));
      art.push(...branch(back,style,{x:.04,y:.61,w:.30,h:.17},surface(back)));
    }
  }
  return art;
}

// Fractional slots share a safe rectangle calculated by the geometry compositor.
export const coffeeFaceSlots={
  'coffee-type':{logo:[.08,.04,.30,.112],type:[.08,.224,.84,.075],title:[.08,.29,.84,.36],mass:[.08,.84,.46,.115],mark:[.56,.86,.36,.09],align:'left',size:.24},
  'coffee-color':{logo:[.73,.075,.22,.11],origin:[.078,.33,.79,.092],type:[.076,.507,.85,.058],title:[.076,.58,.85,.244],mass:[.076,.855,.40,.102],mark:[.53,.87,.40,.076],align:'left',size:.215},
  'coffee-branch':{logo:[.06,.02,.28,.088],type:[.06,.121,.88,.06],title:[.06,.205,.88,.179],mass:[.06,.855,.45,.104],mark:[.52,.862,.42,.09],align:'left',size:.175},
};
