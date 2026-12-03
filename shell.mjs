import {setupDrawingViewport} from './workspace-view.mjs';

const plane=document.getElementById('drawing-plane');
const toolbar=document.querySelector('.canvas-toolbar');
const meta=document.querySelector('.workspace-meta');
const dock=document.getElementById('workbench-dock');
const assembly=document.getElementById('assembly-window');
const stackedPanels=matchMedia('(max-width: 1020px)');

setupDrawingViewport(plane);

function toolbarButtons() {
  return [...toolbar.querySelectorAll('button:not(:disabled)')];
}

function setToolbarStop(current) {
  for (const button of toolbar.querySelectorAll('button')) button.tabIndex=button===current ? 0 : -1;
}

function refreshToolbar() {
  const enabled=toolbarButtons();
  setToolbarStop(enabled.find(button=>button.tabIndex===0)??enabled[0]);
}

toolbar.addEventListener('focusin',event=>setToolbarStop(event.target.closest('button')));
toolbar.addEventListener('keydown',event=>{
  if (event.altKey||event.ctrlKey||event.metaKey) return;
  const buttons=toolbarButtons();
  if (!buttons.length) return;
  const index=buttons.indexOf(document.activeElement);
  const target={ArrowLeft:(index-1+buttons.length)%buttons.length,ArrowRight:(index+1)%buttons.length,
    Home:0,End:buttons.length-1}[event.key];
  if (target===undefined) return;
  event.preventDefault();
  buttons[target].focus();
});
new MutationObserver(refreshToolbar).observe(toolbar,{subtree:true,attributes:true,attributeFilter:['disabled']});
refreshToolbar();

function updateInert() {
  assembly.inert=stackedPanels.matches&&dock.open;
}

new MutationObserver(updateInert).observe(dock,{attributes:true,attributeFilter:['open']});
stackedPanels.addEventListener('change',updateInert);
updateInert();

document.addEventListener('pointerdown',event=>{
  if (meta.open&&!meta.contains(event.target)) meta.open=false;
});
meta.addEventListener('keydown',event=>{
  if (event.key!=='Escape'||!meta.open) return;
  event.preventDefault();
  meta.open=false;
  meta.querySelector('summary').focus();
});

const exportDialog=document.getElementById('export-dialog');
exportDialog.addEventListener('keydown',event=>{
  if (event.key!=='Tab'||event.defaultPrevented) return;
  const tabbable=[...exportDialog.querySelectorAll('button,input,select,textarea,summary,a[href]')]
    .filter(control=>control.tabIndex>=0&&!control.disabled&&control.getClientRects().length);
  const boundary=event.shiftKey ? tabbable[0] : tabbable.at(-1);
  if (!boundary||document.activeElement!==boundary) return;
  event.preventDefault();
  (event.shiftKey ? tabbable.at(-1) : tabbable[0]).focus();
});
