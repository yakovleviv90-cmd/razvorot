import { assemblyScale, panelAt, visibleAt } from './assembly-motion.mjs';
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

export function setupAssembly() {
  const plane = $('assembly-plane'), toggle = $('fold-toggle');
  const panelWindow=$('assembly-window'), close=$('close-assembly'), neutral=$('neutral-view');
  const bar = $('assembly-bar'), back = $('fold-prev'), next = $('fold-next'), play = $('fold-play');
  const progress = $('fold-progress'), view = $('fold-view'), status=$('fold-step');
  progress.step='any';
  const seamView = view.querySelector('[value="seam"]');
  const zoomIn = $('fold-zoom-in'), zoomOut = $('fold-zoom-out'), fit = $('fold-fit');
  const zoomGroup = zoomIn?.closest('.fold-zoom');
  const roundType = id => ['label-cylinder','label-cone','cup-artwork','bottle-wrap','jar-wrap'].includes(id);
  const caption = id => roundType(id) ? 'Примерить 3D' : 'Посмотреть в 3D';
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const camera = div('assembly-camera'), rig = div('assembly-rig');
  const shadow = div('assembly-contact-shadow');
  shadow.setAttribute('aria-hidden','true');
  const perspective = 1300;
  plane.tabIndex = 0;
  plane.setAttribute('aria-label','Объёмный просмотр упаковки. Стрелки поворачивают вид. Плюс и минус меняют масштаб. Ноль вписывает изделие.');
  camera.append(rig); plane.append(camera);

  let input, model, active=false, playing=false, timer=0, animation=0, position=0, shownStep;
  let yaw=-32, pitch=-18, angle='perspective', viewedId, pointer;
  let framing='trajectory', cameraRotation=new DOMMatrix();
  const zooms={trajectory:1,result:1};
  let entries=[], anchor=[0,0,0], envelope=[], resultEnvelope=[], sceneArt, sceneRevision=0;
  let mesh, meshPending=false, sceneToken=0;
  const last = () => model.steps.length - 1;
  const previousStep = () => Math.max(0,Math.ceil(position)-1);
  const nextStep = () => Math.min(last(),Math.floor(position)+1);
  function labelToggle(text) {
    toggle.setAttribute('aria-label',text);
    const label=toggle.querySelector('.sr-only');
    if (label) label.textContent=text;
  }
  const defaultAngles = () => roundType(input?.item.id) ? [-8,-12] : [-32,-18];

  function matrix(pose) {
    if (pose.affine) return new DOMMatrix(pose.affine);
    return new DOMMatrix().translateSelf(pose.x??0,pose.y??0,pose.z??0)
      .rotateAxisAngleSelf(1,0,0,pose.rx??0)
      .rotateAxisAngleSelf(0,1,0,pose.ry??0)
      .rotateAxisAngleSelf(0,0,1,pose.rz??0);
  }

  function transform(pose) {
    if (pose.affine) return 'matrix3d('+pose.affine.join(',')+')';
    return 'translate3d('+(pose.x??0)+'px,'+(pose.y??0)+'px,'+(pose.z??0)+'px) rotateX('+(pose.rx??0)+'deg) rotateY('+(pose.ry??0)+'deg) rotateZ('+(pose.rz??0)+'deg)';
  }

  function showCamera() {
    if (!active||!entries.length) return;
    cameraRotation=new DOMMatrix().rotateAxisAngleSelf(1,0,0,pitch).rotateAxisAngleSelf(0,1,0,yaw);
    const points=framing==='result' && resultEnvelope.length ? resultEnvelope : envelope;
    const zoom=zooms[framing];
    const width=plane.clientWidth, height=plane.clientHeight;
    if (!width || !height) return;
    const scale=assemblyScale(points.map(point=>cameraRotation.transformPoint(point)),width,height,perspective,zoom);
    camera.style.transform='rotateX('+pitch+'deg) rotateY('+yaw+'deg)';
    rig.style.transform='scale3d('+[scale,scale,scale].join(',')+') translate3d('+anchor.map(value=>-value+'px').join(',')+')';
    if (mesh) mesh.setCamera({width,height,perspective,scale,rotation:cameraRotation,anchor});
    else if (!meshPending) for (const entry of entries) if (entry.normal) lightPanel(entry);
    if (zoomOut) zoomOut.disabled=zoom<=.5;
    if (zoomIn) zoomIn.disabled=zoom>=2.4;
    if (fit) fit.disabled=zoom===1 && (position!==last() || framing==='result');
  }

  function setFraming(value) {
    if (value===framing) return;
    framing=value;
    showCamera();
  }

  function fitTrajectory() {
    function points(at) {
      const corners=[], transforms=new Map();
      for (const {panel,vertices} of entries) {
        const local=matrix(panelAt(panel,at));
        const world=transforms.get(panel.parent)?.multiply(local)??local;
        transforms.set(panel.id,world);
        if (!visibleAt(panel,at)) continue;
        for (const [x,y,z=0] of vertices) corners.push(world.transformPoint(new DOMPoint(x,y,z)));
      }
      return corners;
    }
    const final=points(last());
    anchor=['x','y','z'].map(axis=>(Math.min(...final.map(p=>p[axis]))+Math.max(...final.map(p=>p[axis])))/2);
    if (!anchor.every(Number.isFinite)) anchor=[0,0,0];
    envelope=[];
    resultEnvelope=[];
    // Keep only support points around the final shape so orbit stays inexpensive on flexible meshes.
    for (const x of [-1,0,1]) for (const y of [-1,0,1]) for (const z of [-1,0,1]) {
      if (!x&&!y&&!z||!final.length) continue;
      const extreme=final.reduce((best,p)=>p.x*x+p.y*y+p.z*z>best.x*x+best.y*y+best.z*z ? p : best);
      resultEnvelope.push(new DOMPoint(extreme.x-anchor[0],extreme.y-anchor[1],extreme.z-anchor[2]));
    }
    fitContactShadow(final);

    // Boxes bound each intermediate pose and keep orbit updates independent of mesh density.
    for (let i=0;i<=last()*18;i++) {
      const corners=points(i/18);
      if (!corners.length) continue;
      const extent=['x','y','z'].map((axis,n)=>{
        const projected=corners.map(p=>p[axis]);
        return [Math.min(...projected),Math.max(...projected)].map(v=>1.018*(v-anchor[n]));
      });
      for (const x of extent[0]) for (const y of extent[1]) for (const z of extent[2]) envelope.push(new DOMPoint(x,y,z));
    }
  }

  function fitContactShadow(points) {
    shadow.hidden=!last()||!points.length;
    if (shadow.hidden) return;
    const floor=Math.max(...points.map(p=>p.y));
    const height=floor-Math.min(...points.map(p=>p.y));
    const base=points.filter(p=>p.y>=floor-height*.13-.25);
    const left=Math.min(...base.map(p=>p.x)), right=Math.max(...base.map(p=>p.x));
    const far=Math.min(...base.map(p=>p.z)), near=Math.max(...base.map(p=>p.z));
    const width=Math.max(right-left,height*.23), depth=Math.max(near-far,height*.11);
    const softEdge=Math.min(width,Math.max(depth,height*.25))*.25;
    const spanX=width+2*softEdge, spanZ=depth+2*softEdge;
    shadow.style.width=spanX+'px';
    shadow.style.height=spanZ+'px';
    shadow.style.transform='translate3d('+[(left+right-spanX)/2,floor+.7,(far+near-spanZ)/2].map(n=>n+'px').join(',')+') rotateX(90deg)';
  }

  function paintFace(entry,visible) {
    const {printed,panel,index} = entry;
    if (!printed) return;
    if (visible && entry.revision!==sceneRevision) {
      const image=sourceTexture(panel,sceneArt,index);
      if (image) printed.replaceChildren(image);
      else printed.replaceChildren();
      entry.revision=sceneRevision;
    }
    printed.hidden=!visible||!printed.firstElementChild;
  }

  function updateArtwork(artwork) {
    sceneArt=(artwork??[]).map(artworkPieces);
    sceneRevision++;
  }

  function lightPanel(entry) {
    const {panel,face,printed}=entry;
    const normal=cameraRotation.transformPoint(entry.normal);
    const magnitude=Math.hypot(normal.x,normal.y,normal.z)||1;
    const side=normal.z<0&&!panel.texture ? -1 : 1;
    const facing=Math.max(0,side*(normal.x*-.36-normal.y*.66+normal.z*.66)/magnitude);
    const shade=(.23*(1-facing)).toFixed(3);
    if (shade===entry.shade) return;
    if (panel.tint && !panel.tint.startsWith('rgba')) face.style.setProperty('--face-shade',shade);
    printed?.style.setProperty('--face-shade',shade);
    entry.shade=shade;
  }

  function drawAt(at) {
    position=at;
    const contact=Math.max(0,Math.min(1,1+(at-last())*.75));
    shadow.style.opacity=String(contact*contact);
    if (mesh) { mesh.draw(at); return; }
    if (meshPending) return;
    const world=new Map();
    for (const entry of entries) {
      const {panel,pivot,face}=entry;
      const pose=panelAt(panel,at);
      const local=matrix(pose);
      const location=world.get(panel.parent)?.multiply(local)??local;
      world.set(panel.id,location);
      const visible=visibleAt(panel,at);
      face.hidden=!visible;
      paintFace(entry,visible);
      const css=transform(pose);
      if (css!==entry.transform) { pivot.style.transform=css; entry.transform=css; }
      entry.normal=visible ? location.transformPoint(new DOMPoint(0,0,1,0)) : undefined;
      if (entry.normal) lightPanel(entry);
    }
  }

  function updateControls() {
    const end=last();
    const reached=position===end;
    back.disabled=meshPending||position<=0;
    next.disabled=meshPending||reached;
    play.disabled=meshPending||end<=0;
    const action=playing ? 'Пауза' : reached ? 'Показать сборку' : position ? 'Продолжить' : 'Собрать';
    if (play.textContent!==action) play.textContent=action;
    progress.value=position.toFixed(3);
    progress.disabled=meshPending||end<=0;
    if (fit) fit.disabled=zooms[framing]===1 && (!reached || framing==='result');
    const step=Math.ceil(position);
    if (step===shownStep) return;
    shownStep=step;
    const stage=end ? (step+1)+' / '+(end+1)+' · '+model.steps[step] : model.steps[0];
    status.textContent=stage;
    progress.setAttribute('aria-valuetext',stage);
    for (const {panel,face} of entries) {
      face?.toggleAttribute('data-fold-active',model.grade==='folding'&&step>0&&step<end&&panel.poses.some(pose=>pose.step===step));
    }
  }

  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(animation);
    animation=0;
    playing=false;
  }

  function go(destination, animate = true, onEnd) {
    cancelAnimationFrame(animation);
    animation=0;
    const from=position;
    function finish() {
      drawAt(destination);
      animation=0;
      updateControls();
      if (onEnd) onEnd();
    }
    if (!animate||motion.matches||from===destination) { finish(); return; }
    const length=640*Math.abs(destination-from);
    const begin=performance.now();
    function frame(time) {
      const part=Math.min(1,(time-begin)/length);
      if (part>=1) { finish(); return; }
      const eased=part*part*(3-2*part);
      drawAt(from+(destination-from)*eased);
      updateControls();
      animation=requestAnimationFrame(frame);
    }
    animation=requestAnimationFrame(frame);
  }

  function advance() {
    if (!playing||!active) return;
    const destination=nextStep();
    go(destination,true,()=>{
      if (destination===last()) { stop(); updateControls(); return; }
      timer=setTimeout(advance,motion.matches ? 600 : 150);
    });
  }

  function start() {
    if (!model||!last()) return;
    stop();
    if (position===last()) position=0;
    setFraming('trajectory');
    drawAt(position);
    playing=true;
    updateControls();
    advance();
  }

  function createDomPanels() {
    const parents=new Map();
    rig.replaceChildren(shadow);
    for (const entry of entries) {
      const {panel}=entry;
      const pivot=div('fold-pivot'), face=div('fold-face');
      pivot.dataset.panel=panel.id;
      if (panel.round||panel.texture?.matrix||(roundType(input.item.id)&&!panel.id.startsWith('лист-'))) pivot.dataset.round='';
      if (panel.exactTexture) pivot.classList.add('fold-exact-texture');
      if (panel.vertices) { pivot.classList.add('fold-facet'); face.style.boxShadow='none'; }
      const printed=panel.texture ? div('fold-print') : undefined;
      const x=panel.offsetX??0,y=panel.offsetY??0;
      for (const pane of printed ? [face,printed] : [face]) {
        pane.style.width=panel.w+'px'; pane.style.height=panel.h+'px';
        pane.style.left=x+'px'; pane.style.top=y+'px';
        if (panel.mask ?? panel.clip) pane.style.clipPath=panel.mask ?? panel.clip;
        pivot.append(pane);
      }
      if (panel.tint) face.style.background=panel.tint;
      (parents.get(panel.parent)??rig).append(pivot);
      parents.set(panel.id,pivot);
      Object.assign(entry,{pivot,face,printed});
    }
  }

  function disposeMesh() {
    sceneToken++;
    mesh?.dispose();
    mesh=undefined;
    meshPending=false;
  }

  function build(openResult=false) {
    disposeMesh();
    const { item,values,geometry } = input;
    model=assemblyModel(item.id,values,geometry,geometry.zones);
    if (!model?.panels?.length) { show(false); return; }
    rig.replaceChildren(shadow);
    entries=model.panels.map((panel,index)=>{
      const x=panel.offsetX??0,y=panel.offsetY??0;
      return {panel,index,vertices:panel.vertices??[[x,y],[x+panel.w,y],[x,y+panel.h],[x+panel.w,y+panel.h]]};
    });
    if (viewedId!==item.id) {
      viewedId=item.id;
      [yaw,pitch]=defaultAngles();
      angle='perspective'; zooms.trajectory=zooms.result=1;
    }
    view.value=angle;
    if (openResult) framing='result';
    position=openResult ? last() : Math.min(position,last());
    shownStep=undefined;
    progress.max=last();
    $('fold-note').textContent=model.note;
    fitTrajectory();
    function ready() {
      meshPending=false;
      showCamera();
      go(position,false);
    }
    if (!model.deforming) {
      updateArtwork(geometry.artwork);
      createDomPanels();
      ready();
      return;
    }
    meshPending=true;
    updateControls();
    const token=sceneToken;
    function fallback() {
      if (token!==sceneToken) return;
      const loading=meshPending;
      disposeMesh();
      $('fold-note').textContent=model.note+' Доступен упрощённый предпросмотр.';
      updateArtwork(input.geometry.artwork);
      createDomPanels();
      if (loading) ready();
      else drawAt(position);
    }
    import('./assembly-mesh-view.mjs').then(({createMeshView})=>{
      if (token!==sceneToken||!active) return;
      mesh=createMeshView(plane,model,fallback);
      if (!mesh) return;
      mesh.setArtwork(input.geometry);
      ready();
    }).catch(fallback);
  }

  function show(on, returnFocus=false) {
    stop();
    active=on;
    if (panelWindow) panelWindow.hidden=!on;
    plane.hidden=!on;
    bar.hidden=!on;
    view.hidden=!on;
    if (zoomGroup) zoomGroup.hidden=!on;
    labelToggle(on ? 'Закрыть 3D-сборку' : caption(input?.item.id));
    toggle.setAttribute('aria-pressed',String(on));
    if (!on) {
      disposeMesh();
      if (returnFocus && !toggle.disabled) toggle.focus({preventScroll:true});
      return;
    }
    seamView.hidden=!roundType(input.item.id);
    build(true);
    if (active && panelWindow) plane.focus({preventScroll:true});
  }

  function zoomBy(factor) {
    zooms[framing]=Math.max(.5,Math.min(2.4,zooms[framing]*factor));
    showCamera();
  }
  function fitCamera() {
    framing=position===last() ? 'result' : 'trajectory';
    zooms[framing]=1;
    showCamera();
    if (fit?.disabled && document.activeElement===fit) plane.focus({preventScroll:true});
  }
  function orbitTo(target) { angle=target; view.value=target; showCamera(); }

  function seek(destination, animate=false) {
    if (!model||!Number.isFinite(destination)) return;
    if (Math.abs(destination-position)<.0005) {
      if (playing) { stop(); updateControls(); }
      return;
    }
    stop();
    setFraming('trajectory');
    go(destination,animate);
  }

  toggle.addEventListener('click',()=> { if (input?.item.make && input.geometry) show(!active,active); });
  close?.addEventListener('click',()=>show(false,true));
  panelWindow?.addEventListener('keydown',event=>{
    if (event.key!=='Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    const options=event.target.closest('.assembly-options[open]');
    if (options) {
      options.open=false;
      options.querySelector('summary')?.focus({preventScroll:true});
      return;
    }
    show(false,true);
  });
  if (panelWindow) neutral?.addEventListener('click',()=>{
    const enabled=panelWindow.toggleAttribute('data-neutral-preview');
    neutral.setAttribute('aria-pressed',String(enabled));
  });
  progress.addEventListener('input',()=>seek(progress.valueAsNumber));
  progress.addEventListener('keydown',event=>{
    if (event.altKey||event.ctrlKey||event.metaKey) return;
    const key=event.key;
    if (!['ArrowLeft','ArrowDown','ArrowRight','ArrowUp','Home','End','PageDown','PageUp'].includes(key)) return;
    event.preventDefault();
    if (key==='Home') seek(0);
    else if (key==='End') seek(last());
    else if (['ArrowLeft','ArrowDown','PageDown'].includes(key)) seek(previousStep());
    else seek(nextStep());
  });
  play.addEventListener('click',()=> { if (playing) { stop(); updateControls(); } else start(); });
  back.addEventListener('click',()=>seek(previousStep(),true));
  next.addEventListener('click',()=>seek(nextStep(),true));
  view.addEventListener('change',()=>{
    const angles={perspective:defaultAngles(),front:[0,0],back:[180,0],side:[-90,0],top:[0,-76],bottom:[0,76],seam:[180,-8]};
    if (!angles[view.value]) return;
    [yaw,pitch]=angles[view.value];
    orbitTo(view.value);
  });
  $('fold-rotate').addEventListener('click',()=> { yaw=(yaw+45)%360; orbitTo('custom'); });
  zoomIn?.addEventListener('click',()=>zoomBy(1.25));
  zoomOut?.addEventListener('click',()=>zoomBy(.8));
  fit?.addEventListener('click',fitCamera);
  plane.addEventListener('keydown',event=>{
    if (event.altKey||event.ctrlKey||event.metaKey) return;
    if (['+','=','-','0'].includes(event.key)) {
      event.preventDefault();
      if (event.key==='0') fitCamera();
      else zoomBy(event.key==='-'?.8:1.25);
      return;
    }
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    if (event.key==='ArrowLeft') yaw-=12;
    if (event.key==='ArrowRight') yaw+=12;
    if (event.key==='ArrowUp') pitch=Math.max(-76,pitch-8);
    if (event.key==='ArrowDown') pitch=Math.min(76,pitch+8);
    orbitTo('custom');
  });
  plane.addEventListener('pointerdown',event=>{
    if (!event.isPrimary || event.button!==0) return;
    pointer={id:event.pointerId,x:event.clientX,y:event.clientY};
    plane.setPointerCapture(event.pointerId);
  });
  plane.addEventListener('pointermove',event=>{
    if (pointer?.id!==event.pointerId) return;
    yaw+=(event.clientX-pointer.x)*.6;
    pitch=Math.max(-76,Math.min(76,pitch-(event.clientY-pointer.y)*.4));
    pointer.x=event.clientX; pointer.y=event.clientY;
    orbitTo('custom');
  });
  plane.addEventListener('lostpointercapture',()=> { pointer=undefined; });
  document.addEventListener('visibilitychange',()=> { if (document.hidden&&active&&playing) { stop(); updateControls(); } });
  motion.addEventListener('change',()=>{
    if (motion.matches&&active) { stop(); updateControls(); }
  });
  new ResizeObserver(showCamera).observe(plane);

  return {
    update(item,values,geometry) {
      const changed=input?.item.id!==item.id;
      const shapeChanged=changed||Object.keys(values).some(key=>input?.values[key]!==values[key]);
      input={item,values,geometry};
      toggle.disabled=!item.make||!geometry;
      if (!active) labelToggle(caption(item.id));
      if (active && toggle.disabled) show(false);
      else if (active && shapeChanged) {
        stop();
        seamView.hidden=!roundType(item.id);
        build(changed);
      } else if (active) {
        if (mesh) mesh.setArtwork(geometry);
        else if (!meshPending) {
          updateArtwork(geometry.artwork);
          for (const entry of entries) paintFace(entry,!entry.face.hidden);
        }
      }
    },
  };
}
