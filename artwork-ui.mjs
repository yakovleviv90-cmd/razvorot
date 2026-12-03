import { activeTemplates, validPreset } from './catalog-items.mjs';
import { applyArtworkFields, artworkVersion, composeArtwork, defaultArtwork, demoArtwork, demoArtworkIssues, fields, presetsFor, styles, validateArtwork, warehouse } from './artwork.mjs';
import { patterns, patternCommands } from './artwork-patterns.mjs';
import { artworkFont, cyrillicFonts, defaultFont, defaultFontId, fontCategories, googleFonts } from './artwork-fonts.mjs';
import { importGraphic, importLogo } from './supplier-svg.mjs';
import { pathData } from './export.mjs';
import { setupColorEditor } from './print-color-ui.mjs';
import { colorForExport, projectLimit, resolvePalette } from './print-color.mjs';
import { presetExample } from './artwork-preview.mjs';
import { studioSystem, systemsForTemplate } from './artwork-studio.mjs';
import { portableKind, portableLimit } from './portable-project.mjs';
import { setupArtworkLeading } from './artwork-leading-ui.mjs';
import { isSimpleProductField, simpleProductTemplates } from './coffee-design.mjs';

const $ = id => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';
const previewPathStrings = new WeakMap();

function dom(tag, properties = {}) {
  return Object.assign(document.createElement(tag), properties);
}

function vector(tag, attributes) {
  const element = document.createElementNS(svgNS, tag);
  for (const [key,value] of Object.entries(attributes)) element.setAttribute(key,value);
  return element;
}

function turnButton(label, angle) {
  const button = dom('button',{type:'button',className:'art-turn'});
  const icon = vector('svg',{viewBox:'0 0 16 16','aria-hidden':'true'});
  icon.append(vector('path',{d:'M7 2h4v2h2v2h2v4h-2V6h-2V4H7v2h3L6 10 2 6h3V4h2zM3 9h2v3h3v2H5v-2H3z',fill:'currentColor'}));
  button.append(icon,document.createTextNode(''));
  button.dataset.turnLabel=label;
  showTurn(button,angle);
  return button;
}

function showTurn(button,angle) {
  button.lastChild.textContent=angle+'°';
  button.setAttribute('aria-label','Повернуть на 90°. '+button.dataset.turnLabel+'. Сейчас '+angle+'°.');
  button.title=button.getAttribute('aria-label');
}

function thumbnail(id) {
  const image = vector('svg',{viewBox:'0 0 42 23','aria-hidden':'true'});
  if (id === 'none') return image;
  if (id === 'illustration') image.append(vector('path', {d:'M8 16l8-6 7 3 6-7 5 10z',fill:'currentColor'}));
  else image.append(vector('path',{d:pathData(patternCommands(id,{left:0,top:0,width:42,height:23},1,1,0)),fill:'currentColor','fill-rule':'evenodd'}));
  return image;
}

function previewPathData(commands) {
  if (!previewPathStrings.has(commands)) previewPathStrings.set(commands,pathData(commands));
  return previewPathStrings.get(commands);
}

export function paintArtwork(root, artwork, prefix = 'preview-art') {
  const clips = new Map(), definitions = vector('defs',{}), layer = vector('g',{'data-artwork':'true'});
  for (const item of artwork) {
    const path = vector('path',{fill:item.color,d:previewPathData(item.commands),'fill-rule':item.evenOdd ? 'evenodd' : 'nonzero'});
    if (item.clip) {
      if (!clips.has(item.clip)) {
        const id = prefix + '-clip-' + clips.size;
        const clip = vector('clipPath',{id});
        clip.append(vector('path',{d:previewPathData(item.clip)}));
        definitions.append(clip);
        clips.set(item.clip,id);
      }
      path.setAttribute('clip-path','url(#'+clips.get(item.clip)+')');
    }
    layer.append(path);
  }
  root.append(definitions,layer);
}

function layoutThumbnail(template,id,style,context={},prefix='preset-'+id) {
  const svg=vector('svg',{viewBox:'0 0 106 55','aria-hidden':'true'});
  const {artwork,panes}=presetExample(template,id,style,context);
  for (const [index,pane] of panes.entries()) {
    const {left,top,width,height}=pane.box;
    if (!(width>0&&height>0)) continue;
    const scale=Math.min(pane.w/width,53/height);
    const x=pane.x+(pane.w-width*scale)/2-left*scale, y=1+(53-height*scale)/2-top*scale;
    const clipId=prefix+'-panel-'+index;
    const frame=vector('clipPath',{id:clipId});
    frame.append(vector('path',{d:previewPathData(pane.clip)}));
    const sample=vector('g',{transform:`translate(${x} ${y}) scale(${scale})`});
    const outline=vector('path',{d:previewPathData(pane.clip),fill:'#fff',stroke:'#777','stroke-width':'.7','vector-effect':'non-scaling-stroke'});
    const clipped=vector('g',{'clip-path':`url(#${clipId})`});
    paintArtwork(clipped,artwork,prefix+'-'+index);
    sample.append(frame,outline,clipped);
    svg.append(sample);
  }
  return svg;
}

function paletteSamples(colors) {
  const bar=vector('svg',{viewBox:'0 0 72 16',preserveAspectRatio:'none','aria-hidden':'true'});
  for (const [index,role] of ['paper','accent','ink'].entries()) {
    bar.append(vector('rect',{x:index*24,y:0,width:24,height:16,fill:colors[role].hex}));
  }
  return bar;
}

export function setupArtworkEditor({ update, select, getValues, getValidValues, applyDraft, download, notify, onOpenProjectFile,
  onOpenNamedProjectFile, allowLocalFiles=true }) {
  const projects = new Map();
  let active, enabled = false, dock = '';
  const dockWindow = $('workbench-dock'), dockBody=$('inspector-body');
  const dockScroll=new Map(), dockFocus=new Map();
  const dockTools = new Map([['catalog','catalog-tab'],['dimensions','dimensions-tab'],['artwork','artwork-mode'],['layers','layers-tab']]);
  const dockTitles = { catalog:'Каталог', dimensions:'Конструкция', artwork:'Оформление', layers:'Слои' };
  const panel = $('artwork-settings'), fieldPanel = $('artwork-fields');
  const picker = $('font-picker'), fontOptions = $('font-options'), fontSearch = $('font-search');
  const fontRole=$('artwork-font-role');
  const fontById=id=>googleFonts.find(font=>font.id===id);
  const sameFont={id:'',name:'Как у названия'};
  let previews = {}, previewsLoading, targets = [], targetSignature = '', thumbnailContext={}, thumbnailFrame=0;
  const get = () => projects.get(active.id);
  const leadingEditor=setupArtworkLeading($('artwork-leading'),get,update);
  const colorEditor=setupColorEditor({get,update,notify,download,allowProfileFiles:allowLocalFiles,
    palette:()=>styles.find(style=>style.id===get().style)});
  const systemsBox=dom('div',{className:'art-system-field'});
  const systemButtons=dom('div',{className:'art-system-buttons'});
  systemButtons.setAttribute('role','group');
  systemButtons.setAttribute('aria-label','Дизайн-система');
  systemsBox.append(dom('span',{className:'art-system-label',textContent:'Дизайн-система'}),systemButtons);
  $('artwork-presets').before(systemsBox);
  const paletteOptions=$('artwork-style'), paletteTrigger=paletteOptions.querySelector('summary');
  const paletteGrid=$('art-palette-swatches');
  let paletteSummaryKey='';
  paletteOptions.addEventListener('click',event=>{
    const button=event.target.closest('button[data-style]');
    if (!button) return;
    const state=get();
    closePalette(true);
    if (state.style===button.dataset.style) return;
    state.style=button.dataset.style;
    state.guidePalette=state.style;
    if (!state.color) $('artwork-color').value=styles.find(style=>style.id===state.style).accent;
    renderPalette();
    refreshThumbnails();
    colorEditor.render();
    update();
  });
  paletteOptions.addEventListener('toggle',()=>{if(paletteOptions.open) renderPalette();});
  paletteOptions.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||!paletteOptions.open)return;
    event.preventDefault();
    closePalette(true);
  });
  $('edit-palette-roles').addEventListener('click',()=>{
    closePalette();
    showArtPage('professional');
    $('artwork-colors').open=true;
    $('color-design-role').focus();
  });

  function closePalette(focus=false) {
    paletteOptions.open=false;
    if (focus) paletteTrigger.focus({preventScroll:true});
  }

  function renderPalette() {
    if (!active?.make) return;
    const state=get(), activePalette=styles.find(item=>item.id===state.style);
    const colors=resolvePalette(state.printColor,activePalette,state.color);
    const hasOverrides=Object.keys(state.printColor.inks).length||state.color;
    const key=[state.style,colors.paper.hex,colors.accent.hex,colors.ink.hex,Boolean(hasOverrides)].join(':');
    if (key!==paletteSummaryKey) {
      paletteSummaryKey=key;
      $('art-palette-name').textContent=activePalette.name;
      $('art-palette-current').replaceChildren(paletteSamples(colors));
      paletteTrigger.setAttribute('aria-label',`Палитра. ${activePalette.name}. Фон ${colors.paper.hex}, графика ${colors.accent.hex}, текст ${colors.ink.hex}`);
      $('art-palette-overrides').hidden=!hasOverrides;
    }
    if (!paletteOptions.open) return;
    const selected=document.activeElement?.dataset.style;
    const context={...thumbnailContext,studio:state.studio,
      paletteOverride:{inks:state.printColor.inks,color:state.color}};
    paletteGrid.replaceChildren(...styles.map(style=>{
      const button=dom('button',{type:'button',className:'art-choice art-palette-swatch'});
      button.dataset.style=style.id;
      button.setAttribute('aria-pressed',String(state.style===style.id));
      const preset=state.preset==='plain'?presetsFor(active.id).find(item=>item.id!=='plain')?.id:state.preset;
      if (preset) button.append(layoutThumbnail(active,preset,style.id,context,'palette-'+style.id));
      button.append(paletteSamples(resolvePalette(state.printColor,style,state.color)),dom('span',{textContent:style.name}));
      return button;
    }));
    if (selected) {
      [...paletteGrid.children].find(button=>button.dataset.style===selected)?.focus({preventScroll:true});
    }
  }

  function displayMode() {
    if (!active?.make && (dock==='artwork'||dock==='dimensions')) dock='';
    if (dock !== 'artwork' && picker.matches(':popover-open')) picker.hidePopover();
    panel.hidden = !active?.make;
    $('workspace').dataset.mode = enabled ? 'artwork' : 'drawing';
    $('artwork-mode').disabled = $('dimensions-tab').disabled = !active?.make;
    $('drawing-mode').setAttribute('aria-pressed',String(!enabled));
    $('inspector-body').dataset.panel = dock;
    for (const [name,id] of dockTools) {
      $(id).setAttribute('aria-pressed', String(dock === name));
      $(id).setAttribute('aria-expanded', String(dock === name));
    }
    if (dock) {
      $('dock-heading').textContent = dockTitles[dock];
      if (!dockWindow.open) dockWindow.show();
    } else if (dockWindow.open) dockWindow.close();
  }

  function renderSystems() {
    const state=get();
    systemsBox.hidden=active.id==='partition-grid';
    if (systemsBox.hidden) return;
    systemButtons.replaceChildren(...systemsForTemplate(active.id).map(system=>{
      const button=dom('button',{type:'button',className:'art-choice'});
      button.dataset.designSystem=system.id;
      button.setAttribute('aria-pressed',String(system.id===state.studio));
      if (dock==='artwork') button.append(layoutThumbnail(active,system.preset,system.palette,
        {...thumbnailContext,studio:system.id},'system-'+system.id));
      button.append(dom('strong',{textContent:system.name}),dom('small',{textContent:system.role}));
      return button;
    }));
  }

  systemButtons.addEventListener('click',event=>{
    const button=event.target.closest('button[data-design-system]');
    const system=studioSystem(button?.dataset.designSystem);
    if (!system) return;
    const state=get();
    state.studio=system.id;
    state.preset=system.preset;
    state.style=system.palette;
    state.guidePalette='';
    state.pattern='none';
    selectFontsFor(state,system);
    renderChoices(); colorEditor.render(); update();
    systemButtons.querySelector('[data-design-system='+system.id+']')?.focus({preventScroll:true});
  });

  function refreshThumbnails() {
    if (!active?.make||dock!=='artwork'||active.id==='partition-grid') return;
    const state=get();
    for (const button of $('artwork-presets').querySelectorAll('button[data-preset]')) {
      const id=button.dataset.preset;
      if (id==='plain') continue;
      const preview=layoutThumbnail(active,id,state.style,{...thumbnailContext,studio:state.studio});
      const current=button.querySelector('svg');
      if (current) current.replaceWith(preview);
      else button.prepend(preview);
    }
    for (const button of systemButtons.querySelectorAll('button[data-design-system]')) {
      const system=studioSystem(button.dataset.designSystem);
      const preview=layoutThumbnail(active,system.preset,system.palette,{...thumbnailContext,studio:system.id},'system-'+system.id);
      const current=button.querySelector('svg');
      if (current) current.replaceWith(preview);
      else button.prepend(preview);
    }
  }

  function renderChoices() {
    const state = get();
    const variants = presetsFor(active.id);
    $('artwork-presets').replaceChildren(...variants.map(({ id,name }) => {
      const button = dom('button',{type:'button',className:'art-choice'});
      if (id!=='plain'&&dock==='artwork') button.append(layoutThumbnail(active,id,state.style,{...thumbnailContext,studio:state.studio}));
      button.append(dom('span',{textContent:name}));
      button.dataset.preset = id;
      button.setAttribute('aria-pressed',String(id === state.preset));
      return button;
    }));
    renderSystems();
    renderPalette();
    $('artwork-title-scale').value = String(state.titleScale).replace(/^0\./,'.');
    renderSelectedFont();
    leadingEditor.render();
    $('artwork-tech').checked = state.showTech;
    $('artwork-manual').checked = state.manual;
    $('artwork-warehouse').hidden = !warehouse(active.id);
    $('artwork-barcode-type').value = state.barcodeType;
    for (const parameter of $('artwork-pattern-values').querySelectorAll('input')) {
      parameter.value = parameter.type === 'color' ? state.color || styles.find(style => style.id === state.style).accent : state[parameter.name];
    }
    updatePattern();
    updatePresetFields();
  }

  function fontName(font) { return font.outlineName??font.name; }

  function fontLabel(container, font) {
    const data = previews[font.id];
    if (!data) { container.textContent = fontName(font); return; }
    container.replaceChildren(dom('img', { alt:'', width:248, height:27,
      loading:container.id === 'font-current' ? 'eager' : 'lazy', decoding:'async',
      src:'data:image/png;base64,' + data }));
  }

  function renderFontOptions() {
    const category = $('artwork-font-category').value;
    const selected=get()[fontRole.value];
    const query = fontSearch.value.trim().toLowerCase();
    const available = cyrillicFonts.filter(font => (!category || font.category === category)
      && (font.name.toLowerCase().includes(query)||fontName(font).toLowerCase().includes(query)));
    if (fontRole.value==='bodyFont'&&!query) available.unshift(sameFont);
    fontOptions.replaceChildren(...available.map((font, index) => {
      const row = dom('button', { type:'button', className:'font-option', tabIndex:index === 0 ? 0 : -1 });
      row.dataset.font = font.id;
      const source=font.outlineName ? 'Основа · '+font.name : '';
      row.setAttribute('aria-label', fontName(font) + (source ? '. '+source : '') + (font.missing ? '. Часть русских букв отсутствует.' : ''));
      row.setAttribute('aria-pressed', String(font.id === selected));
      const label = dom('span', { className:'font-label' });
      fontLabel(label, font);
      row.append(label);
      if (source) row.append(dom('small',{className:'font-source',textContent:source}));
      return row;
    }));
    if (!available.length) fontOptions.append(dom('p', { className:'no-results', textContent:'Шрифты не найдены.' }));
    fontOptions.scrollTop = 0;
  }

  function renderSelectedFont() {
    const state=get();
    const font=fontById(state[fontRole.value]||state.font);
    const inherited=fontRole.value==='bodyFont'&&!state.bodyFont;
    fontLabel($('font-current'),font);
    $('artwork-font').dataset.font=font.id;
    $('artwork-font').dataset.inherited=String(inherited);
    $('artwork-font').setAttribute('aria-label','Шрифт Google Fonts. '+fontName(font)+(inherited?'. Как у названия.':''));
    $('artwork-font').title=font.outlineName ? 'Основа · '+font.name : '';
    const note = $('artwork-font-note');
    note.title = font.missing ? 'Отсутствуют буквы: ' + font.missing : '';
    note.setAttribute('aria-label', note.title);
    note.hidden = !font.missing;
    if (font.missing) $('artwork-font').setAttribute('aria-describedby', note.id);
    else $('artwork-font').removeAttribute('aria-describedby');
    previewsLoading ??= import('./artwork-font-previews.mjs').then(({default: data}) => {
      previews = data;
      if (!active?.make) return;
      const chosen=fontById(get()[fontRole.value]||get().font);
      fontLabel($('font-current'),chosen);
      for (const row of fontOptions.querySelectorAll('button[data-font]')) {
        fontLabel(row.firstElementChild,fontById(row.dataset.font)??sameFont);
      }
    }).catch(() => { /* Keep the names available if a thumbnail cannot be loaded. */ });
  }

  for (const [value,name] of fontCategories) $('artwork-font-category').append(dom('option',{value,textContent:name}));
  fontRole.addEventListener('change', renderSelectedFont);
  $('artwork-font-category').addEventListener('change', () => {
    if (picker.matches(':popover-open')) renderFontOptions();
  });
  picker.addEventListener('beforetoggle', event => {
    if (event.newState === 'open') { fontSearch.value = ''; renderFontOptions(); }
  });
  fontSearch.addEventListener('input', renderFontOptions);
  picker.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const focused = event.target.closest('.font-option');
    const next = focused
      ? (event.key === 'ArrowDown' ? focused.nextElementSibling : focused.previousElementSibling ?? fontSearch)
      : fontOptions.querySelector('.font-option');
    if (!next?.matches('button, input')) return;
    event.preventDefault();
    if (next !== fontSearch) {
      fontOptions.querySelector('button[tabindex="0"]')?.setAttribute('tabindex', '-1');
      next.tabIndex = 0;
    }
    next.focus();
  });
  fontOptions.addEventListener('click', async event => {
    const row = event.target.closest('button[data-font]');
    if (!row) return;
    const chosen=row.dataset.font, role=fontRole.value, token=Symbol(), state=get();
    picker.hidePopover();
    $('artwork-font').focus({preventScroll:true});
    const pending=state.pendingFonts??=new Map();
    if (chosen===state[role]&&!pending.has(role)) return;
    pending.set(role,token);
    update();
    try {
      const outlines=chosen ? await artworkFont(chosen) : undefined;
      if (pending.get(role)!==token) return;
      pending.delete(role);
      state[role]=chosen;
      state[role==='font'?'fontOutlines':'bodyOutlines']=outlines;
      if (state===get()) { renderSelectedFont(); update(); }
    } catch {
      if (pending.get(role)===token) {
        pending.delete(role);
        if (state===get()) { renderSelectedFont(); notify('Не удалось открыть выбранный шрифт.'); update(); }
      }
    }
  });

  function updatePresetFields() {
    const {preset}=get();
    const form=preset==='blank'||preset==='warehouse-form';
    $('artwork-printed-inputs').hidden=preset==='blank';
    $('artwork-printed-inputs').toggleAttribute('data-coded-form',preset==='warehouse-form');
    if (targets.length) renderPlacements();
    $('artwork-blank-note').hidden=!form;
    $('artwork-blank-turn').hidden=!form;
    $('artwork-title-scale-field').hidden=form||active.id==='partition-grid'||
      (!studioSystem(get().studio)&&!['cover-type','cover-wrap','cover-band','framed','emblem','cup-orbit','pouch-story'].includes(preset));
    $('artwork-image-panel').hidden=form;
    if (active.id==='partition-grid'&&get().studio==='internal') $('artwork-printed-inputs').hidden=false;
    $('artwork-blank-turn').replaceChildren(turnButton('Бланк',get().rotations.blank));
  }

  function updatePattern() {
    const state = get();
    for (const button of $('artwork-patterns').querySelectorAll('button')) {
      button.setAttribute('aria-pressed',String(button.dataset.pattern === state.pattern));
    }
    $('artwork-pattern-values').hidden = state.pattern === 'none';
    for (const el of $('artwork-pattern-values').querySelectorAll('[data-graphic]')) {
      el.hidden = el.dataset.graphic !== (state.pattern === 'illustration' ? 'illustration' : 'pattern');
    }
  }

  function renderFields() {
    const state = get();
    fieldPanel.replaceChildren(...fields.filter(([key]) => active.id==='partition-grid' ? key==='title'
      : isSimpleProductField(key) ? simpleProductTemplates.includes(active.id) : warehouse(active.id) || !['batch','quantity'].includes(key))
      .map(([key,title,limit]) => {
        const id = 'artwork-field-' + key;
        const toggle = dom('input',{type:'checkbox',checked:state.enabled[key]});
        toggle.dataset.enabled = key;
        const label = dom('label',{htmlFor:id,textContent:title});
        const wrap = dom('div',{className:'art-field'});
        const line = dom('div',{className:'art-field-heading'});
        const visible = dom('label',{className:'art-switch'});
        visible.append(toggle,document.createTextNode(' Печатать'));
        const turn=turnButton(title,state.rotations[key]);
        turn.dataset.turnField=key;
        line.append(label,visible,turn);
        const multiline = ['description','details','qr'].includes(key);
        const input = dom(multiline ? 'textarea' : 'input',{id,value:state.content[key],disabled:!state.enabled[key]});
        const limitLabel = dom('small',{id:id+'-limit',className:'art-note',textContent:'До '+limit+' символов'});
        if (state.demoFields[key]) {
          limitLabel.textContent='Учебное значение. Замени или выключи печать.';
          limitLabel.dataset.demo='true';
        }
        input.setAttribute('aria-describedby',limitLabel.id);
        if (key === 'barcode') input.inputMode = 'numeric';
        input.dataset.content = key;
        input.placeholder = 'Можно оставить пустым';
        wrap.dataset.field=key;
        wrap.append(line,input,limitLabel);
        return wrap;
      }));
  }

  function renderLogos() {
    const state = get();
    $('artwork-logos').replaceChildren(...state.logos.map((logo,index) => {
      const row = dom('li');
      const toggle = dom('input',{ type:'checkbox',checked:logo.on });
      toggle.dataset.logoOn = index;
      const label = dom('label',{className:'art-switch'});
      label.append(toggle,document.createTextNode(' '+logo.name+(logo.demo?' · образец':'')));
      const remove = dom('button',{type:'button',className:'text-button',textContent:'Убрать'});
      remove.dataset.logoRemove = index;
      const turn=turnButton(logo.name,logo.turn ?? 0);
      turn.dataset.turnLogo=index;
      const actions=dom('div',{className:'art-image-actions'});
      actions.append(label,turn,remove);
      row.append(actions);
      if (targets.filter(target=>target.id.startsWith('panel:')).length>1) {
        const placement=dom('label',{className:'art-style',textContent:'Сторона'});
        const input=dom('select',{name:'logo-target'});
        input.dataset.logoIndex=index;
        input.append(...placementOptions(logo.target));
        input.value=logo.target??'';
        placement.append(input); row.append(placement);
      }
      return row;
    }));
    $('artwork-logo-file').disabled = !allowLocalFiles || state.logos.length >= 3;
  }

  const imageField = $('artwork-images'), imageInput = $('artwork-image-file');
  if (!allowLocalFiles) {
    $('artwork-logo-file').hidden=true;
    imageInput.hidden=true;
    $('artwork-logo-help').textContent='Свои SVG-логотипы можно открыть в локальной версии.';
    $('artwork-image-help').textContent='Свою графику и готовый макет можно открыть в локальной версии.';
  }
  function option(value,textContent) { return dom('option',{value,textContent}); }

  function placementOptions(value) {
    const zones=targets.filter(target=>target.id.startsWith('panel:'));
    const result=[option('','По композиции'),...zones.map(target=>option(target.id,target.name))];
    if (value&&!zones.some(target=>target.id===value)) result.push(option(value,'Сторона пока недоступна'));
    return result;
  }

  function renderPlacements() {
    const state=get();
    const available=targets.filter(target=>target.id.startsWith('panel:')).length>1;
    const group=$('artwork-placement-fields');
    $('artwork-placement').hidden=!available;
    const shown=fields.filter(([key])=>state.preset==='warehouse-form'
      ? ['barcode','qr'].includes(key) : warehouse(active.id)||!['batch','quantity'].includes(key));
    group.replaceChildren(...(available?shown:[]).map(([key,title])=>{
      const label=dom('label',{className:'art-style',textContent:title});
      const select=dom('select',{name:key});
      select.append(...placementOptions(state.placements[key]));
      select.value=state.placements[key]??'';
      label.append(select);
      return label;
    }));
  }

  $('artwork-placement-fields').addEventListener('change',event=>{
    const {name,value}=event.target;
    if (value) get().placements[name]=value;
    else delete get().placements[name];
    update();
  });

  function targetOptions(value, automatic = false) {
    const options=targets.map(target=>option(target.id,target.name));
    if (automatic) options.unshift(option('','По сторонам отдельно'));
    if (value && !targets.some(target=>target.id===value)) options.unshift(option(value,'Зона пока недоступна'));
    return options;
  }

  function renderImages() {
    const state=get();
    imageInput.disabled=!allowLocalFiles || state.graphics.length>=3;
    $('artwork-image-panel').open ||= state.graphics.length>0;
    imageField.replaceChildren(...state.graphics.map((image,index) => {
      const row=dom('fieldset',{className:'art-image'});
      row.dataset.image=index;
      const title=dom('legend',{textContent:image.name+(image.demo?' · образец':'')});
      const actions=dom('div',{className:'art-image-actions'});
      const toggle=dom('input',{type:'checkbox',checked:image.on});
      toggle.name='on';
      const visible=dom('label',{className:'art-switch'});
      visible.append(toggle,document.createTextNode(' Печатать'));
      const turn=turnButton(image.name,image.turn);
      turn.dataset.imageAction='turn';
      const remove=dom('button',{type:'button',className:'text-button',textContent:'Убрать'});
      remove.dataset.imageAction='remove';
      actions.append(visible,turn,remove);
      const controls=dom('div',{className:'art-graphic-values'});
      function field(name,value,label,choices) {
        const wrap=dom('label',{className:'art-style',textContent:label});
        const input=dom(choices ? 'select' : 'input',{name});
        if (choices) input.append(...choices);
        else {
          input.type='number'; input.min=name==='scale'?.6:-100; input.max=name==='scale'?2.5:100; input.step='any';
        }
        input.value=value;
        wrap.append(input); controls.append(wrap);
      }
      field('target',image.target,'Куда нанести',targetOptions(image.target));
      field('use',image.use,'Как использовать',[option('art','Графика под текстом'),option('layout','Готовый макет')]);
      field('fit',image.fit,'Кадрирование',[option('contain','Поместить целиком'),option('cover','Заполнить область')]);
      field('scale',image.scale,'Масштаб');
      field('x',image.x,'По горизонтали, %');
      field('y',image.y,'По вертикали, %');
      if (targets.some(target=>target.bleed)) {
        const label=dom('label',{className:'art-switch'});
        const input=dom('input',{name:'bleed',type:'checkbox',checked:image.bleed,
          disabled:!targets.find(target=>target.id===image.target)?.bleed});
        label.append(input,document.createTextNode(' Довести фон до вылета'));
        controls.append(label);
      }
      field('colorMode',image.colorMode??'source','Цвет файла',[
        option('source','Оригинальные цвета SVG'),option('ink','Всё краской текста'),option('accent','Всё краской графики'),option('paper','Всё краской фона'),
      ]);
      const colors=[...new Set(image.geometry.paths.map(path=>path.color))];
      if (colors.length>1&&colors.length<=12) {
        const map=dom('details',{className:'art-image-colors'});
        map.append(dom('summary',{textContent:'Назначить краску отдельному цвету'}));
        for (const hex of colors) {
          const label=dom('label',{className:'art-style'});
          const swatch=dom('input',{type:'color',value:hex,disabled:true});
          label.append(swatch,document.createTextNode(hex.toUpperCase()));
          const select=dom('select',{name:'map:'+hex});
          select.append(option('','Как в режиме файла'),option('ink','Краска текста'),option('accent','Краска графики'),option('paper','Краска фона'));
          select.value=image.colorMap?.[hex]??'';
          label.append(select); map.append(label);
        }
        controls.append(map);
      }
      row.append(title,actions,controls);
      return row;
    }));
  }

  imageInput.addEventListener('change',async event => {
    if (!allowLocalFiles) { event.target.value=''; return; }
    const state=get(), files=[...event.target.files];
    event.target.value='';
    try {
      if (state.graphics.length+files.length>3) throw new RangeError('Можно добавить до трёх файлов с графикой.');
      const images=[];
      for (const file of files) {
        if (file.size>200000) throw new RangeError('Подойдёт SVG с графикой размером до 200 КБ.');
        const xml=await file.text();
        images.push({name:file.name.slice(0,120),xml,on:true,target:'all',use:'art',fit:'contain',turn:0,scale:1,x:0,y:0,
          bleed:false,colorMode:'source',colorMap:{},geometry:importGraphic(xml)});
      }
      if (state!==get()) return;
      if (state.graphics.length+images.length>3) throw new RangeError('Можно добавить до трёх файлов с графикой.');
      state.graphics.push(...images);
      renderImages(); update();
    } catch (error) { notify(error.message); }
  });

  imageField.addEventListener('input',event => {
    const input=event.target;
    const image=get().graphics[+input.closest('[data-image]').dataset.image];
    if (input.type==='checkbox') image[input.name]=input.checked;
    else if (input.name.startsWith('map:')) {
      const key=input.name.slice(4);
      if (input.value) image.colorMap[key]=input.value;
      else delete image.colorMap[key];
    } else if (input.matches('select')) {
      image[input.name]=input.value;
      if (input.name==='target') {
        const bleed=input.closest('[data-image]').querySelector('[name="bleed"]');
        if (bleed) bleed.disabled=!targets.find(target=>target.id===image.target)?.bleed;
      }
    }
    else if (input.validity.valid && input.value!=='') image[input.name]=input.valueAsNumber;
    else return;
    update();
  });
  imageField.addEventListener('click',event => {
    const button=event.target.closest('button[data-image-action]');
    if (!button) return;
    const index=+button.closest('[data-image]').dataset.image;
    if (button.dataset.imageAction==='turn') {
      const image=get().graphics[index];
      image.turn=(image.turn+90)%360;
      showTurn(button,image.turn);
    } else {
      get().graphics.splice(index,1);
      renderImages(); imageInput.focus({preventScroll:true});
    }
    update();
  });

  function readPanel() {
    const partition=active.id==='partition-grid';
    const hasDesign=!partition||get().studio==='internal';
    $('artwork-design-controls').hidden=!hasDesign;
    $('artwork-partition-note').hidden=!partition;
    if (partition&&hasDesign) $('artwork-partition-note').textContent='Служебная надпись лежит на цельной части первой планки.';
    if (partition&&hasDesign) showArtPage('text');
    renderChoices(); renderFields(); renderLogos(); renderImages(); colorEditor.render();
  }

  function selectFontsFor(state,system) {
    if (!system) return;
    const pending=state.pendingFonts??=new Map();
    pending.clear();
    for (const [role,id,outlines] of [
      ['font',system.font,'fontOutlines'],['bodyFont',system.bodyFont,'bodyOutlines'],
    ]) {
      state[role]=id;
      delete state[outlines];
      if (!id) continue;
      const token=Symbol();
      pending.set(role,token);
      artworkFont(id).then(font=>{
        if (pending.get(role)!==token) return;
        pending.delete(role);
        state[outlines]=font;
        if (state===get()) { renderSelectedFont(); update(); }
      }).catch(()=>{
        if (pending.get(role)!==token) return;
        pending.delete(role);
        state[role]=role==='font'?defaultFontId:'';
        if (state===get()) { renderSelectedFont(); notify('Шрифт оформления недоступен. Использован основной шрифт.'); update(); }
      });
    }
  }

  function chooseItem(item) {
    const changed=item.id!==active?.id;
    if (changed) { showArtPage('layout'); thumbnailContext={}; }
    active=item;
    if (changed) enabled=Boolean(item.make);
    if (active.make&&!projects.has(active.id)) {
      const state=demoArtwork(active.id);
      state.logos=state.logos.map(logo=>({...logo,geometry:importLogo(logo.xml)}));
      projects.set(active.id,state);
      selectFontsFor(state,studioSystem(state.studio));
    }
    displayMode();
    targets=[]; targetSignature='';
    if (enabled) readPanel();
  }

  function showArtPage(page) {
    if (page!=='layout') closePalette();
    $('artwork-design-controls').dataset.currentArtPage = page;
    for (const control of document.querySelectorAll('.artwork-subtools button')) {
      control.setAttribute('aria-pressed', String(control.dataset.artPage === page));
    }
  }
  document.querySelector('.artwork-subtools').addEventListener('click', event => {
    const control = event.target.closest('button[data-art-page]');
    if (control) showArtPage(control.dataset.artPage);
  });

  dockBody.addEventListener('focusin',event=>{
    if (dock) dockFocus.set(dock,event.target);
  });

  function switchDock(target,{fromKeyboard=false}={}) {
    if (dock===target) return;
    if (dock) dockScroll.set(dock,dockBody.scrollTop);
    dock=target;
    displayMode();
    if (dock==='artwork') refreshThumbnails();
    dockBody.scrollTop=dockScroll.get(dock)??0;
    const previous=dockFocus.get(dock);
    if (!fromKeyboard) return;
    if (previous?.getClientRects().length) previous.focus({preventScroll:true});
    else if (dock==='catalog') $('catalog-search').focus({preventScroll:true});
  }
  function dismissDock() {
    const trigger = $(dockTools.get(dock));
    switchDock('');
    trigger?.focus({preventScroll:true});
  }
  function toggleDock(target,options) {
    if (dock===target) dismissDock();
    else switchDock(target,options);
  }
  $('close-workbench-dock').addEventListener('click', dismissDock);
  dockWindow.addEventListener('workspaceyield',()=>switchDock(''));
  document.addEventListener('keydown',event=>{
    if (event.key!=='Escape'||event.defaultPrevented||!dockWindow.open||
        document.querySelector('dialog:modal')||picker.matches(':popover-open')) return;
    const owner=event.target.closest('dialog');
    if (owner&&owner!==dockWindow) return;
    event.preventDefault();
    dismissDock();
  });
  for (const [name,id] of dockTools) {
    if (name==='artwork') continue;
    $(id).addEventListener('click',event=>toggleDock(name,{fromKeyboard:event.detail===0}));
  }
  $('drawing-mode').addEventListener('click',() => {
    enabled = false;
    if (dock === 'artwork') switchDock('');
    displayMode(); update();
  });
  $('artwork-mode').addEventListener('click',event=>{
    const changed=!enabled;
    if (changed) readPanel();
    enabled=true;
    toggleDock('artwork',{fromKeyboard:event.detail===0});
    if (changed) update();
  });
  $('artwork-presets').addEventListener('click',event => {
    const button = event.target.closest('button[data-preset]');
    if (!button) return;
    get().preset = button.dataset.preset;
    updatePresetFields();
    for (const control of $('artwork-presets').querySelectorAll('button')) {
      control.setAttribute('aria-pressed',String(control === button));
    }
    update();
  });
  $('artwork-title-scale').addEventListener('change',event=>{ get().titleScale=Number(event.target.value); update(); });
  $('artwork-graphic-target').addEventListener('change',event=>{ get().graphicTarget=event.target.value; update(); });
  $('artwork-barcode-type').addEventListener('change',event => { get().barcodeType = event.target.value; update(); });
  $('artwork-tech').addEventListener('change',event => { get().showTech = event.target.checked; update(); });
  $('artwork-focus').addEventListener('change',event => { get().focus = event.target.value; update(); });
  $('artwork-manual').addEventListener('change',event => { get().manual = event.target.checked; update(); });
  fieldPanel.addEventListener('click',event => {
    const button=event.target.closest('button[data-turn-field]');
    if (!button) return;
    const key=button.dataset.turnField;
    get().rotations[key]=(get().rotations[key]+90)%360;
    showTurn(button,get().rotations[key]); update();
  });
  $('artwork-blank-turn').addEventListener('click',event => {
    const button=event.target.closest('button');
    if (!button) return;
    get().rotations.blank=(get().rotations.blank+90)%360;
    showTurn(button,get().rotations.blank); update();
  });
  fieldPanel.addEventListener('input',event => {
    const input=event.target;
    if (input.dataset.content) {
      const key=input.dataset.content,state=get();
      if (state.content[key]!==input.value) {
        state.content[key]=input.value;
        delete state.demoFields[key];
        const note=$('artwork-field-'+key+'-limit');
        if (note?.dataset.demo) {
          delete note.dataset.demo;
          note.textContent='До '+fields.find(([id])=>id===key)[2]+' символов';
        }
      }
    }
    if (input.dataset.enabled) {
      const key=input.dataset.enabled;
      get().enabled[key]=input.checked;
      $('artwork-field-'+key).disabled=!input.checked;
    }
    update();
  });

  const graphicChoices = [{ id:'none',name:'Без узора' }, { id:'illustration',name:'Иллюстрация' }, ...patterns];
  $('artwork-patterns').append(...graphicChoices.map(({ id,name }) => {
    const button = dom('button',{ type:'button',className:'art-choice',textContent:' '+name });
    button.dataset.pattern=id;
    button.prepend(thumbnail(id));
    return button;
  }));
  $('artwork-patterns').addEventListener('click',event => {
    const button = event.target.closest('button[data-pattern]');
    if (!button) return;
    get().pattern=button.dataset.pattern;
    updatePattern(); update();
  });
  $('artwork-graphic-turn').addEventListener('click',() => {
    const state=get();
    state.rotation=(state.rotation+90)%360;
    $('artwork-pattern-values').querySelector('[name="rotation"]').value=state.rotation;
    update();
  });
  $('artwork-pattern-values').addEventListener('input', event => {
    const input=event.target;
    if (input.type==='color') get().color=input.value;
    else if (input.validity.valid && Number.isFinite(input.valueAsNumber)) get()[input.name]=input.valueAsNumber;
    update();
  });
  $('artwork-logo-file').addEventListener('change',async event => {
    if (!allowLocalFiles) { event.target.value=''; return; }
    const input=event.target, selected=active.id, state=get(), files=[...input.files];
    input.value='';
    try {
      if (state.logos.length + files.length > 3) throw new Error('Можно добавить до трёх логотипов.');
      const logos=[];
      for (const file of files) {
        if (file.size > 200000) throw new RangeError('Подойдёт SVG-логотип до 200 КБ.');
        const xml=await file.text();
        logos.push({name:file.name.slice(0,120),xml,on:true,turn:0,geometry:importLogo(xml)});
      }
      if (selected !== active.id) return;
      state.logos.push(...logos);
      renderLogos(); update();
    } catch (error) { notify(error.message); }
  });
  $('artwork-logos').addEventListener('input',event => {
    if (event.target.name==='logo-target') {
      get().logos[+event.target.dataset.logoIndex].target=event.target.value;
      update();
      return;
    }
    if (event.target.dataset.logoOn !== undefined) {
      get().logos[+event.target.dataset.logoOn].on=event.target.checked;
      update();
    }
  });
  $('artwork-logos').addEventListener('click',event => {
    const button=event.target.closest('button');
    if (button?.dataset.turnLogo !== undefined) {
      const logo=get().logos[+button.dataset.turnLogo];
      logo.turn=((logo.turn ?? 0)+90)%360;
      showTurn(button,logo.turn); update();
      return;
    }
    if (event.target.dataset.logoRemove !== undefined) {
      const index = +button.dataset.logoRemove;
      get().logos.splice(index,1);
      renderLogos();
      const removes = $('artwork-logos').querySelectorAll('[data-logo-remove]');
      (removes[Math.min(index, removes.length - 1)] ?? $('artwork-logo-file')).focus({ preventScroll:true });
      update();
    }
  });

  function projectSnapshot() {
    if (!active?.make) throw new Error('Для проекта нужна расчётная конструкция.');

    const entered=getValues(), validated=validPreset({id:active.id,values:entered});
    const preset=validated ?? { id:active.id, values:getValidValues() };
    const draftValues=validated ? undefined : Object.fromEntries(Object.entries(entered)
      .map(([key,value])=>[key,Number.isFinite(value)?value:null]));
    const design=validateArtwork({...get(),logos:get().logos.map(({geometry,...logo})=>logo),
      graphics:get().graphics.map(({geometry,...image})=>image)},active.id);
    return { kind:'razvorot-artwork',version:artworkVersion,templateVersion:artworkVersion,...preset,design,draftValues };
  }

  function importBase({resetData=false}={}) {
    const file=projectSnapshot();
    if (!resetData) return file;
    const example=demoArtwork(file.id);
    const {content,enabled,demoFields,logos,graphics}=example;
    const hasImportedLayout=['blank','warehouse-form'].includes(file.design.preset);
    return {...file,design:{...file.design,content,enabled,demoFields,logos,graphics,
      printColor:{...file.design.printColor,profile:null},
      ...(hasImportedLayout?{preset:example.preset}:{})}};
  }

  function fitImportedContent(design,id,mapped) {
    const keys=fields.filter(([key])=>Object.hasOwn(mapped,key)&&typeof mapped[key]==='string'&&mapped[key].trim()).map(([key])=>key);
    if (keys.length&&(design.preset==='blank'||design.preset==='warehouse-form'&&keys.some(key=>key!=='barcode'&&key!=='qr'))) {
      design.preset=demoArtwork(id).preset;
    }
    if (id==='partition-grid'&&keys.includes('title')) design.studio='internal';
  }

  function productDraft(base,fieldsByName,options) {
    const preset=validPreset(base);
    if (!preset) throw new Error('Для строки таблицы нужна подходящая конструкция.');
    const design=validateArtwork(base.design,preset.id);
    fitImportedContent(design,preset.id,fieldsByName);
    applyArtworkFields(design,fieldsByName,options);
    return {...base,...preset,design};
  }

  $('save-artwork-project').addEventListener('click',() => {
    if (get().pendingFonts?.size) { notify('Дождись загрузки выбранного шрифта.'); return; }
    let file;
    try { file=projectSnapshot(); } catch (error) { notify(error.message); return; }
    const contents=JSON.stringify(file,null,2);
    if (new Blob([contents]).size>projectLimit) { notify('Проект превышает 6 МБ. Уменьши размер вложений или текста.'); return; }
    download(contents,'application/json','razvorot-proekt.json');
    notify(file.draftValues ? 'Черновик скачан вместе с текущими полями.' : 'Проект скачан на устройство.');
  });
  $('open-artwork-project').addEventListener('click',() => $('artwork-project-file').click());
  $('artwork-project-file').addEventListener('change',async event => {
    const input = event.target, file = input.files[0]; input.value='';
    if (!file) return;
    if (!allowLocalFiles) {
      notify('Файлы проектов можно открывать в локальной версии.');
      return;
    }
    try {
      if (file.size>portableLimit) throw new Error('Подойдёт файл проекта до 47 МБ.');
      let data;
      try { data=JSON.parse(await file.text()); } catch { throw new Error('Нужен файл проекта «Разворота».'); }
      if (data?.kind===portableKind) { await onOpenNamedProjectFile(data); return; }
      if (file.size>projectLimit) throw new Error('Файл отдельного макета превышает 6 МБ.');
      await openProject(data,{externalFile:true});
    } catch (error) { notify(error.message); }
  });

  async function prepareProject(data,{portable=false}={}) {
    const old = data?.kind === undefined && data?.version === 1 && Array.isArray(data.presets);
    if (!old && (data?.kind !== 'razvorot-artwork' || data.version !== artworkVersion || data.templateVersion !== artworkVersion)) {
      throw new Error('Нужен поддерживаемый файл проекта «Разворота».');
    }
    const preset = validPreset(old ? data.presets[0] : data);
    if (!preset) throw new Error('В файле нет подходящей конструкции и размеров.');
    const state = old ? defaultArtwork() : validateArtwork(data.design,preset.id);
    if (portable && (!data.design || typeof data.design!=='object' ||
        (data.design.printColor?.profile && !state.printColor.profile))) {
      throw new Error('Настройки оформления или профиль печати повреждены.');
    }
    state.logos = state.logos.map(logo => ({ ...logo,geometry:importLogo(logo.xml) }));
    state.graphics=state.graphics.map(image=>({...image,geometry:importGraphic(image.xml)}));
    state.fontOutlines=await artworkFont(state.font);
    if (state.bodyFont) state.bodyOutlines=await artworkFont(state.bodyFont);
    return {preset,state,old,draftValues:old?undefined:data.draftValues};
  }

  function applyPreparedProject({preset,state,old,draftValues},{announce=true,openDock=true}={}) {
    projects.set(preset.id,state);
    enabled = true;
    dock = openDock ? 'artwork' : '';
    select(activeTemplates.get(preset.id),preset.values);
    if (draftValues) applyDraft(draftValues);
    if (announce) notify(old ? 'Открыт первый набор размеров. В старом файле нет оформления и логотипов.' : 'Проект открыт.');
  }

  async function openProject(data,{externalFile=false,...options}={}) {
    const prepared=await prepareProject(data);
    if (externalFile) await onOpenProjectFile?.();
    applyPreparedProject(prepared,options);
  }

  async function applyWorkflowDesign(document) {
    const prepared=await prepareProject(document);
    if (active.id!==prepared.preset.id) return;
    projects.set(active.id,prepared.state);
    enabled=true;
    displayMode();
    readPanel();
    update();
  }

  return {
    chooseItem,
    selectDock: switchDock,
    openProductFields() {
      if(!active?.make||active.id==='partition-grid')return;
      enabled=true;
      readPanel();
      switchDock('artwork');
      showArtPage('text');
      displayMode();
      $('artwork-field-title')?.focus({preventScroll:true});
      update();
    },
    projectSnapshot,
    canEditPrintColors:()=>Boolean(active?.make),
    importBase,
    productDraft,
    prepareProject,
    applyPreparedProject,
    applyWorkflowDesign,
    openProject,
    demoIssues:()=>enabled ? demoArtworkIssues(active?.id,get()) : [],
    disableDemo() {
      if (!active?.make) return;
      const state=get();
      for (const [key] of fields) if (state.demoFields[key]) state.enabled[key]=false;
      for (const asset of [...state.logos,...state.graphics]) if (asset.demo) asset.on=false;
      readPanel(); update();
    },
    applyProductData(mapped,options) {
      if (!active?.make) throw new Error('Сначала выбери изделие.');
      const state=get();
      fitImportedContent(state,active.id,mapped);
      applyArtworkFields(state,mapped,options);
      enabled=true;
      readPanel(); displayMode(); update();
    },
    resetFocus() {
      if (enabled && get().focus) { get().focus=''; update(); return true; }
      return false;
    },
    result(geometry,values) {
      if (!enabled) {
        const artwork=[];
        const result={...geometry,artwork,...colorForExport(get().printColor,artwork,geometry.paths)};
        colorEditor.sync(result);
        return result;
      }
      if (thumbnailContext.geometry!==geometry) {
        thumbnailContext={geometry,values};
        if (thumbnailFrame) cancelAnimationFrame(thumbnailFrame);
        if (dock==='artwork') thumbnailFrame=requestAnimationFrame(refreshThumbnails);
      }
      const state=get(), headline=state.fontOutlines??defaultFont;
      if (dock==='artwork' && !paletteOptions.open) renderPalette();
      const font=state.bodyOutlines ? {400:state.bodyOutlines[400],700:headline[700]} : headline;
      const composition=composeArtwork(active.id,values,geometry,state,
        state.logos.map(logo => ({ ...logo.geometry,name:logo.name,on:logo.on,turn:logo.turn,target:logo.target })),font,state.graphics);
      const nextSignature=composition.targets.map(target=>target.id+target.name+!!target.bleed).join('|');
      if (nextSignature!==targetSignature) {
        targets=composition.targets; targetSignature=nextSignature;
        const chooser=$('artwork-graphic-target');
        chooser.replaceChildren(...targetOptions(state.graphicTarget,true));
        chooser.value=state.graphicTarget;
        renderImages(); renderPlacements(); renderLogos();
      }
      if (state.pendingFonts?.size) composition.issues.unshift('Загружается выбранный шрифт.');
      colorEditor.sync({...geometry,...composition});
      const focus = $('artwork-focus');
      const available = composition.zones.map((zone,index) => ({...zone,index})).filter(zone=>zone.width>0 && zone.height>0);
      $('artwork-focus-field').hidden = !available.length;
      const signature = available.map(zone=>zone.name).join('|');
      if (focus.dataset.signature!==signature) {
        focus.replaceChildren(dom('option',{value:'',textContent:'Вся развёртка'}),
          ...available.map(zone=>dom('option',{value:String(zone.index),textContent:zone.name})));
        focus.dataset.signature=signature;
      }
      focus.value=state.focus ?? '';
      const focusZone = focus.value === '' ? undefined : composition.zones[+focus.value];
      return { ...geometry, ...composition, focusZone, showTech:state.showTech };
    },
  };
}
