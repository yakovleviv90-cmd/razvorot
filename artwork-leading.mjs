import { bounds } from './geometry.mjs';
import { mapCommands } from './artwork-patterns.mjs';

export const leadingRanges=Object.freeze({
  title:Object.freeze({min:85,max:95}),
  body:Object.freeze({min:115,max:130}),
});

export const defaultLeading=Object.freeze({title:90,body:120});

export const leadingPresets=Object.freeze([
  Object.freeze({id:'compact',label:'Плотный',title:85,body:115}),
  Object.freeze({id:'balanced',label:'Обычный',...defaultLeading}),
  Object.freeze({id:'open',label:'Свободный',title:95,body:130}),
]);

export function validateLeading(value) {
  return Object.fromEntries(Object.entries(leadingRanges)
    .filter(([key,{min,max}])=>typeof value?.[key]==='number'&&Number.isFinite(value[key])&&value[key]>=min&&value[key]<=max)
    .map(([key])=>[key,value[key]]));
}

function separatedGlyphs(previous,current,clearance) {
  if(!previous.glyphs||!current.glyphs)return false;
  return previous.glyphs.every(before=>current.glyphs.every(after=>
    before.right-previous.left<=after.left-current.left
    ||after.right-current.left<=before.left-previous.left
    ||before.bottom+previous.baseline+clearance<=after.top+current.baseline));
}

export function leadingBlock(lines,size,percent,maxWidth,role) {
  const step=size*percent/100, clearance=size*.015;
  let width=0, top=Infinity, bottom=-Infinity, previous;
  const paths=[];
  for(const [index,{advance,ink,glyphs}] of lines.entries()) {
    const baseline=step*index;
    if(!ink.length) {
      width=Math.max(width,advance);
      continue;
    }
    const extent=bounds([{commands:ink}]);
    const left=Math.min(0,extent.left);
    const lineWidth=Math.max(advance,extent.right)-left;
    if(lineWidth>maxWidth)throw new Error('Строка не помещается в выбранном направлении.');
    const lineTop=extent.top+baseline;
    const lineBottom=extent.bottom+baseline;
    const line={ink,left,baseline,glyphs,bottom:lineBottom};
    if(previous&&lineTop<previous.bottom+clearance-size*1e-8&&!separatedGlyphs(previous,line,clearance-size*1e-8)) {
      const field=role==='title'?'В названии':'В основном тексте';
      throw new Error(field+' при '+percent+'% сближаются контуры соседних строк. Увеличь интерлиньяж, измени перенос или выбери другой шрифт.');
    }
    previous=line;
    top=Math.min(top,lineTop);
    bottom=Math.max(bottom,lineBottom);
    width=Math.max(width,lineWidth);
    paths.push(line);
  }
  if(!paths.length)return {width,height:0,ink:[]};
  return {width,height:bottom-top,ink:paths.flatMap(({ink,left,baseline})=>
    mapCommands(ink,(x,y)=>[x-left,y+baseline-top]))};
}
