import { fields, styles } from './artwork.mjs';
import { paintArtwork } from './artwork-ui.mjs';
import { pathData } from './export.mjs';
import { bounds } from './geometry.mjs';
import { importGraphic, importLogo } from './supplier-svg.mjs';
import { guidedProducts, guidedProduct, newProductDocument, productExample, workflowOptions, workflowPalette } from './product-workflow.mjs';
import { readyImages } from './product-workflow-images.mjs';

const $ = id => document.getElementById(id);
const make = (tag, properties = {}) => Object.assign(document.createElement(tag), properties);
const vector = tag => document.createElementNS('http://www.w3.org/2000/svg', tag);
const limits = new Map(fields.map(([key,,limit]) => [key,limit]));

function frontPreview(option, prefix) {
  const { composition, geometry } = option;
  const target = composition.targets.find(item => item.id.startsWith('panel:') && item.zones.some(zone => zone.key === 'front'));
  const face = target ? bounds([{ commands:target.clip }]) : geometry.area;
  const pad = Math.max(face.width,face.height)*.035;
  const svg = vector('svg');
  svg.setAttribute('viewBox', [face.left-pad,face.top-pad,face.width+2*pad,face.height+2*pad].join(' '));
  svg.setAttribute('aria-hidden','true');
  if(target) {
    const clip=vector('clipPath'), edge=vector('path'), group=vector('g');
    clip.id=prefix+'-face';
    edge.setAttribute('d',pathData(target.clip));
    clip.append(edge);
    group.setAttribute('clip-path','url(#'+clip.id+')');
    svg.append(clip,group);
    paintArtwork(group,composition.artwork,prefix);
  } else paintArtwork(svg,composition.artwork,prefix);
  return svg;
}

function fieldControl({key,label,placeholder,required},content) {
  const wrap=make('label',{className:'workflow-label',textContent:label});
  const input=make('input',{type:'text',name:key,placeholder:placeholder??'',maxLength:limits.get(key)??140,
    required:!!required,autocomplete:'off',value:content[key]??''});
  if(key==='barcode')input.inputMode='numeric';
  wrap.append(input);
  return wrap;
}

export function setupProductWorkflow({editor, localOnly, detach}) {
  const screen=$('product-workflow'), home=$('workflow-home'), productPage=$('workflow-product');
  const studio=$('workspace'), studioBar=document.querySelector('.workspace-bar');
  const skip=document.querySelector('.skip');
  const fieldArea=$('workflow-fields'), extraArea=$('workflow-extra-fields');
  const variants=$('workflow-variants'), palette=$('workflow-palette'), feedback=$('workflow-feedback');
  const panel=$('assembly-window'), dimensions=$('dimensions-tab'), fold=$('fold-toggle');
  const exportControl=$('export-contents'), homeHeading=$('workflow-home-heading'), productHeading=$('workflow-product-heading');
  const projectDialog=$('local-projects-dialog'), foldSides=$('workflow-fold-sides');
  let product, options=[], pending=false, fitting=false, mode='design', revision=0, refreshTimer;
  let lastProduct, previewPalette, transfer, workflowProjectOpening=false, returningFromAssembly=false;

  palette.append(...styles.map(style=>new Option(style.name,style.id)));
  if (!localOnly) {
    $('workflow-fit').disabled=true;
    $('workflow-open').disabled=true;
    $('workflow-logo-label').hidden=true;
    $('workflow-save').hidden=true;
    $('workflow-extra').querySelector('summary').textContent='Коды и текст оборота';
    $('workflow-home-note').textContent='Выбери изделие и попробуй оформление на учебных данных. Рабочие файлы открываются в локальной версии.';
  }

  function showMessage(value) {
    feedback.textContent=value;
    feedback.hidden=!value;
  }

  function setVisible(visible,focus=true) {
    screen.hidden=!visible;
    studio.inert=studioBar.inert=visible;
    skip.href=visible ? '#' + (productPage.hidden?homeHeading.id:productHeading.id) : '#drawing-plane';
    skip.textContent=visible?'К оформлению упаковки':'К развёртке';
    if(focus) (visible ? (productPage.hidden?homeHeading:productHeading) : $('workflow-return')).focus({preventScroll:true});
  }

  function showHome() {
    mode='design';
    workflowProjectOpening=false;
    clearTransfer();
    homeHeading.textContent='Сделать упаковку';
    showMessage('');
    productPage.hidden=true;
    home.hidden=false;
    skip.href='#'+homeHeading.id;
    screen.scrollTop=0;
    homeHeading.focus({preventScroll:true});
  }

  function clearTransfer(returnFocus=false) {
    if(returnFocus)transfer?.trigger.focus({preventScroll:true});
    transfer=undefined;
    $('workflow-transfer').hidden=true;
  }

  function requestProduct(trigger) {
    const id=trigger.dataset.product;
    if(localOnly&&mode!=='fit') {
      try {
        const from=editor.projectSnapshot();
        if(from.id!==id) {
          const candidate=newProductDocument(id,from), design=candidate.design;
          if(Object.values(design.content).some(Boolean)||design.logos.length||Object.keys(design.printColor.inks).length) {
            transfer={id,from,trigger};
            const heading=$('workflow-transfer-heading');
            heading.textContent='Перенести данные в «'+guidedProduct(id).name+'»?';
            $('workflow-transfer').hidden=false;
            heading.focus();
            return;
          }
        }
      } catch { /* An unsupported document has no transferable product. */ }
    }
    void start(id);
  }

  function setBusy(busy) {
    pending=busy;
    screen.setAttribute('aria-busy',String(busy));
    for (const control of screen.querySelectorAll('button[data-variant], button[data-product], .workflow-output button, .workflow-columns input, .workflow-columns select'))
      control.disabled=busy;
    if(!busy&&!productPage.hidden)updateSelection(editor.projectSnapshot());
  }

  function updateProductFields(document) {
    const design=document.design;
    fieldArea.replaceChildren(...product.fields.map(spec=>fieldControl(spec,design.content)));
    extraArea.replaceChildren(...[
      {key:'barcode',label:'Штрихкод',placeholder:'8 или 13 цифр'},
      {key:'qr',label:'Содержимое QR',placeholder:'Например, адрес страницы продукта'},
      {key:'details',label:'Текст оборота',placeholder:'Например, состав и условия хранения'},
      {key:'manufacturer',label:'Производитель',placeholder:'Как указано в документах'},
    ].map(spec=>fieldControl(spec,design.content)));
    const logoNames=design.logos.map(logo=>logo.name).join(', ');
    $('workflow-logo-name').hidden=!logoNames;
    $('workflow-logo-name').textContent=logoNames;
    $('workflow-logo-clear').hidden=!localOnly||!logoNames;
    $('workflow-svg-name').hidden=!design.graphics.length;
    $('workflow-svg-name').textContent=design.graphics[0]?.name??'';
  }

  function syncProduct({focus=true,resetFields=true}={}) {
    let document;
    try { document=editor.projectSnapshot(); } catch { return false; }
    product=guidedProduct(document.id);
    if(!product) return false;
    lastProduct=product.id;
    palette.value=workflowPalette(document);
    previewPalette=undefined;
    productHeading.textContent=product.name;
    home.hidden=true;
    productPage.hidden=false;
    if(!screen.hidden)skip.href='#'+productHeading.id;
    fieldArea.hidden=fitting;
    $('workflow-extra').hidden=fitting;
    $('workflow-fit-fields').hidden=!fitting;
    $('workflow-palette-label').hidden=fitting;
    $('workflow-data-heading').textContent=fitting?'Макет':'Данные товара';
    $('workflow-preview-heading').textContent=fitting?'Нанесение':'Оформление';
    productPage.querySelector('[data-workflow-action=import]').hidden=fitting;
    if(resetFields) updateProductFields(document);
    if(focus) {
      screen.scrollTop=0;
      productHeading.focus({preventScroll:true});
    }
    void updateVariants();
    return true;
  }

  function variantButton(option, selected) {
    const { choice }=option;
    const control=make('button',{className:'workflow-card workflow-variant',type:'button'});
    control.dataset.variant=choice.id;
    control.setAttribute('aria-pressed',String(selected));
    const media=make('span',{className:'workflow-preview'});
    media.append(frontPreview(option,'workflow-variant-'+choice.id));
    const caption=make('span',{className:'workflow-card-caption'});
    caption.append(make('strong',{textContent:choice.name}),make('span',{textContent:choice.hint}));
    control.append(media,caption);
    return control;
  }

  function updateSelection(document) {
    const current=options.find(option=>option.choice.id===document.design.preset);
    for(const button of variants.querySelectorAll('button[data-variant]'))
      button.setAttribute('aria-pressed',String(button.dataset.variant===document.design.preset));
    const notice=$('workflow-selection-note');
    const missing=fitting ? [] : product.fields.filter(spec=>spec.required&&!document.design.content[spec.key]?.trim());
    const issues=current?.composition.issues??[];
    const missingLabels=missing.map(spec=>spec.label.toLowerCase());
    notice.textContent=issues[0]??(missing.length?'Для готового файла добавь '+missingLabels.join(' и ')+'.':'');
    notice.hidden=!notice.textContent;
    exportAction.disabled=pending||Boolean(missing.length)||(fitting&&!document.design.graphics.length);
  }

  async function updateVariants() {
    if(productPage.hidden)return;
    const token=++revision;
    try {
      const document=editor.projectSnapshot();
      const fresh=await workflowOptions(document,{palette:previewPalette});
      if(token!==revision || productPage.hidden) return;
      options=fresh;
      if(fitting){
        const option=options.find(item=>item.choice.id===document.design.preset)??options[0];
        const fit=make('div',{className:'workflow-preview workflow-fit-preview'});
        fit.append(frontPreview(option,'workflow-fit-preview'));
        variants.replaceChildren(fit);
        const target=$('workflow-target'), previous=target.value;
        target.replaceChildren(...option.composition.targets.map(item=>new Option(item.name,item.id)));
        target.value=document.design.graphics[0]?.target??previous??'all';
      } else {
        const focused=document.activeElement?.dataset?.variant;
        variants.replaceChildren(...options.map(option=>variantButton(option,option.choice.id===document.design.preset)));
        if(focused)variants.querySelector('[data-variant="'+focused+'"]')?.focus({preventScroll:true});
      }
      updateSelection(document);
    } catch (error) {
      if(token===revision)showMessage(error.message);
    }
  }

  const exportAction=productPage.querySelector('[data-workflow-action=export]');

  async function start(id,from) {
    if(pending)return;
    clearTransfer();
    setBusy(true);
    showMessage('');
    try {
      fitting=mode==='fit';
      previewPalette=undefined;
      palette.value='';
      let existingId;
      try { existingId=editor.projectSnapshot().id; } catch { /* A supplier drawing has no editable product. */ }
      if(lastProduct!==id || existingId!==id || fitting) {
        const document=localOnly?newProductDocument(id,from):productExample(id);
        const prepared=await editor.prepareProject(document);
        await detach();
        editor.applyPreparedProject(prepared,{announce:false,openDock:false});
      }
      syncProduct();
    } catch (error) { showMessage(error.message); }
    finally { setBusy(false); }
  }

  async function chooseVariant(id,{focus=false}={}) {
    if(pending)return;
    const option=options.find(candidate=>candidate.choice.id===id);
    if(!option)return;
    setBusy(true);
    try {
      showMessage('');
      const document=editor.projectSnapshot();
      await editor.applyWorkflowDesign({...document,design:{
        ...document.design,preset:option.document.design.preset,studio:option.document.design.studio,
        style:option.document.design.style,guidePalette:option.document.design.guidePalette,
        font:option.document.design.font,bodyFont:option.document.design.bodyFont,
      }});
      updateSelection(editor.projectSnapshot());
      if(focus)variants.querySelector('[data-variant="'+id+'"]')?.focus({preventScroll:true});
    } catch (error) { showMessage(error.message); }
    finally {
      setBusy(false);
      updateSelection(editor.projectSnapshot());
    }
  }

  function editField(input) {
    if(pending || !input.name)return;
    showMessage('');
    const barcodeType=input.name==='barcode'&&/^\d{8}$/.test(input.value)?'ean8':'ean13';
    editor.applyProductData({[input.name]:input.value},{demo:!localOnly,barcodeType});
    updateSelection(editor.projectSnapshot());
    ++revision;
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(()=>void updateVariants(),65);
  }

  async function upload(input,isLogo) {
    const file=input.files[0];
    input.value='';
    if(!file || !localOnly || pending)return;
    setBusy(true);
    showMessage('');
    try {
      if(file.size>200000)throw new Error('Подойдёт SVG до 200 КБ.');
      const xml=await file.text(), name=file.name.slice(0,120), document=editor.projectSnapshot();
      if(isLogo) {
        importLogo(xml);
        const logos=document.design.logos.filter(logo=>!logo.demo);
        if(logos.length>=3)throw new Error('В проекте уже есть три логотипа. Убери один в редакторе.');
        document.design.logos=[...logos,{name,xml,on:true,turn:0}];
      } else {
        importGraphic(xml);
        document.design.graphics=[{name,xml,on:true,use:'layout',target:$('workflow-target').value||'all',
          fit:'contain',turn:0,scale:1,x:0,y:0,bleed:false,colorMode:'source'}];
      }
      await editor.applyWorkflowDesign(document);
      updateProductFields(document);
      if(!isLogo)showMessage('Макет «'+name+'» нанесён.');
    } catch (error) { showMessage(error.message); }
    finally {
      setBusy(false);
      void updateVariants();
    }
  }

  async function removeLogo() {
    setBusy(true);
    try {
      const document=editor.projectSnapshot();
      document.design.logos=[];
      await editor.applyWorkflowDesign(document);
      updateProductFields(document);
    } catch (error) { showMessage(error.message); }
    finally { setBusy(false); void updateVariants(); }
  }

  function showSide(side) {
    const control=$('fold-view');
    control.value=side;
    control.dispatchEvent(new Event('change'));
    for(const button of foldSides.querySelectorAll('button[data-workflow-side]'))
      button.setAttribute('aria-pressed',String(button.dataset.workflowSide===side));
  }

  function studioAction(action) {
    workflowProjectOpening=false;
    setVisible(false);
    if(action==='catalog') editor.selectDock('catalog');
    if(action==='dimensions') {
      editor.selectDock('dimensions');
      dimensions.focus({preventScroll:true});
    }
    if (action.startsWith('view-')) {
      returningFromAssembly=true;
      foldSides.hidden=false;
      if(panel.hidden)fold.click();
      showSide(action==='view-back'?'back':'front');
    }
  }

  screen.addEventListener('click', event=>{
    const control=event.target.closest('button');
    if(!control||pending)return;
    if(control.dataset.product) { requestProduct(control); return; }
    if(control.dataset.variant) { void chooseVariant(control.dataset.variant,{focus:true}); return; }
    const action=control.dataset.workflowAction;
    if(action==='home') showHome();
    if(action==='fit'&&localOnly) {
      clearTransfer();
      mode='fit';
      homeHeading.textContent='Примерить готовый макет';
      showMessage('Выбери изделие, затем загрузи SVG с плоскими заливками и текстом в кривых.');
      homeHeading.focus({preventScroll:true});
    }
    if(action==='transfer'&&transfer)void start(transfer.id,transfer.from);
    if(action==='new'&&transfer)void start(transfer.id);
    if(action==='cancel-transfer')clearTransfer(true);
    if(action==='projects'&&localOnly) {
      workflowProjectOpening=true;
      $('show-local-projects').click();
    }
    if(action==='import') $('load-product-data').click();
    if(action==='save'&&localOnly) $('save-artwork-project').click();
    if(action==='remove-logo'&&localOnly) void removeLogo();
    if(action==='export') {
      $('export-format').value='pdf';
      exportControl.click();
    }
    if(['expert','catalog','dimensions','view-front','view-back'].includes(action))studioAction(action);
  });

  for(const area of [fieldArea,extraArea])area.addEventListener('input',event=>editField(event.target));
  $('workflow-logo').addEventListener('change',event=>void upload(event.target,true));
  $('workflow-svg').addEventListener('change',event=>void upload(event.target,false));
  $('workflow-target').addEventListener('change',async event=>{
    if(pending)return;
    try {
      const document=editor.projectSnapshot();
      if (!document.design.graphics.length) return;
      document.design.graphics[0].target=event.target.value;
      await editor.applyWorkflowDesign(document);
      void updateVariants();
    } catch (error) { showMessage(error.message); }
  });
  palette.addEventListener('change',async()=>{
    previewPalette=palette.value;
    await updateVariants();
    const id=editor.projectSnapshot().design.preset;
    if(options.some(option=>option.choice.id===id))await chooseVariant(id);
  });

  function returnToWorkflow() {
    if(!panel.hidden)$('close-assembly').click();
    editor.selectDock('');
    setVisible(true,false);
    previewPalette=undefined;
    palette.value='';
    if(lastProduct&&syncProduct())return;
    showHome();
  }
  $('workflow-return').addEventListener('click',()=>{
    returningFromAssembly=false;
    foldSides.hidden=true;
    returnToWorkflow();
  });
  foldSides.addEventListener('click',event=>{
    const side=event.target.closest('button')?.dataset.workflowSide;
    if(side)showSide(side);
  });
  $('workflow-fold-return').addEventListener('click',()=>$('close-assembly').click());
  new MutationObserver(()=>{
    if(panel.hidden&&returningFromAssembly) {
      returningFromAssembly=false;
      foldSides.hidden=true;
      returnToWorkflow();
    }
  }).observe(panel,{attributes:true,attributeFilter:['hidden']});
  projectDialog.addEventListener('cancel',()=>{workflowProjectOpening=false;});
  projectDialog.querySelector('header button').addEventListener('click',()=>{workflowProjectOpening=false;});
  projectDialog.addEventListener('close',()=>{
    if(screen.hidden)return;
    (productPage.hidden?$('workflow-open'):productHeading).focus({preventScroll:true});
  });
  $('product-data-dialog').addEventListener('close',()=>{
    if(!screen.hidden&&!productPage.hidden) {
      syncProduct({focus:false});
      productPage.querySelector('[data-workflow-action=import]').focus({preventScroll:true});
    }
  });
  $('export-dialog').addEventListener('close',()=>{
    if(!screen.hidden&&!productPage.hidden)exportAction.focus({preventScroll:true});
  });

  const catalogue=$('workflow-products');
  for (const item of guidedProducts) {
    const card=make('button',{type:'button',className:'workflow-card workflow-product-card'});
    card.dataset.product=item.id;
    const media=make('span',{className:'workflow-preview'});
    const caption=make('span',{className:'workflow-card-caption'});
    caption.append(make('strong',{textContent:item.name}),make('span',{textContent:item.detail}));
    card.append(media,caption);
    catalogue.append(card);
    const image=readyImages[item.id];
    if(image) media.append(make('img',{src:image,alt:''}));
    else void workflowOptions(productExample(item.id)).then(([option])=>{
      media.append(frontPreview(option,'workflow-catalog-'+item.id));
    }).catch(()=>{});
  }
  if(new URLSearchParams(location.search).get('studio')!=='1')setVisible(true,false);
  return {
    onSelected() {
      if(!workflowProjectOpening || screen.hidden)return;
      workflowProjectOpening=false;
      fitting=false;
      previewPalette=undefined;
      palette.value='';
      if(!syncProduct())setVisible(false);
    },
  };
}
