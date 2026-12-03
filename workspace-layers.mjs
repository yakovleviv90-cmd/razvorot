import {roles} from './export.mjs';

const svgNS='http://www.w3.org/2000/svg';
const icons={
  shown:'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  hidden:'M3 3l18 18 M9.2 6.4A12 12 0 0 1 12 6c6.4 0 10 6 10 6a16.8 16.8 0 0 1-3.1 3.4 M6.2 7.8C3.5 9.5 2 12 2 12s3.6 6 10 6a12 12 0 0 0 4.1-.7',
  lock:'M7 11V8a5 5 0 0 1 10 0v3 M5 11h14v10H5z',
};

function icon(path) {
  const shape=document.createElementNS(svgNS,'svg');
  shape.setAttribute('viewBox','0 0 24 24');
  shape.setAttribute('aria-hidden','true');
  shape.setAttribute('fill','none');
  shape.setAttribute('stroke','currentColor');
  shape.setAttribute('stroke-width','1.65');
  shape.setAttribute('stroke-linejoin','round');
  shape.setAttribute('stroke-linecap','round');
  const line=document.createElementNS(svgNS,'path');
  line.setAttribute('d',path);
  shape.append(line);
  return shape;
}

function layerInfo(geometry,key) {
  if(key==='artwork') {
    const ink=geometry.artwork?.find(part=>part.color&&part.color!==geometry.artwork[0]?.color);
    return {key,title:'Оформление',color:ink?.color||geometry.artwork?.[0]?.color||'#19605b'};
  }
  const fallback=roles[key];
  const profile=geometry.printColor?.technical?.[key];
  return {key,title:profile?.label||fallback.title,color:profile?.paint?.hex||fallback.color,dash:Boolean(fallback.dash)};
}

export function setupPreviewLayers({plane,list,dimensions,setDimensions,getDimensions}) {
  const overrides=new Map();
  let current, signature='', rows=new Map();
  const technicalCore=new Set(['cut','print','crease','seam','noPrint','glue','annotation']);
  const technical=key=>key!=='artwork'&&key!=='dimension';
  const note=document.createElement('p');
  note.className='art-note';
  note.textContent='Технические линии и стороны скрыты в «Оформлении».';
  note.hidden=true;
  list?.before(note);

  function visible(key) {
    if (!current) return false;
    if (key==='dimension') return getDimensions();
    if (technical(key)&&current.showTech===false) return false;
    return overrides.get(key)??(!technical(key)||current.showTech===undefined||technicalCore.has(key));
  }

  function apply() {
    const scene=plane.querySelector('svg');
    dimensions.disabled=!current;
    dimensions.setAttribute('aria-pressed',String(visible('dimension')));
    scene?.toggleAttribute('data-hide-annotations',!visible('dimension'));
    note.hidden=current?.showTech!==false;
    for (const layer of scene?.querySelectorAll('[data-preview-layer]')??[]) {
      const shown=visible(layer.dataset.previewLayer);
      if (shown) layer.removeAttribute('display');
      else layer.setAttribute('display','none');
    }
    for (const [key,control] of rows) {
      const shown=visible(key);
      control.setAttribute('aria-pressed',String(shown));
      control.disabled=technical(key)&&current.showTech===false;
      control.querySelector('.preview-layer-eye path').setAttribute('d',shown?icons.shown:icons.hidden);
    }
  }

  function createRow({key,title,color,dash}) {
    const control=document.createElement('button');
    control.type='button';
    control.className='preview-layer-row';
    control.dataset.layer=key;
    control.setAttribute('aria-label',title);
    const swatch=document.createElement('span');
    swatch.className='preview-layer-swatch';
    swatch.classList.toggle('dashed',dash);
    swatch.classList.toggle('solid',key==='artwork');
    swatch.style.setProperty('--swatch',color);
    const label=document.createElement('span');
    label.textContent=title;
    const lock=document.createElement('span');
    lock.className='preview-layer-lock';
    if(key!=='artwork') {
      lock.title='Геометрия из шаблона';
      lock.append(icon(icons.lock));
    }
    const eye=icon(icons.shown);
    eye.classList.add('preview-layer-eye');
    control.append(swatch,label,lock,eye);
    return control;
  }

  function render(geometry) {
    current=geometry;
    if(!list) {apply();return;}
    const keys=new Set(geometry?.paths.map(path=>path.role)??[]);
    if(geometry?.artwork?.length) keys.add('artwork');
    if(geometry?.warningZones?.length) keys.add('noPrint');
    if(geometry?.zones?.some(zone=>zone.width>0&&zone.height>0)) keys.add('annotation');
    if(geometry) keys.add('dimension');
    const order=['artwork',...Object.keys(roles)];
    const infos=order.filter(key=>keys.has(key)).map(key=>layerInfo(geometry,key));
    const next=JSON.stringify(infos);
    if(next!==signature) {
      signature=next;
      const active=rows.get(document.activeElement?.dataset.layer)===document.activeElement ? document.activeElement?.dataset.layer : '';
      rows=new Map(infos.map(info=>[info.key,createRow(info)]));
      list.replaceChildren(...rows.values());
      if (!rows.size) {
        const empty=document.createElement('p');
        empty.textContent='Выбери конструкцию, чтобы увидеть слои.';
        list.append(empty);
      }
      if(active) rows.get(active)?.focus({preventScroll:true});
    }
    apply();
  }

  dimensions.addEventListener('click',()=>{
    if(!current)return;
    setDimensions(!visible('dimension'));
    apply();
  });
  list?.addEventListener('click',event=>{
    const key=event.target.closest('button[data-layer]')?.dataset.layer;
    if(!key||!current)return;
    if(key==='dimension') setDimensions(!visible(key));
    else overrides.set(key,!visible(key));
    apply();
  });
  return {render,apply};
}
