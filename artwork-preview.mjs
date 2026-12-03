import { composeArtwork, defaultArtwork, styles } from './artwork.mjs';
import { defaultLeading } from './artwork-leading.mjs';
import { resolvePalette } from './print-color.mjs';
import { studioExample } from './artwork-studio.mjs';
import { bounds,rect } from './geometry.mjs';
import { calculate, defaultValues } from './templates.mjs';

const examples = new WeakMap();

export function presetExample(template,id,style,context={}) {
  const cacheKey=context.geometry??template;
  let example=examples.get(cacheKey);
  if (!example) {
    const values=defaultValues(template);
    example={values:context.values??values,geometry:context.geometry??calculate(template,values),layouts:new Map()};
    examples.set(cacheKey,example);
  }
  const key=JSON.stringify([id,style,context.studio,context.paletteOverride]);
  if (example.layouts.has(key)) return example.layouts.get(key);
  const design=defaultArtwork();
  design.preset=id;
  design.style=style;
  design.studio=context.studio??'';
  design.leading={...defaultLeading};
  if (context.paletteOverride) {
    design.printColor.inks=context.paletteOverride.inks;
    design.color=context.paletteOverride.color;
  }
  const model=studioExample(template.id);
  Object.assign(design.content,model.content);
  const form=id==='blank'||id==='warehouse-form';
  if (id==='warehouse-form' || id==='info'&&template.id==='gost-9142-a') design.content.barcode='4601234567893';
  const view=composeArtwork(template.id,example.values,example.geometry,design);
  const panels=view.targets.filter(target=>target.id.startsWith('panel:'));
  const [main]=panels;
  if (form&&main) {
    const ink=resolvePalette(design.printColor,styles.find(palette=>palette.id===style),design.color).ink.hex;
    const marks=bounds(view.artwork.filter(path=>path.color===ink||path.color==='#000000'));
    const margin=6;
    if (Number.isFinite(marks.width)&&Number.isFinite(marks.height)) {
      main.clip=rect('art',marks.left-margin,marks.top-margin,marks.width+2*margin,marks.height+2*margin).commands;
    }
  }
  const second=panels.find(target=>target.zones.some(zone=>zone.key==='side'||zone.key==='back'));
  const showSecond=main&&second && ['repeat','info','cover-wrap','cover-band','cover-contour'].includes(id)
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
