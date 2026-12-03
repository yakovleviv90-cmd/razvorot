import {setupDrawingViewport} from './workspace-view.mjs';

const plane=document.getElementById('drawing-plane');
const toolbar=document.querySelector('.canvas-toolbar');
const meta=document.querySelector('.workspace-meta');
const dock=document.getElementById('workbench-dock');
const assembly=document.getElementById('assembly-window');
const stackedPanels=matchMedia('(max-width: 760px)');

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

document.getElementById('fold-toggle').addEventListener('click',event=>{
  if (!dock.open) return;
  if (assembly.hidden||stackedPanels.matches) dock.dispatchEvent(new Event('workspaceyield'));
  if (stackedPanels.matches&&!assembly.hidden) {
    event.stopImmediatePropagation();
    document.getElementById('close-assembly').focus({preventScroll:true});
  }
},{capture:true});

const viewport=window.visualViewport;
const inspectorBody=document.getElementById('inspector-body');
let keyboardFrame=0;

function readKeyboard() {
  keyboardFrame=0;
  const field=document.activeElement;
  const editing=stackedPanels.matches&&viewport&&viewport.scale<=1.05&&dock.open&&
    inspectorBody.contains(field)&&field.matches('textarea,input:not([type=button],[type=file],[type=checkbox],[type=radio],[type=range],[type=color])');
  const inset=editing ? Math.max(0,document.documentElement.clientHeight-viewport.height-viewport.offsetTop) : 0;
  const keyboard=inset>70;
  document.body.toggleAttribute('data-workspace-keyboard',keyboard);
  if (!keyboard) {
    document.body.style.removeProperty('--workspace-keyboard-inset');
    document.body.style.removeProperty('--workspace-keyboard-height');
    return;
  }
  document.body.style.setProperty('--workspace-keyboard-inset',inset+'px');
  document.body.style.setProperty('--workspace-keyboard-height',viewport.height+'px');
  const fieldRect=field.getBoundingClientRect(), panelRect=inspectorBody.getBoundingClientRect();
  if (fieldRect.bottom>panelRect.bottom-8) inspectorBody.scrollTop+=fieldRect.bottom-panelRect.bottom+8;
  else if (fieldRect.top<panelRect.top+8) inspectorBody.scrollTop+=fieldRect.top-panelRect.top-8;
}

function scheduleKeyboardRead() {
  if (!keyboardFrame) keyboardFrame=requestAnimationFrame(readKeyboard);
}

if (viewport) {
  viewport.addEventListener('resize',scheduleKeyboardRead);
  viewport.addEventListener('scroll',scheduleKeyboardRead);
  document.addEventListener('focusin',scheduleKeyboardRead);
  document.addEventListener('focusout',scheduleKeyboardRead);
  stackedPanels.addEventListener('change',scheduleKeyboardRead);
}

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
