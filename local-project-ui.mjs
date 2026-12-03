import {readProductTable} from './product-table.mjs';
import {createProductTableView} from './product-table-view.mjs';
import {setupLocalProjectSession} from './local-project-session.mjs';
import {readPortableProject} from './portable-project.mjs';

const $=id=>document.getElementById(id);
const message=(target,value)=>{target.textContent=value;target.hidden=!value;};
const clearPasswords=box=>{for(const input of box.querySelectorAll('input[type=password]')) input.value='';};
const button=(text,action)=>{
  const control=Object.assign(document.createElement('button'),{type:'button',textContent:text,className:'button button-outline'});
  control.onclick=action;
  return control;
};
const folderHelp='Проекты шифруются и хранятся в этом браузере. Для повторного открытия нужен пароль.';
const passwordFields=`
  <fieldset class="project-password" hidden>
    <legend></legend>
    <p>${folderHelp}</p>
    <label>Пароль<input name="vault-password" type="password" maxlength="256"></label>
    <label class="password-confirm">Повтори пароль<input name="vault-confirm" type="password" maxlength="256" autocomplete="new-password"></label>
  </fieldset>`;

function modal(id,title,markup) {
  const box=document.createElement('dialog');
  box.id=id;
  box.className='product-dialog';
  box.setAttribute('aria-labelledby',id+'-heading');
  box.innerHTML='<header class="dialog-close"><h2 id="'+id+'-heading">'+title+
    '</h2><button class="text-button" type="button" aria-label="Закрыть">Закрыть</button></header>'+markup;
  const close=()=>{if(box.getAttribute('aria-busy')!=='true')box.close();};
  box.querySelector('header button').onclick=close;
  box.addEventListener('cancel',event=>{if(box.getAttribute('aria-busy')==='true')event.preventDefault();});
  box.addEventListener('close',()=>{if(!box.open)clearPasswords(box);});
  document.body.append(box);
  return box;
}

async function unlockFields(section,vault) {
  if(vault.unlocked) {section.hidden=true;return;}
  const existing=await vault.exists();
  section.hidden=false;
  section.querySelector('legend').textContent=existing?'Открыть локальные проекты':'Пароль локальных проектов';
  section.querySelector('.password-confirm').hidden=existing;
  const password=section.querySelector('[name=vault-password]');
  password.autocomplete=existing?'current-password':'new-password';
  password.placeholder=existing?'':'Не меньше 12 символов';
}

async function unlock(section,vault) {
  if(vault.unlocked) return;
  const password=section.querySelector('[name=vault-password]');
  const confirm=section.querySelector('[name=vault-confirm]');
  await vault.unlock(password.value,confirm.value);
  password.value=confirm.value='';
  section.hidden=true;
}

export function setupLocalProjectUi(editor, notify, {demoOnly=false,download}={}) {
  const start=$('load-product-data'), projects=$('show-local-projects');
  if (!start||!projects) return null;
  const bar=document.createElement('section');
  bar.id='active-project-bar';
  bar.className='active-project-bar';
  bar.hidden=true;
  bar.innerHTML='<div><strong></strong><output aria-live="polite"></output></div><label>Товарная позиция<select id="active-project-product"></select></label>';
  const workspaceStatus=$('workspace-project-status');
  if (workspaceStatus) workspaceStatus.append(bar);
  else document.querySelector('main').before(bar);
  const product=bar.querySelector('select');
  const status=bar.querySelector('output');
  const coordinator=setupLocalProjectSession(editor,state=>{
    bar.hidden=!state;
    if(!state)return;
    const project=state.project;
    bar.querySelector('strong').textContent=project.name;
    message(status,state.status);
    const signature=JSON.stringify(project.products.map(row=>[row.id,row.name]));
    if(signature!==product.dataset.signature) {
      product.replaceChildren(...project.products.map((row,i)=>new Option(row.name,String(i))));
      product.dataset.signature=signature;
    }
    product.value=String(project.selected);
    product.closest('label').hidden=project.products.length<2;
  },{demoOnly});
  const {vault}=coordinator;
  product.addEventListener('change',async()=>{
    product.disabled=true;
    try{await coordinator.selectProduct(Number(product.value));}
    catch(error){message(status,error.message);}
    finally{product.disabled=false;}
  });

  const dialog=modal('product-data-dialog','Загрузить данные',`
    <form class="project-form">
      ${demoOnly ? `<p>Учебный режим. Здесь доступны два готовых примера. Для своих таблиц и проектов открой локальную версию.</p>
      <div class="project-actions">
        <button type="button" class="button button-outline" data-product-example="xlsx">Открыть пример XLSX</button>
        <button type="button" class="button button-outline" data-product-example="csv">Открыть пример CSV</button>
      </div>` : `<label class="product-input">Таблица XLSX или CSV<input id="product-data-file" type="file" accept=".xlsx,.csv"></label>`}
      <p class="product-example-links"><a href="./product-sample-a.xlsx" download>Пример XLSX</a><a href="./product-sample-b.csv" download>Пример CSV</a></p>
      <p id="product-data-error" class="project-error" role="status" hidden></p>
      <section id="product-data-contents" hidden>
        <div id="product-table-review"></div>
        <label class="product-input">Название проекта<input id="product-project-name" maxlength="120"></label>
        ${passwordFields}
        <div class="project-actions"><button id="create-product-project" type="submit" class="button" disabled>Создать проект</button></div>
      </section>
    </form>`);
  const form=dialog.querySelector('form'), file=$('product-data-file'), contents=$('product-data-contents');
  const area=$('product-table-review'), error=$('product-data-error'), name=$('product-project-name');
  const create=$('create-product-project'), grant=dialog.querySelector('.project-password');
  let loadVersion=0, selected=[];
  start.addEventListener('click',()=>{
    loadVersion++;
    if(file)file.value='';
    name.value='';
    selected=[];
    area.replaceChildren();
    contents.hidden=true;
    grant.hidden=true;
    message(error,'');
    dialog.showModal();
  });
  async function loadTable(input, version) {
    selected=[];
    contents.hidden=true;
    create.disabled=true;
    message(error,'');
    if(!input)return;
    message(error,'Читаю таблицу…');
    try{
      const table=await readProductTable(await input);
      if(version!==loadVersion||!dialog.open)return;
      const base=table.fileName.replace(/\.[^.]+$/,'').trim().slice(0,120);
      name.value=base||'Проект упаковки';
      createProductTableView(table,area,rows=>{
        selected=demoOnly ? rows.map(row=>({...row,demo:true})) : rows;
        create.disabled=!rows.length;
      });
      grant.hidden=true;
      create.textContent='Создать проект';
      contents.hidden=false;
      message(error,'');
    }catch(cause){if(version===loadVersion)message(error,cause.message);}
  }
  file?.addEventListener('change',()=>loadTable(file.files[0],++loadVersion));
  for (const control of dialog.querySelectorAll('[data-product-example]')) {
    control.onclick=()=>loadTable(import('./product-examples.mjs').then(module=>module.productExample(control.dataset.productExample)),++loadVersion);
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!selected.length||dialog.getAttribute('aria-busy')==='true')return;
    if(!name.value.trim()) {message(error,'Введи название проекта.');name.focus();return;}
    if (!vault.unlocked && grant.hidden) {
      try {
        await unlockFields(grant,vault);
        create.textContent='Сохранить проект';
        grant.querySelector('input').focus();
      } catch(cause){message(error,cause.message);}
      return;
    }
    dialog.setAttribute('aria-busy','true');
    const pending=selected,nameValue=name.value.trim();
    const controls=[...form.elements].filter(control=>!control.disabled);
    controls.forEach(control=>{control.disabled=true;});
    message(error,'Сохраняю проект…');
    try{
      await unlock(grant,vault);
      await coordinator.importProducts(nameValue,pending);
      dialog.close();
      notify(demoOnly ? 'Учебный проект открыт до обновления страницы.' : 'Проект сохранён на этом устройстве.');
    }catch(cause){message(error,cause.message);}
    finally{
      controls.forEach(control=>{control.disabled=false;});
      dialog.removeAttribute('aria-busy');
    }
  });

  const library=modal('local-projects-dialog','Мои проекты',`
    <form class="project-form">
      ${passwordFields}
      <p id="portable-project-summary" hidden></p>
      <p id="local-projects-message" class="project-error" role="status" hidden></p>
      <div class="project-actions"><button type="submit" class="button" id="unlock-local-projects">Открыть проекты</button></div>
      <ul class="local-project-list" id="local-project-list"></ul>
    </form>`);
  const libraryGrant=library.querySelector('.project-password'), list=$('local-project-list');
  const submit=$('unlock-local-projects'), libraryError=$('local-projects-message');
  const portableSummary=$('portable-project-summary');
  let pendingProject;
  const clearPortable=()=>{
    pendingProject=undefined;
    message(portableSummary,'');
    submit.textContent='Открыть проекты';
  };
  library.addEventListener('close',()=>{if(!library.open)clearPortable();});
  const createFromTable=button('Создать из таблицы',()=>{
    library.close();
    start.click();
  });
  createFromTable.id='project-table-create-from-library';
  createFromTable.className='button';
  submit.before(createFromTable);
  if (!demoOnly) {
    const open=button('Открыть проект JSON',()=>{library.close();$('artwork-project-file').click();});
    open.id='open-legacy-json';
    list.before(open);
  }
  async function showProjects() {
    submit.hidden=true;
    const {records,unreadable}=await vault.list();
    list.replaceChildren(...records.map(({project})=>{
      const row=document.createElement('li');
      const control=button(project.name,async()=>{
        control.disabled=true;
        try{await coordinator.open(project.id);library.close();}
        catch(cause){message(libraryError,cause.message);}
        finally{control.disabled=false;}
      });
      const summary=Object.assign(document.createElement('small'),{
        textContent:project.count+' · '+new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'}).format(project.updatedAt),
      });
      row.append(control,summary);
      if (!demoOnly) {
        const copy=button('Скачать проект',async()=>{
          copy.disabled=true;
          try {
            const contents=await coordinator.portableFile(project.id);
            const filename=project.name.replace(/[^\p{L}\p{N} _.-]/gu,'_').trim().slice(0,100)||'Проект';
            download(contents,'application/json',filename+'.razvorot.json');
            message(libraryError,'Файл скачан. В нём все позиции и вложения. Рабочие данные в JSON открыты.');
          } catch (cause) { message(libraryError,cause.message); }
          finally { copy.disabled=false; }
        });
        copy.setAttribute('aria-label','Скачать проект «'+project.name+'»');
        row.append(copy);
      }
      return row;
    }));
    message(libraryError,unreadable?'Часть записей не удалось открыть.':records.length?'':demoOnly?'В этой вкладке пока нет учебных проектов.':'На этом устройстве пока нет проектов.');
  }

  projects.addEventListener('click',async()=>{
    clearPasswords(library);
    clearPortable();
    list.replaceChildren();
    libraryGrant.hidden=true;
    submit.hidden=true;
    message(libraryError,'');
    library.showModal();
    try{
      if(vault.unlocked)await showProjects();
      else if(await vault.exists()) {await unlockFields(libraryGrant,vault);submit.hidden=false;libraryGrant.querySelector('input').focus();}
      else message(libraryError,'Загрузи таблицу, чтобы создать первый проект на этом устройстве.');
    }catch(cause){message(libraryError,cause.message);}
  });
  library.querySelector('form').addEventListener('submit',async event=>{
    event.preventDefault();
    if(submit.disabled)return;
    submit.disabled=true;
    library.setAttribute('aria-busy','true');
    try {
      await unlock(libraryGrant,vault);
      if (pendingProject) {
        message(libraryError,'Проверяю позиции и вложения…');
        await coordinator.importPortable(pendingProject);
        library.close();
        notify('Проект открыт и сохранён как отдельная копия на этом устройстве.');
      } else await showProjects();
    } catch (cause) { message(libraryError,cause.message); }
    finally { submit.disabled=false; library.removeAttribute('aria-busy'); }
  });
  return {...coordinator,async openPortableFile(data){
    const project=readPortableProject(data);
    notify('');
    clearPasswords(library);
    pendingProject=data;
    list.replaceChildren();
    message(libraryError,'');
    message(portableSummary,`«${project.name}» · позиций: ${project.products.length}. Откроется отдельная копия проекта.`);
    submit.textContent='Открыть и сохранить проект';
    submit.hidden=true;
    libraryGrant.hidden=true;
    library.showModal();
    try {
      await unlockFields(libraryGrant,vault);
      submit.hidden=false;
      (vault.unlocked?submit:libraryGrant.querySelector('input')).focus();
    } catch (cause) { message(libraryError,cause.message); }
  }};
}
