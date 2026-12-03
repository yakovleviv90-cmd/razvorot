import { assemblyModel } from './assembly-model.mjs';
import { bounds } from './geometry.mjs';
import { paintArtwork } from './artwork-ui.mjs';

const $ = id => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';
const artworkBounds = new WeakMap();
const textureCuts = new WeakMap();

function div(className) {
  const item = document.createElement('div');
  item.className = className;
  return item;
}

function artworkPieces(item) {
  let outline=artworkBounds.get(item.commands);
  if (!outline) {
    const box=bounds([item]);
    const groups=[];
    if (item.commands.length>=160) {
      for (const command of item.commands) {
        if (command[0]==='M'||!groups.length) groups.push([]);
        groups.at(-1).push(command);
      }
    }
    outline={box,pieces:groups.length<5 ? undefined : groups.map(commands=>({commands,box:bounds([{commands}])}))};
    artworkBounds.set(item.commands,outline);
  }
  return {item,...outline};
}

function sourceTexture(panel,art,index) {
  const area = panel.texture;
  if (!area) return null;
  const intersects=box=>box.left<=area.left+area.width && box.right>=area.left
    && box.top<=area.top+area.height && box.bottom>=area.top;
  let cuts=textureCuts.get(area);
  if (!cuts) { cuts=new WeakMap(); textureCuts.set(area,cuts); }
  const items=[];
  for (const {item,box,pieces} of art) {
    if (!intersects(box)) continue;
    if (!pieces) items.push(item);
    else {
      if (!cuts.has(item.commands)) cuts.set(item.commands,pieces.filter(piece=>intersects(piece.box)).flatMap(piece=>piece.commands));
      const commands=cuts.get(item.commands);
      if (commands.length) items.push({...item,commands});
    }
  }
  if (!items.length) return null;
  const svg = document.createElementNS(svgNS,'svg');
  svg.setAttribute('viewBox',(area.matrix ? [0,0,panel.w,panel.h] : [area.left,area.top,area.width,area.height]).join(' '));
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  paintArtwork(svg, items, 'fold-art-'+index);
  if (area.matrix) svg.querySelector('[data-artwork]').setAttribute('transform','matrix('+area.matrix.join(' ')+')');
  return svg;
}

export function setupAssembly({onFlat}) {
  const plane = $('assembly-plane'), toggle = $('fold-toggle');
  const bar = $('assembly-bar'), back = $('fold-prev'), next = $('fold-next'), play = $('fold-play');
  const progress=$('fold-progress'),view=$('fold-view');
  const endView=view.querySelector('[value="seam"]');
  const roundType=id=>['label-cylinder','label-cone','cup-artwork','bottle-wrap','jar-wrap'].includes(id);
  const caption=id=>roundType(id) ? 'Примерить 3D' : 'Собрать 3D';
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const camera = div('assembly-camera'), rig = div('assembly-rig');
  plane.tabIndex = 0;
  plane.setAttribute('aria-label','Объёмный просмотр упаковки. Стрелки поворачивают вид.');
  camera.append(rig); plane.append(camera);
  let input, model, active=false, playing=false, timer=0, step=0, yaw=-32, pitch=-18, entries=[], vertices=[], pointer, cameraFrame=0, entrance=0, foldEnvelope, sceneArt, sceneRevision=0;

  function matrix(pose) {
    return new DOMMatrix().translateSelf(pose.x,pose.y,pose.z)
      .rotateAxisAngleSelf(1,0,0,pose.rx??0)
      .rotateAxisAngleSelf(0,1,0,pose.ry??0)
      .rotateAxisAngleSelf(0,0,1,pose.rz??0);
  }

  function moveCamera(animate=false, sweep) {
    if (!active||!vertices.length) return;
    const orbit=new DOMMatrix().rotateAxisAngleSelf(1,0,0,pitch).rotateAxisAngleSelf(0,1,0,yaw);
    const framing=sweep ?? (step < model.steps.length - 1 ? foldEnvelope : undefined);
    const points=(framing ?? vertices).map(point=>orbit.transformPoint(point));
    const extremes=axis=>[Math.min(...points.map(p=>p[axis])),Math.max(...points.map(p=>p[axis]))];
    const [left,right]=extremes('x'), [top,bottom]=extremes('y'), [far,near]=extremes('z');
    // Keep the scaled depth below 200 px so perspective cannot stretch past the frame margin.
    let factor=Math.min(plane.clientWidth*.78/Math.max(1,right-left),
      plane.clientHeight*.70/Math.max(1,bottom-top),400/Math.max(1,near-far));
    if (framing) factor*=.88;
    const centre=[(left+right)/2,(top+bottom)/2,(far+near)/2];
    let dx=0,dy=0;
    function place() {
      const shift=centre.map((value,i)=>-value*factor+[dx,dy,0][i]);
      camera.style.transform='translate3d('+shift.map(value=>value+'px').join(',')+') rotateX('+pitch+'deg) rotateY('+yaw+'deg)';
      rig.style.transform='scale('+factor+')';
    }
    plane.classList.toggle('assembly-stepping',animate);
    place();
    const frame=++cameraFrame;
    requestAnimationFrame(async()=>{
      if (frame!==cameraFrame||!active) return;
      if (animate) {
        const transitions=[camera,rig,...entries.map(({pivot})=>pivot)].flatMap(node=>node.getAnimations());
        await Promise.allSettled(transitions.map(animation=>animation.finished));
      }
      if (frame!==cameraFrame||!active) return;
      if (sweep && step === model.steps.length - 1) { moveCamera(true); return; }
      const frameBox=plane.getBoundingClientRect();
      // Clipped CSS faces project differently from the nominal corners; verify the settled fit.
      for (let attempt=0; attempt<3; attempt++) {
        const boxes=entries.filter(({face})=>!face.hidden).map(({face})=>face.getBoundingClientRect());
        const x1=Math.min(...boxes.map(box=>box.left)), x2=Math.max(...boxes.map(box=>box.right));
        const y1=Math.min(...boxes.map(box=>box.top)), y2=Math.max(...boxes.map(box=>box.bottom));
        if (x1>=frameBox.left+4&&x2<=frameBox.right-4&&y1>=frameBox.top+4&&y2<=frameBox.bottom-4) break;
        const ratio=Math.min(1,frameBox.width*.85/Math.max(1,x2-x1),frameBox.height*.82/Math.max(1,y2-y1));
        factor*=ratio;
        dx=(dx+(frameBox.left+frameBox.right-x1-x2)/2)*ratio;
        dy=(dy+(frameBox.top+frameBox.bottom-y1-y2)/2)*ratio;
        plane.classList.remove('assembly-stepping');
        place();
      }
    });
  }

  function poseAt(panel, at) {
    return panel.poses.findLast(pose => pose.step<=at) ?? panel.poses[0];
  }

  function projectedCorners(frame, previous, fraction, light = false) {
    const points=[], transforms=new Map();
    for (const { panel, pose, visible, face, printed } of frame) {
      const from=poseAt(panel,previous);
      const current=fraction===1 ? pose : Object.fromEntries(['x','y','z','rx','ry','rz']
        .map(key => [key, (from[key]??0)*(1-fraction)+(pose[key]??0)*fraction]));
      const local=matrix(current);
      const parent=transforms.get(panel.parent);
      const location=parent ? parent.multiply(local) : local;
      transforms.set(panel.id,location);
      if (light && visible) {
        const normal=location.transformPoint(new DOMPoint(0,0,1,0));
        const facing=Math.max(0,normal.x*.35-normal.y*.73+normal.z*.59);
        const shade=String(.14*(1-facing));
        if (panel.tint && !panel.tint.startsWith('rgba')) face.style.setProperty('--face-shade',shade);
        printed?.style.setProperty('--face-shade',shade);
      }
      if (visible) {
        const x=panel.offsetX??0,y=panel.offsetY??0;
        for (const u of [x,x+panel.w]) for (const v of [y,y+panel.h]) points.push(location.transformPoint(new DOMPoint(u,v)));
      }
    }
    return points;
  }

  function frameAt(at) {
    return entries.map(entry => {
      const {panel}=entry;
      return {...entry, pose:poseAt(panel,at), visible:at>=(panel.visibleFrom??0) && at<=(panel.visibleUntil??Infinity)};
    });
  }

  function paintFace(entry,visible) {
    const {printed,panel,index}=entry;
    if (!printed) return;
    if (visible && entry.revision!==sceneRevision) {
      const image=sourceTexture(panel,sceneArt,index);
      if (image) { printed.replaceChildren(image); }
      else printed.replaceChildren();
      entry.revision=sceneRevision;
    }
    printed.hidden=!visible||!printed.firstElementChild;
  }

  function updateArtwork(artwork) {
    sceneArt=(artwork??[]).map(artworkPieces);
    sceneRevision++;
  }

  function showStep(animate = true) {
    plane.classList.toggle('assembly-static', !animate);
    const frame=frameAt(step);
    for (const [index,{panel,pivot,face,pose,visible}] of frame.entries()) {
      face.hidden=!visible;
      paintFace(entries[index],visible);
      face.toggleAttribute('data-fold-active', model.grade === 'folding' && step > 0
        && step < model.steps.length - 1 && panel.poses.some(pose => pose.step === step));
      pivot.style.transform='translate3d('+pose.x+'px,'+pose.y+'px,'+pose.z+'px) rotateX('+(pose.rx??0)+'deg) rotateY('+(pose.ry??0)+'deg) rotateZ('+(pose.rz??0)+'deg)';
    }
    vertices=projectedCorners(frame,step,1,true);
    const last=model.steps.length-1;
    back.disabled=step<=0;
    next.disabled=step>=last;
    play.disabled=last<=0;
    play.textContent=playing ? 'Пауза' : step===last ? 'Сначала' : step ? 'Пуск' : 'Собрать';
    play.setAttribute('aria-label', playing ? 'Пауза' : step===last ? 'Сначала' : step ? 'Продолжить сборку' : 'Собрать');
    const stage = last ? (step+1)+' / '+(last+1)+' · '+model.steps[step] : model.steps[0];
    $('fold-step').textContent=stage;
    progress.max=last;
    progress.value=step;
    progress.disabled=last<=0;
    progress.setAttribute('aria-valuetext', stage);
    moveCamera(animate, animate && !motion.matches && step === last ? foldEnvelope : undefined);
  }

  function stop() {
    clearTimeout(timer);
    playing=false;
  }

  function tick() {
    if (!playing||!active||!model) return;
    const last=model.steps.length-1;
    if (step>=last) { stop(); showStep(); return; }
    step++;
    if (step===last) stop();
    showStep();
    if (playing) timer=setTimeout(tick,motion.matches ? 720 : 1030);
  }

  function start(delay = motion.matches ? 420 : 570) {
    if (!model||model.steps.length<=1) return;
    stop();
    if (step===model.steps.length-1) {
      step=0;
      if (!motion.matches) delay=Math.max(delay,820);
    }
    playing=true;
    showStep();
    timer=setTimeout(tick,delay);
  }

  function build(reset, animate = true) {
    const { item,values,geometry } = input;
    model=assemblyModel(item.id,values,geometry,geometry.zones);
    if (!model?.panels?.length) { show(false); return; }
    updateArtwork(geometry.artwork);
    const parents=new Map();
    rig.replaceChildren();
    entries=model.panels.map((panel,index)=>{
      const pivot=div('fold-pivot'), face=div('fold-face');
      pivot.dataset.panel=panel.id;
      if (panel.round||panel.texture?.matrix||(roundType(item.id)&&!panel.id.startsWith('лист-'))) pivot.dataset.round='';
      const printed=panel.texture ? div('fold-print') : undefined;
      for (const pane of printed ? [face,printed] : [face]) {
        pane.style.width=panel.w+'px'; pane.style.height=panel.h+'px';
        pane.style.left=(panel.offsetX??0)+'px'; pane.style.top=(panel.offsetY??0)+'px';
        if (panel.mask ?? panel.clip) pane.style.clipPath=panel.mask ?? panel.clip;
        pivot.append(pane);
      }
      if (panel.tint) face.style.background=panel.tint;
      (parents.get(panel.parent)??rig).append(pivot);
      parents.set(panel.id,pivot);
      return {panel,pivot,face,printed,index};
    });
    // Use one camera framing through the folds so a flap remains within the viewport while moving.
    foldEnvelope=model.grade === 'folding' && !motion.matches ? model.steps.slice(1).flatMap((_,index) => {
      const frame=frameAt(index+1);
      return [0,.125,.25,.375,.5,.625,.75,.875,1].flatMap(fraction=>projectedCorners(frame,index,fraction));
    }) : undefined;
    if (reset) step=0;
    step=Math.min(step,model.steps.length-1);
    $('fold-note').textContent=model.note;
    showStep(animate);
  }

  function show(on) {
    stop();
    cancelAnimationFrame(entrance);
    active=on;
    plane.hidden=!on;
    bar.hidden=!on;
    $('drawing-plane').hidden=on;
    $('drawing-plane').closest('.stage').querySelector('.stage-foot').hidden=on;
    $('drawing-plane').closest('.stage').querySelector('.zoom').hidden=on;
    $('stage-mode-label').textContent=on ? 'Сборка' : 'Развёртка';
    view.hidden=!on;
    toggle.querySelector('span').textContent=on ? 'К развёртке' : caption(input?.item.id);
    toggle.setAttribute('aria-pressed',String(on));
    if (!on) { onFlat(); return; }
    yaw=0; pitch=0;
    build(true, false);
    if (!active) return;
    const targetYaw=roundType(input.item.id)?-8:-32,targetPitch=roundType(input.item.id)?-12:-18;
    endView.hidden=!roundType(input.item.id);
    view.value='perspective';
    if (motion.matches || model.grade === 'flat') {
      if (model.grade !== 'flat') { yaw=targetYaw; pitch=targetPitch; }
      start();
    } else {
      entrance=requestAnimationFrame(() => {
        entrance=requestAnimationFrame(() => {
          if (!active) return;
          yaw=targetYaw; pitch=targetPitch;
          start(820);
        });
      });
    }
  }

  toggle.addEventListener('click',()=> { if (input?.item.make && input.geometry) show(!active); });
  progress.addEventListener('input', () => {
    cancelAnimationFrame(entrance);
    stop();
    step=progress.valueAsNumber;
    showStep(false);
  });
  play.addEventListener('click',()=> {
    cancelAnimationFrame(entrance);
    if (playing) { stop(); showStep(); }
    else start();
  });
  back.addEventListener('click',()=> {
    cancelAnimationFrame(entrance);
    stop(); step=Math.max(0,step-1); showStep();
  });
  next.addEventListener('click',()=> {
    cancelAnimationFrame(entrance);
    stop(); step=Math.min(model.steps.length-1,step+1); showStep();
  });
  function setView(value) {
    const perspective=roundType(input.item.id) ? [-8,-12] : [-32,-18];
    const angles={perspective,front:[0,0],back:[180,0],top:[0,-76],seam:[180,-8]};
    if (!angles[value]) return;
    cancelAnimationFrame(entrance);
    [yaw,pitch]=angles[value];
    moveCamera(true);
  }
  view.addEventListener('change',()=>setView(view.value));
  $('fold-rotate').addEventListener('click',()=>{ view.value='custom'; yaw=(yaw+45)%360; moveCamera(true); });
  plane.addEventListener('keydown',event=>{
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    if (event.key==='ArrowLeft') yaw-=12;
    if (event.key==='ArrowRight') yaw+=12;
    if (event.key==='ArrowUp') pitch=Math.max(-65,pitch-8);
    if (event.key==='ArrowDown') pitch=Math.min(45,pitch+8);
    view.value='custom'; moveCamera();
  });
  plane.addEventListener('pointerdown',event=>{
    if (event.button!==0) return;
    pointer={id:event.pointerId,x:event.clientX,y:event.clientY};
    plane.setPointerCapture(event.pointerId);
  });
  plane.addEventListener('pointermove',event=>{
    if (pointer?.id!==event.pointerId) return;
    yaw+=(event.clientX-pointer.x)*.6;
    pitch=Math.max(-65,Math.min(45,pitch-(event.clientY-pointer.y)*.4));
    pointer.x=event.clientX; pointer.y=event.clientY;
    view.value='custom'; moveCamera();
  });
  plane.addEventListener('lostpointercapture',()=> { pointer=undefined; });
  new ResizeObserver(()=>moveCamera()).observe(plane);

  return {
    update(item,values,geometry) {
      const changed=input?.item.id!==item.id;
      const shapeChanged=changed||Object.keys(values).some(key=>input?.values[key]!==values[key]);
      input={item,values,geometry};
      toggle.disabled=!item.make||!geometry;
      if (!active) toggle.querySelector('span').textContent=caption(item.id);
      else {
        endView.hidden=!roundType(item.id);
        if (endView.hidden&&view.value==='seam') view.value='custom';
      }
      if (active && toggle.disabled) show(false);
      else if (active && shapeChanged) { cancelAnimationFrame(entrance); stop(); build(changed,false); }
      else if (active) {
        updateArtwork(geometry.artwork);
        for (const entry of entries) paintFace(entry,!entry.face.hidden);
      }
    },
  };
}
