import {createLocalProjectVault} from './local-project-vault.mjs';
import {readPortableProject,writePortableProject} from './portable-project.mjs';

function createExampleProjects() {
  const projects=new Map();
  return {
    unlocked:true,
    async save(project,revision=0) {
      projects.set(project.id,{project:structuredClone(project),revision:revision+1});
      return revision+1;
    },
    async load(id) { return structuredClone(projects.get(id)); },
    async list() {
      const records=[...projects.values()].sort((first,second)=>second.project.updatedAt-first.project.updatedAt).map(({project})=>({
        project:{id:project.id,name:project.name,count:project.products.length,updatedAt:project.updatedAt},
      }));
      return {records,unreadable:0};
    },
  };
}

export function setupLocalProjectSession(editor, changed, {demoOnly=false}={}) {
  const vault=demoOnly ? createExampleProjects() : createLocalProjectVault();
  let active, saving, restoring=false;
  const refresh=()=>{
    if (!active) changed(null);
    else changed({
      project:active.project,
      status:active.error || (active.dirty||saving ? 'Сохраняется…' : (demoOnly ? 'Открыт до обновления страницы' : 'Сохранено на этом устройстве')),
    });
  };

  async function flush() {
    if (saving) await saving;
    const owner=active;
    if (!owner?.dirty) return;
    const record=structuredClone(owner.project);
    owner.dirty=false;
    owner.error='';
    saving=vault.save(record,owner.revision)
      .then(revision=>{owner.revision=revision;})
      .catch(error=>{owner.dirty=true;owner.error=error.message;throw error;})
      .finally(()=>{saving=undefined;refresh();});
    refresh();
    await saving;
    if (owner===active&&owner.dirty) await flush();
  }

  function capture() {
    if (!active||restoring) return;
    let document;
    try { document=editor.projectSnapshot(); } catch { return; }
    if (!document) return;
    const product=active.project.products[active.project.selected];
    if (document.id!==product.document.id) return;
    const serialized=JSON.stringify(document);
    if (serialized===active.last) return;
    active.last=serialized;
    product.document=document;
    active.project.updatedAt=Date.now();
    active.dirty=true;
    if (document.design?.content?.title) product.name=document.design.content.title;
    if (!saving&&!active.error) void flush().catch(()=>{});
  }

  async function openDocument(document, commit) {
    restoring=true;
    try {
      await editor.openProject(document,{announce:false,openDock:false});
      commit();
    } finally { restoring=false; }
  }

  function enter(project, revision) {
    active={project,revision,last:JSON.stringify(editor.projectSnapshot()),dirty:false,error:''};
    refresh();
  }

  function snapshot() {
    const current=editor.projectSnapshot();
    if (!current) throw new Error('Сначала выбери изделие с расчётом развёртки.');
    return current;
  }

  if (!demoOnly) addEventListener('beforeunload',event=>{
    if (!active?.dirty&&!saving) return;
    event.preventDefault();
    event.returnValue='';
  });

  return {
    vault,
    capture,
    flush,
    async detach() { await flush(); active=undefined; refresh(); },
    async importProducts(name, rows) {
      await flush();
      const original=snapshot();
      const base=active ? editor.importBase({resetData:true}) : original;
      const products=[];
      restoring=true;
      try {
        for (const [index,row] of rows.entries()) {
          const options={demo:row.demo,barcodeType:row.barcodeType};
          let document;
          if (editor.productDraft) {
            document=await editor.productDraft(base,row.fields,options);
          } else {
            await editor.openProject(base,{announce:false,openDock:false});
            editor.applyProductData(row.fields,options);
            document=snapshot();
          }
          products.push({id:crypto.randomUUID(),name:row.fields.title || row.fields.sku || 'Позиция '+(index+1),
            article:row.fields.sku||'',line:row.line,document});
        }
        const project={version:1,id:crypto.randomUUID(),name,createdAt:Date.now(),updatedAt:Date.now(),selected:0,products};
        const revision=await vault.save(project);
        await editor.openProject(products[0].document,{announce:false,openDock:false});
        enter(project,revision);
      } catch (error) {
        try { await editor.openProject(original,{announce:false,openDock:false}); } catch { /* The original is kept in its project. */ }
        throw error;
      } finally { restoring=false; }
    },
    async open(id) {
      await flush();
      const {project,revision}=await vault.load(id);
      const product=project.products?.[project.selected];
      if (!product || project.version!==1) throw new Error('Версия проекта на устройстве не поддерживается.');
      await openDocument(product.document,()=>enter(project,revision));
    },
    async portableFile(id) {
      capture();
      await flush();
      const {project}=await vault.load(id);
      return writePortableProject(project);
    },
    async importPortable(data) {
      const {name,selected,products}=readPortableProject(data);
      let prepared;
      for (const [index,row] of products.entries()) {
        try {
          const document=await editor.prepareProject(row.document,{portable:true});
          if (index===selected) prepared=document;
        } catch (error) {
          throw new Error(`Позиция ${index+1} в проекте. ${error.message}`);
        }
      }
      await flush();
      const project={version:1,id:crypto.randomUUID(),name,createdAt:Date.now(),updatedAt:Date.now(),selected,
        products:products.map(row=>({...row,id:crypto.randomUUID()}))};
      const revision=await vault.save(project);
      restoring=true;
      try {
        editor.applyPreparedProject(prepared,{announce:false,openDock:false});
        enter(project,revision);
      } finally { restoring=false; }
    },
    async selectProduct(index) {
      await flush();
      const project=active?.project, target=project?.products[index];
      if (!target||index===project.selected) return;
      await openDocument(target.document,()=>{
        project.selected=index;
        project.updatedAt=Date.now();
        active.last=JSON.stringify(editor.projectSnapshot());
        active.dirty=true;
        refresh();
      });
      await flush();
    },
  };
}
