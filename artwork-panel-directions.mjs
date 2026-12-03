import { ellipse, rect } from './geometry.mjs';

const rectangle = (x,y,w,h) => rect('art',x,y,w,h).commands;

export const panelPresets = [
  { id:'framed', name:'Название в рамке' },
  { id:'emblem', name:'Крупный знак' },
];

export function panelDirection(id, room, style) {
  const { x,y,w,h }=room;
  if (id==='framed') {
    const inset=Math.min(w,h)*.085;
    if (w-2*inset < 10||h-2*inset < 9) return null;
    const edge=Math.max(.28,Math.min(1.6,inset*.44));
    const border=[...rectangle(x,y,w,h),...rectangle(x+edge,y+edge,w-2*edge,h-2*edge)];
    return {room:{ x:x+inset,y:y+inset,w:w-2*inset,h:h-2*inset },art:[{color:style.ink,commands:border,evenOdd:true}]};
  }
  if (id==='emblem') {
    if (w < 20||h < 28) return null;
    const radius=Math.min(w*.23,h*.25,39), center=x+w/2;
    const peak=y+h*.46-radius;
    const disk=ellipse('art',center,peak,radius,radius).commands;
    const line=radius*.11;
    const beams=[-.42,-.04,.34].flatMap((height,i)=>
      rectangle(center-radius*[.43,.57,.45][i],peak+height*radius,line+[.76,.99,.69][i]*radius,line));
    const separator=y+h*.56;
    return {room:{x,y:separator,w,h:y+h-separator},
      logoRoom:{x,y,w,h:h*.48},art:[{color:style.accent,commands:[...disk,...beams],evenOdd:true}]};
  }
  return null;
}
