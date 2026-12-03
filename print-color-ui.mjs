import { roles } from './export.mjs';
import { cleanInk, cleanPrintColor, defaultInk, designColorRoles, inkForDisplay, outputConditions,
  profileFromFile, profileLimit, projectLimit } from './print-color.mjs';

const $ = id => document.getElementById(id);
const option = (value,textContent) => Object.assign(document.createElement('option'),{value,textContent});

function control(title,input) {
  const label=document.createElement('label');
  label.className='art-style';
  label.append(document.createTextNode(title),input);
  return label;
}

function input(name,type,value) {
  return Object.assign(document.createElement('input'),{name,type,value});
}

export function setupColorEditor({get,palette,update,notify,download,allowProfileFiles=true}) {
  const purpose=$('color-mode'), designRole=$('color-design-role'), techRole=$('color-technical-role');
  const condition=$('color-condition'), source=$('color-profile-file');
  let rolesKey='';

  designRole.append(...designColorRoles.map(([key,title])=>option(key,title)));
  condition.append(...outputConditions.map(([key,title])=>option(key,title)));

  function editInk(element, technical) {
    const config=get().printColor;
    const key=(technical?techRole:designRole).value;
    if (!key) { element.replaceChildren(); return; }
    const saved=technical ? config.technical[key]?.paint : config.inks[key];
    const fallback=technical ? {kind:'rgb',hex:roles[key].color} : key==='accent'&&get().color ? {kind:'rgb',hex:get().color} : defaultInk(config,palette(),key);
    const value=saved??fallback;
    const type=document.createElement('select');
    type.name='kind';
    type.append(option('default',technical?'Цвет из чертежа':'Из палитры'),option('rgb','RGB / HEX'));
    if (config.mode==='print'||(saved&&saved.kind!=='rgb'&&saved.kind!=='none')) type.append(option('cmyk','Процессная CMYK'),option('spot','Именованная плашка'));
    if (!technical&&key==='paper') type.append(option('none','Без заливки'));
    type.value=saved?.kind??'default';
    element.replaceChildren(control('Тип краски',type));
    if (saved?.kind==='none') return;

    if (!saved) {
      const current=document.createElement('output');
      current.className='ink-current';
      current.textContent=(value.kind==='cmyk' ? 'CMYK '+value.values.join(' / ')+' · ' : '')+value.hex.toUpperCase();
      const swatch=input('sample','color',inkForDisplay(value));
      swatch.disabled=true;
      swatch.setAttribute('aria-label','Цвет из текущей палитры');
      current.prepend(swatch);
      element.append(current);
      return;
    }
    const hex=input('hex','text',value.hex.toUpperCase());
    hex.maxLength=7;
    hex.pattern='#[0-9A-Fa-f]{6}';
    hex.spellcheck=false;
    const swatch=input('sample','color',value.hex);
    const samples=document.createElement('div');
    samples.className='ink-samples';
    samples.append(control('Образец',swatch),control(value.kind==='rgb'?'HEX':'HEX для экрана',hex));
    swatch.disabled=hex.disabled=value.auto===true;
    element.append(samples);
    if (value.kind==='rgb') return;
    if (value.kind==='spot') {
      const name=input('name','text',value.name);
      name.maxLength=120;
      name.placeholder='Имя из спецификации типографии';
      element.append(control('Имя плашки',name));
    }
    const components=document.createElement('div');
    components.className='ink-components';
    for (const [index,channel] of ['C','M','Y','K'].entries()) {
      const field=input('c'+index,'number',value.values[index]);
      field.min=0; field.max=100; field.step='any';
      components.append(control(channel+' %',field));
    }
    if (value.kind==='spot') {
      const legend=document.createElement('p');
      legend.className='art-note ink-alternate';
      legend.textContent='Эквивалент CMYK при печати без плашки';
      element.append(legend);
    }
    element.append(components);
    if (value.kind==='cmyk') {
      const auto=input('auto','checkbox','');
      auto.checked=value.auto===true;
      const label=control(' Приблизить HEX по CMYK',auto);
      label.prepend(auto);
      label.className='art-switch';
      element.append(label);
    }
    if (value.kind==='spot') {
      const tint=input('tint','number',value.tint);
      tint.min=0; tint.max=100; tint.step='any';
      element.append(control('Оттенок плашки, %',tint));
    }
  }

  const designInk=$('color-design-ink'), technicalInk=$('color-technical-ink');
  for (const [editor,technical] of [[designInk,false],[technicalInk,true]]) {
    editor.addEventListener('change',event=>{
      const control=event.target;
      const config=get().printColor;
      const key=(technical?techRole:designRole).value;
      const options=technical?config.technical:config.inks;
      const saved=technical?options[key]?.paint:options[key];
      const fallback=technical ? {kind:'rgb',hex:roles[key].color} : key==='accent'&&get().color ? {kind:'rgb',hex:get().color} : defaultInk(config,palette(),key);
      let next=saved;
      if (control.name==='kind') {
        next=control.value==='default' ? undefined :
          cleanInk({hex:fallback.hex,values:[0,0,0,100],name:'',tint:100,...saved,kind:control.value});
      } else if (control.name==='auto') {
        next={...saved,auto:control.checked};
      } else if (['hex','sample'].includes(control.name)) {
        const raw=control.value.trim();
        const hex=raw.startsWith('#')?raw:'#'+raw;
        if (!/^#[\da-f]{6}$/i.test(hex)) { notify('Укажи шесть шестнадцатеричных цифр HEX.'); return; }
        next={...saved,hex:hex.toLowerCase()};
        editor.querySelector('[name="hex"]').value=hex.toUpperCase();
        editor.querySelector('[name="sample"]').value=hex;
      } else if (control.name==='name') {
        next={...saved,name:control.value};
      } else if (control.validity.valid && control.value!=='') {
        if (control.name==='tint') next={...saved,tint:control.valueAsNumber};
        else {
          const values=[...saved.values];
          values[Number(control.name.slice(1))]=control.valueAsNumber;
          next={...saved,values};
        }
      } else { notify('Укажи число от 0 до 100.'); return; }
      const normalized=cleanInk(next);
      if (technical) options[key]={...options[key],paint:normalized};
      else if (next) options[key]=normalized;
      else delete options[key];
      if (control.name==='kind'||control.name==='auto') {
        editInk(editor,technical);
        editor.querySelector('[name="'+control.name+'"]').focus({preventScroll:true});
      } else if (normalized?.auto) {
        editor.querySelector('[name="hex"]').value=normalized.hex.toUpperCase();
        editor.querySelector('[name="sample"]').value=normalized.hex;
      }
      update();
    });
  }

  function renderProfile() {
    const config=get().printColor;
    const profile=config.profile;
    $('color-profile-name').textContent=profile
      ? [profile.name,profile.identifiedCondition].filter(Boolean).join(' · ')
      : 'Профиль пока не выбран';
    $('color-profile-remove').disabled=!profile;
    condition.value=config.condition;
  }

  if (!allowProfileFiles) {
    source.disabled=true;
    source.closest('label').hidden=true;
    $('color-profile-name').closest('.color-profile-status').hidden=true;
  }
  source.addEventListener('change',async event=>{
    if (!allowProfileFiles) {source.value='';return;}
    const file=source.files[0],state=get();
    event.target.value='';
    if (!file) return;
    try {
      if (file.size>profileLimit) throw new RangeError('Подойдёт профиль ICC или ICM размером до 3 МБ.');
      const profile=profileFromFile(file.name,new Uint8Array(await file.arrayBuffer()));
      if (state!==get()) return;
      state.printColor.profile=profile;
      if (!state.printColor.condition && profile.identifiedCondition) state.printColor.condition=profile.identifiedCondition;
      renderProfile(); update();
    } catch (error) { notify(error.message); }
  });

  condition.addEventListener('change',()=>{
    get().printColor.condition=condition.value;
    update();
  });
  $('color-profile-remove').addEventListener('click',()=>{
    get().printColor.profile=null;
    renderProfile(); update(); source.focus({preventScroll:true});
  });
  function renderTechnical() {
    editInk(technicalInk,true);
    const tech=get().printColor.technical[techRole.value];
    $('color-overprint').checked=tech?.overprint===true;
    $('color-layer-name').value=tech?.label??'';
    $('color-layer-name').placeholder=roles[techRole.value]?.title??'';
    $('color-layer-width').value=tech?.width??'';
    $('color-layer-width').placeholder=roles[techRole.value] ? String(roles[techRole.value].width) : 'Из шаблона';
  }
  purpose.addEventListener('change',()=>{
    get().printColor.mode=purpose.value;
    render();
    update();
  });
  designRole.addEventListener('change',()=>editInk(designInk,false));
  techRole.addEventListener('change',renderTechnical);
  $('color-overprint').addEventListener('change',event=>{
    const settings=get().printColor.technical, key=techRole.value;
    settings[key]={...settings[key],overprint:event.target.checked};
    update();
  });

  $('color-layer-name').addEventListener('change',event=>{
    const settings=get().printColor.technical,key=techRole.value;
    settings[key]={...settings[key],label:event.target.value.trim()};
    update();
  });
  $('color-layer-width').addEventListener('change',event=>{
    const {value,valueAsNumber,validity}=event.target;
    if (!validity.valid) { notify('Укажи обводку от 0,02 до 2 мм или оставь поле пустым.'); return; }
    const settings=get().printColor.technical,key=techRole.value;
    settings[key]={...settings[key],width:value===''?undefined:valueAsNumber};
    update();
  });

  const profileFile=$('color-preset-file'),openProfile=$('color-preset-open');
  profileFile.disabled=openProfile.disabled=!allowProfileFiles;
  openProfile.hidden=!allowProfileFiles;
  openProfile.addEventListener('click',()=>{if (allowProfileFiles) profileFile.click();});
  $('color-preset-save').addEventListener('click',()=>{
    const preset=cleanPrintColor(get().printColor);
    const text=JSON.stringify({kind:'razvorot-print-color',version:1,settings:preset},null,2);
    download(text,'application/json','razvorot-print-color.json');
    notify('Настройки печати скачаны.');
  });
  profileFile.addEventListener('change',async event=>{
    if (!allowProfileFiles) {profileFile.value='';return;}
    const file=profileFile.files[0],state=get();
    event.target.value='';
    if (!file) return;
    try {
      if (file.size>projectLimit) throw new RangeError('Подойдёт файл настроек печати до 6 МБ.');
      let data;
      try { data=JSON.parse(await file.text()); } catch { throw new Error('Нужен JSON настроек печати «Разворота».'); }
      if (data?.kind!=='razvorot-print-color'||data.version!==1) throw new Error('Нужен JSON настроек печати «Разворота».');
      const imported=cleanPrintColor(data.settings);
      if (state!==get()) return;
      state.printColor=imported;
      render(); update();
      notify('Настройки печати открыты.');
    } catch (error) { notify(error.message); }
  });

  function render() {
    purpose.value=get().printColor.mode;
    $('color-production').hidden=purpose.value!=='print';
    editInk(designInk,false);
    renderTechnical();
    renderProfile();
  }

  function sync(result) {
    const config=get().printColor;
    const layerIds=[...new Set(result.paths.map(path=>path.role))]
      .filter(id=>['cut','print','crease','seam','noPrint','glue'].includes(id));
    const key=layerIds.join('|');
    if (key!==rolesKey) {
      rolesKey=key;
      const selected=techRole.value;
      techRole.replaceChildren(...layerIds.map(id=>option(id,roles[id].title)));
      if (layerIds.includes(selected)) techRole.value=selected;
      $('color-technical-field').hidden=!layerIds.length;
      renderTechnical();
    }
    const details=result.printIssues?.length ? result.printIssues.join(' ') :
      config.mode==='print' && result.artwork.some(item=>!item.paint)
        ? 'Часть объектов останется RGB. Для них назначь печатную краску или подготовь графику в типографии.'
        : config.mode==='print' && !config.profile
          ? 'В PDF будут значения красок. Вложенного профиля ICC пока нет.'
          : 'SVG и 3D показывают экранное приближение.';
    const paints=[...result.artwork.map(item=>item.paint),...Object.values(result.printColor?.technical??{}).map(item=>item.paint)];
    const unicodeSpot=paints.some(paint=>paint?.kind==='spot'&&/[^\x20-\x7e]/.test(paint.name));
    $('color-feedback').textContent=details+(unicodeSpot ? ' При открытии PDF в Illustrator кириллические имена плашек могут исказиться. Для этого маршрута согласуй имя латиницей.' : '');
  }
  return {render,sync};
}
