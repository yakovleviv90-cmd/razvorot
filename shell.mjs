const drawing=document.getElementById('drawing-mode');
const flat=document.getElementById('flat-view');
const fold=document.getElementById('fold-toggle');
const neutral=document.getElementById('neutral-view');
const stage=fold.closest('.stage');

function updateView() {
  const in3d=fold.getAttribute('aria-pressed')==='true';
  flat.setAttribute('aria-pressed',String(!in3d));
  neutral.hidden=!in3d;
}

function returnToFlat() {
  if (fold.getAttribute('aria-pressed')==='true') fold.click();
}

flat.addEventListener('click',returnToFlat);
drawing.addEventListener('click',returnToFlat);
neutral.addEventListener('click',()=>{
  const active=stage.toggleAttribute('data-neutral-preview');
  neutral.setAttribute('aria-pressed',String(active));
});

new MutationObserver(updateView).observe(fold,{attributes:true,attributeFilter:['aria-pressed']});
updateView();

const viewSettings=stage.querySelector('.view-settings');
document.addEventListener('pointerdown',event=>{
  if(viewSettings.open&&!viewSettings.contains(event.target))viewSettings.open=false;
});
viewSettings.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!viewSettings.open)return;
  viewSettings.open=false;
  viewSettings.querySelector('summary').focus();
});
