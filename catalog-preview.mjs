import {calculate,defaultValues} from './templates.mjs';
import {pathData} from './export.mjs';

const svgNS='http://www.w3.org/2000/svg';
const cache=new WeakMap();

function vector(tag,attributes) {
  const shape=document.createElementNS(svgNS,tag);
  for(const [key,value] of Object.entries(attributes)) shape.setAttribute(key,value);
  return shape;
}

export function catalogThumbnail(item,fallback='') {
  if(item?.make&&cache.has(item)) return cache.get(item).cloneNode(true);
  if(!item?.make||!item.params) {
    if(!fallback)return null;
    const icon=vector('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
    icon.append(vector('path',{d:fallback,fill:'none',stroke:'currentColor'}));
    return icon;
  }
  const geometry=calculate(item,defaultValues(item));
  const {left,top,width,height}=geometry.area;
  const margin=Math.max(width,height)*.06;
  const svg=vector('svg',{
    viewBox:[left-margin,top-margin,width+2*margin,height+2*margin].join(' '),
    'aria-hidden':'true',fill:'none',
  });
  svg.classList.add('catalog-blueprint');
  const sides=new Set(['cut','print']);
  const secondary=new Set(['crease','seam','glue']);
  for (const path of geometry.paths) {
    if (!sides.has(path.role)&&!secondary.has(path.role)) continue;
    const technical=secondary.has(path.role);
    svg.append(vector('path',{
      d:pathData(path.commands),stroke:technical?'#2a766e':'currentColor',
      'stroke-width':technical?1:1.55,'vector-effect':'non-scaling-stroke',
      ...(technical?{'stroke-dasharray':'4 2'}:{}),'stroke-linejoin':'round',
    }));
  }
  cache.set(item,svg);
  return svg.cloneNode(true);
}
