import { defaultLeading, leadingPresets, leadingRanges, validateLeading } from './artwork-leading.mjs';

export function setupArtworkLeading(container,get,update) {
  if(!container)return {render() {}};

  const controls=document.createElement('fieldset');
  const legend=document.createElement('legend');
  legend.textContent='Интерлиньяж';
  controls.append(legend);
  container.replaceChildren(controls);

  const select=document.createElement('select');
  const presetLabel=document.createElement('label');
  presetLabel.className='art-style';
  presetLabel.append('Пресет',select);
  const legacy=new Option('Прежний расчёт','legacy');
  const custom=new Option('Вручную','custom');
  custom.disabled=true;
  select.append(legacy,...leadingPresets.map(preset=>new Option(preset.label+' · '+preset.title+'/'+preset.body+'%',preset.id)),custom);
  controls.append(presetLabel);

  const controlsByRole=Object.fromEntries(Object.entries(leadingRanges).map(([role,range])=>{
    const input=document.createElement('input');
    const label=document.createElement('label');
    input.type='number';
    input.id='artwork-leading-'+role;
    input.min=String(range.min);
    input.max=String(range.max);
    input.step='0.1';
    input.inputMode='decimal';
    input.placeholder=String(defaultLeading[role]);
    label.className='art-style';
    label.htmlFor=input.id;
    label.append((role==='title'?'Название':'Основной текст')+' · '+range.min+'–'+range.max+'%',input);
    controls.append(label);
    input.addEventListener('change',()=>{
      if(!input.checkValidity()) {
        input.reportValidity();
        return;
      }
      const leading={...get().leading};
      if(input.value==='')delete leading[role];
      else leading[role]=input.valueAsNumber;
      get().leading=validateLeading(leading);
      render();
      update();
    });
    return [role,input];
  }));

  select.addEventListener('change',()=>{
    const preset=leadingPresets.find(item=>item.id===select.value);
    get().leading=validateLeading(preset);
    render();
    update();
  });

  function render() {
    const leading=get().leading??{};
    for(const [role,input] of Object.entries(controlsByRole))input.value=String(leading[role]??'');
    const preset=leadingPresets.find(item=>item.title===leading.title&&item.body===leading.body);
    select.value=preset?.id??(Object.keys(leading).length?'custom':'legacy');
  }

  return {render};
}
