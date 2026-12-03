import {productRow} from './product-table.mjs';

const targets = [
  ['title','Наименование'],['manufacturer','Производитель'],['sku','Артикул'],
  ['description','Описание'],['details','Реквизиты и состав'],
  ['barcode','Штрихкод EAN'],['qr','Содержимое QR'],['batch','Партия'],['quantity','Количество'],
];

const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const errorText = result => [...result.errors,...(result.demo ? ['Учебные данные'] : [])].join(' · ');
const enabled = result => !result.errors.length && Object.keys(result.fields).length>0;

export function createProductTableView(table, root, changed) {
  const mapping=table.columns.map(column=>column.key??'');
  const selected=new Set();
  const mapSection=node('details');
  const mapSummary=node('summary','Соответствие колонок');
  const mappings=node('div');
  mappings.className='product-column-mapping';
  mapSection.append(mapSummary,mappings);
  const errors=node('p');
  errors.setAttribute('role','status');
  const toggleButton=node('button','Выбрать все подходящие');
  toggleButton.type='button';
  toggleButton.className='button button-outline';
  const display=node('div');
  display.tabIndex=0;
  display.className='product-rows-scroll';
  display.setAttribute('aria-label','Строки загруженной таблицы');
  const rowsTable=node('table');
  rowsTable.className='product-rows';
  const heading=node('tr');
  const headings=['Выбор товара','Наименование','Производитель','Код','Проверка'];
  rowsTable.setAttribute('role','table');
  heading.setAttribute('role','row');
  for (const title of headings) {
    const header=node('th',title);
    header.scope='col';
    heading.append(header);
  }
  rowsTable.createTHead().append(heading);
  const body=rowsTable.createTBody();
  display.append(rowsTable);
  const tools=node('div');
  tools.className='product-selection-tools';
  tools.append(errors,toggleButton);
  root.replaceChildren(display,tools,mapSection);
  if (table.warnings?.length) root.prepend(node('p',table.warnings.join(' ')));

  let checkedRows=[];
  function render(initial=false) {
    const active=mapping.filter(Boolean);
    const duplicate=active.find((key,index)=>active.indexOf(key)!==index);
    const results=table.rows.map(row=>({line:row.line,...productRow(row,mapping.map(key=>key||null))}));
    if (initial) results.filter(enabled).forEach(result=>selected.add(result.line));
    const valid=duplicate ? [] : results.filter(enabled);
    checkedRows=valid.filter(result=>selected.has(result.line));
    errors.textContent=duplicate ? 'Оставь только одну колонку для поля «'+targets.find(([key])=>key===duplicate)?.[1]+'».'
      : checkedRows.length+' выбрано из '+results.length;
    toggleButton.hidden=results.length<2;
    toggleButton.disabled=!valid.length;
    toggleButton.textContent=valid.length&&checkedRows.length===valid.length ? 'Снять выбор' : 'Выбрать все подходящие';
    toggleButton.onclick=()=>{
      if (valid.length===checkedRows.length) selected.clear();
      else valid.forEach(row=>selected.add(row.line));
      render();
    };
    const byLine=new Map(Array.from(body.rows,row=>[Number(row.dataset.line),row]));
    for (const result of results) {
      let row=byLine.get(result.line);
      if (!row) {
        row=body.insertRow();
        row.dataset.line=result.line;
        row.setAttribute('role','row');
        const checkbox=node('input'); checkbox.type='checkbox';
        checkbox.setAttribute('aria-label','Выбрать строку '+result.line);
        checkbox.addEventListener('change',()=>{
          if (checkbox.checked) selected.add(result.line);
          else selected.delete(result.line);
          render();
        });
        const pick=row.insertCell();
        pick.setAttribute('role','cell');
        pick.append(checkbox);
        for (const title of headings.slice(1)) {
          const cell=row.insertCell();
          cell.setAttribute('role','cell');
          cell.dataset.label=title;
        }
      }
      const checkbox=row.cells[0].firstChild;
      checkbox.disabled=Boolean(duplicate)||!enabled(result);
      checkbox.checked=!checkbox.disabled&&selected.has(result.line);
      const title=result.fields.title||result.fields.sku||'Без наименования';
      checkbox.setAttribute('aria-label','Выбрать «'+title+'», строка '+result.line);
      row.cells[1].replaceChildren(node('strong',title),node('small','Строка '+result.line));
      const data=[result.fields.manufacturer||'—',result.fields.barcode||result.fields.qr||'—',
        errorText(result)||(!enabled(result)?'Нет данных для подстановки':'')];
      data.forEach((value,i)=>{
        const cell=row.cells[i+2];
        cell.textContent=value;
        cell.toggleAttribute('data-empty',!value||value==='—');
      });
      row.toggleAttribute('data-row-error',Boolean(result.errors.length));
    }
    changed(checkedRows);
  }

  const secondary=node('details');
  const secondaryMappings=node('div');
  secondaryMappings.className='product-column-mapping';
  secondary.append(node('summary','Другие столбцы'),secondaryMappings);
  for (const [i,column] of table.columns.entries()) {
    const value=table.rows.find(row=>row.cells[i]?.trim())?.cells[i];
    if (column.marker||(!column.key&&!value)) continue;
    const label=node('label');
    const select=node('select');
    select.append(new Option('Пропустить',''),...targets.map(([key,title])=>new Option(title,key)));
    select.value=mapping[i];
    select.setAttribute('aria-label','Поле для столбца «'+column.label+'»');
    select.addEventListener('change',()=>{mapping[i]=select.value;render();});
    const suggested=targets.find(([key])=>key===column.suggestedKey)?.[1];
    const sample=node('small',value||'Пустая колонка');
    label.append(node('strong',column.label),sample);
    label.append(node('small',suggested?'Предложение: '+suggested:''));
    label.append(select);
    (column.key ? secondaryMappings : mappings).append(label);
  }
  mapSection.open=mappings.childElementCount>0;
  if (mapSection.open && secondaryMappings.childElementCount) mapSection.append(secondary);
  else if (!mapSection.open) mappings.append(...secondaryMappings.children);
  mapSection.hidden=!mappings.childElementCount;
  render(true);
}
