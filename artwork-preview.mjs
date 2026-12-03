import { composeArtwork, defaultArtwork, styles } from './artwork.mjs';
import { bounds,rect } from './geometry.mjs';
import { calculate, defaultValues } from './templates.mjs';

const examples = new WeakMap();

export function presetExample(template,id,style) {
  let example=examples.get(template);
  if (!example) {
    const values=defaultValues(template);
    if (template.id==='gost-9142-a') Object.assign(values,{l:170,w:95,h:128});
    example={values,geometry:calculate(template,values),layouts:new Map()};
    examples.set(template,example);
  }
  const key=id+':'+style;
  if (example.layouts.has(key)) return example.layouts.get(key);
  const design=defaultArtwork();
  design.preset=id;
  design.style=style;
  Object.assign(design.content,{title:'Вереск',description:'Чёрный чай',details:'Листовой · 50 г'});
  const form=id==='blank'||id==='warehouse-form';
  if (id==='warehouse-form' || id==='info'&&template.id==='gost-9142-a') design.content.barcode='4601234567893';
  const view=composeArtwork(template.id,example.values,example.geometry,design);
  const panels=view.targets.filter(target=>target.id.startsWith('panel:'));
  const [main]=panels;
  if (form&&main) {
    const ink=styles.find(palette=>palette.id===style).ink;
    const marks=bounds(view.artwork.filter(path=>path.color===ink||path.color==='#000000'));
    const margin=6;
    if (Number.isFinite(marks.width)&&Number.isFinite(marks.height)) {
      main.clip=rect('art',marks.left-margin,marks.top-margin,marks.width+2*margin,marks.height+2*margin).commands;
    }
  }
  const second=panels.find(target=>target.zones.some(zone=>zone.key==='side'||zone.key==='back'));
  const showSecond=second && ['repeat','info','cover-wrap','cover-band'].includes(id)
    && main.zones[0].angle===undefined && second.zones[0].angle===undefined;
  const panes=(showSecond ? [main,second] : panels.slice(0,1))
    .map(({clip},index)=>({
      clip, box:bounds([{commands:clip}]),
      x:index===0 ? 1 : 70, w:showSecond ? index===0 ? 66 : 35 : 104,
    }));
  const result={artwork:view.artwork,panes};
  if (example.layouts.size>=16) example.layouts.delete(example.layouts.keys().next().value);
  example.layouts.set(key,result);
  return result;
}
