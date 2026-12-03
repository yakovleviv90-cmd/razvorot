export function setupDrawingViewport(plane) {
  const scaleLabel=document.getElementById('zoom-level');
  const hand=document.getElementById('canvas-pan');
  const pointers=new Map();
  let scene, source, zoom=1, panX=0, panY=0, space=false;

  const resize=new ResizeObserver(paint);
  new MutationObserver(sync).observe(plane,{childList:true});
  new MutationObserver(reset).observe(plane,{attributes:true,attributeFilter:['data-template']});

  function sync() {
    const next=plane.querySelector(':scope > svg[viewBox]');
    if (next===scene) return;
    if (scene) resize.unobserve(scene);
    scene=next;
    source=next?.getAttribute('viewBox').trim().split(/[ ,]+/).map(Number);
    if (scene) resize.observe(scene);
    paint();
  }

  function frame() {
    if (!source || source.length!==4 || !source[2] || !source[3]) return null;
    const rect=scene.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const fit=Math.max(source[2]/rect.width,source[3]/rect.height);
    return {rect,fit};
  }

  function paint() {
    const view=frame();
    if (!view) return;
    const width=view.fit*view.rect.width/zoom, height=view.fit*view.rect.height/zoom;
    const x=source[0]+source[2]/2+panX-width/2, y=source[1]+source[3]/2+panY-height/2;
    const viewBox=[x,y,width,height].map(value=>Number(value.toFixed(5))).join(' ');
    if (scene.getAttribute('viewBox')!==viewBox) scene.setAttribute('viewBox',viewBox);
    const value=Math.round(zoom*100)+'%';
    if (scaleLabel.value!==value) scaleLabel.value=value;
  }

  function pan(dx,dy) {
    const view=frame();
    if (!view) return;
    panX-=dx*view.fit/zoom;
    panY-=dy*view.fit/zoom;
    paint();
  }

  function magnify(ratio, x, y) {
    const view=frame();
    if (!view) return;
    const next=Math.min(12,Math.max(.2,zoom*ratio));
    const units=view.fit*(1/zoom-1/next);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      panX+=(x-view.rect.left-view.rect.width/2)*units;
      panY+=(y-view.rect.top-view.rect.height/2)*units;
    }
    zoom=next;
    paint();
  }

  function reset() {
    zoom=1;
    panX=0;
    panY=0;
    paint();
  }

  function fit() {
    reset();
    plane.dispatchEvent(new Event('workspacefit'));
  }

  function pressed() {
    return hand.getAttribute('aria-pressed')==='true';
  }

  function showDragState() {
    plane.toggleAttribute('data-hand',pressed()||space);
    plane.toggleAttribute('data-dragging',pointers.size>0);
  }

  hand.addEventListener('click',()=>{
    hand.setAttribute('aria-pressed',String(!pressed()));
    showDragState();
  });
  document.getElementById('zoom-out').addEventListener('click',()=>magnify(1/1.25));
  document.getElementById('zoom-in').addEventListener('click',()=>magnify(1.25));
  document.getElementById('zoom-fit').addEventListener('click',fit);

  plane.addEventListener('wheel',event=>{
    if (!scene) return;
    event.preventDefault();
    const bumper=event.deltaMode===1 ? 17 : event.deltaMode===2 ? plane.clientHeight : 1;
    const dx=event.deltaX*bumper, dy=event.deltaY*bumper;
    if (event.ctrlKey||event.metaKey||event.deltaMode!==0||(!dx&&Math.abs(dy)>=50)) {
      magnify(Math.exp(-Math.max(-180,Math.min(180,dy))*.003),event.clientX,event.clientY);
    } else pan(-dx,-dy);
  },{passive:false});

  const position=event=>({x:event.clientX,y:event.clientY});
  plane.addEventListener('pointerdown',event=>{
    const touch=event.pointerType==='touch';
    if (!scene||pointers.size>=2||(!touch&&event.button!==1&&(event.button!==0||(!pressed()&&!space)))) return;
    event.preventDefault();
    if (!touch) plane.focus({preventScroll:true});
    pointers.set(event.pointerId,position(event));
    plane.setPointerCapture(event.pointerId);
    showDragState();
  });
  plane.addEventListener('pointermove',event=>{
    const previous=pointers.get(event.pointerId);
    if (!previous) return;
    const next=position(event);
    pointers.set(event.pointerId,next);
    const other=[...pointers].find(([id])=>id!==event.pointerId)?.[1];
    if (!other) {
      pan(next.x-previous.x,next.y-previous.y);
      return;
    }
    const lastDistance=Math.hypot(previous.x-other.x,previous.y-other.y);
    const distance=Math.hypot(next.x-other.x,next.y-other.y);
    pan((next.x-previous.x)/2,(next.y-previous.y)/2);
    if (lastDistance>3) magnify(distance/lastDistance,(next.x+other.x)/2,(next.y+other.y)/2);
  });
  for (const name of ['pointerup','pointercancel','lostpointercapture']) {
    plane.addEventListener(name,event=>{
      pointers.delete(event.pointerId);
      showDragState();
    });
  }

  plane.addEventListener('keydown',event=>{
    if (event.altKey||event.ctrlKey||event.metaKey) return;
    const shift=event.shiftKey ? 100 : 35;
    const nudge={ArrowLeft:[shift,0],ArrowRight:[-shift,0],ArrowUp:[0,shift],ArrowDown:[0,-shift]}[event.key];
    if (nudge) pan(...nudge);
    else if (event.key==='+'||event.key==='=') magnify(1.25);
    else if (event.key==='-'||event.key==='−') magnify(1/1.25);
    else if (event.key==='0'||event.key==='Home') fit();
    else if (event.key===' ') {
      space=true;
      showDragState();
    } else return;
    event.preventDefault();
  });
  addEventListener('keyup',event=>{
    if (event.key!==' '||!space) return;
    space=false;
    showDragState();
  });
  addEventListener('blur',()=>{
    space=false;
    pointers.clear();
    showDragState();
  });

  showDragState();
  sync();
}
