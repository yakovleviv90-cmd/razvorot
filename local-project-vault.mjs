const databaseName = 'razvorot-local-projects-v1';
const passwordIterations = 600_000;
const projectBytesLimit = 48 * 1024 * 1024;
const encode = value => new TextEncoder().encode(value);
const decode = value => new TextDecoder().decode(value);
const verifyMessage = 'Разворот · локальные проекты · версия 1';
const random = length => crypto.getRandomValues(new Uint8Array(length));
const aesParams = (name, iv) => ({name:'AES-GCM',iv,additionalData:encode(databaseName+'·'+name)});

async function derive(password, salt) {
  const material = await crypto.subtle.importKey('raw',encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:passwordIterations,hash:'SHA-256'},
    material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}

async function seal(key, name, bytes) {
  const iv=random(12);
  return {iv,cipher:await crypto.subtle.encrypt(aesParams(name,iv),key,bytes)};
}

async function unseal(key, name, record) {
  return crypto.subtle.decrypt(aesParams(name,record.iv),key,record.cipher);
}

function connect() {
  if (globalThis.window && (window.top!==window || window.opener)) {
    return Promise.reject(new Error('Для доступа к сохранённым проектам открой «Разворот» непосредственно в отдельной вкладке.'));
  }
  if (!globalThis.indexedDB || !globalThis.crypto?.subtle) {
    return Promise.reject(new Error('Для сохранения проектов открой «Разворот» по HTTPS или на локальном адресе.'));
  }
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(databaseName,1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('meta');
      request.result.createObjectStore('projects',{keyPath:'id'});
    };
    request.onsuccess=()=>{
      request.result.onversionchange=()=>request.result.close();
      resolve(request.result);
    };
    request.onerror=()=>reject(new Error('Браузер не открыл хранилище проектов.'));
    request.onblocked=()=>reject(new Error('Закрой другие вкладки «Разворота» и открой проекты снова.'));
  });
}

function read(db, store, id) {
  return new Promise((resolve,reject)=>{
    const target=db.transaction(store,'readonly').objectStore(store);
    const request=id===undefined ? target.getAll() : target.get(id);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(new Error('Не удалось прочитать проекты с этого устройства.'));
  });
}

function write(db, store, action) {
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction(store,'readwrite');
    let conflict;
    transaction.oncomplete=()=>resolve();
    transaction.onabort=()=>reject(conflict ?? new Error(transaction.error?.name==='QuotaExceededError'
      ? 'У браузера закончилось место. Скачай проект JSON.'
      : 'Не удалось сохранить проект на устройстве.'));
    action(transaction.objectStore(store),error=>{conflict=error;transaction.abort();});
  });
}

// The key exists in memory only. Other project paths on the same origin can see encrypted storage.
export function createLocalProjectVault() {
  let db, key;
  const database = async () => db ??= await connect();
  const configuration = async () => read(await database(),'meta','vault');

  return {
    get unlocked() { return Boolean(key); },
    async exists() { return Boolean(await configuration()); },
    async unlock(password, confirmation) {
      if (typeof password!=='string' || password.length<12 || password.length>256) {
        throw new Error('Введи пароль длиной от 12 до 256 символов.');
      }
      const existing=await configuration();
      if (existing) {
        const candidate=await derive(password,existing.salt);
        const verification=await unseal(candidate,'vault',existing).then(decode,()=>null);
        if (verification!==verifyMessage) throw new Error('Пароль не подошёл.');
        key=candidate;
        return;
      }
      if (password!==confirmation) throw new Error('Пароли не совпадают.');
      const salt=random(16), candidate=await derive(password,salt);
      const record={salt,...await seal(candidate,'vault',encode(verifyMessage))};
      await write(await database(),'meta',store=>store.add(record,'vault'));
      key=candidate;
    },
    async list() {
      if (!key) throw new Error('Открой локальные проекты паролем.');
      const records=await read(await database(),'projects');
      const opened=await Promise.allSettled(records.map(async record=>({
        project:JSON.parse(decode(await unseal(key,record.id+'·кратко',record.summary))),revision:record.revision,
      })));
      return {
        records:opened.filter(entry=>entry.status==='fulfilled').map(entry=>entry.value)
          .sort((a,b)=>b.project.updatedAt-a.project.updatedAt),
        unreadable:opened.some(entry=>entry.status==='rejected'),
      };
    },
    async load(id) {
      if (!key) throw new Error('Открой локальные проекты паролем.');
      const entry=await read(await database(),'projects',id);
      if (!entry) throw new Error('Проект больше не найден.');
      return {project:JSON.parse(decode(await unseal(key,id,entry))),revision:entry.revision};
    },
    async save(project, revision=0) {
      if (!key) throw new Error('Открой локальные проекты паролем.');
      const bytes=encode(JSON.stringify(project));
      if (bytes.length>projectBytesLimit) throw new Error('Проект слишком большой для сохранения. Уменьши число позиций или размер графики.');
      const summary=await seal(key,project.id+'·кратко',encode(JSON.stringify({
        id:project.id,name:project.name,updatedAt:project.updatedAt,count:project.products.length,
      })));
      const next={id:project.id,revision:revision+1,summary,...await seal(key,project.id,bytes)};
      await write(await database(),'projects',(target,abort)=>{
        const request=target.get(project.id);
        request.onsuccess=()=>{
          if ((request.result?.revision??0)!==revision) {
            abort(new Error('Проект уже изменён в другой вкладке. Скачай свой черновик, затем обнови страницу.'));
          } else target.put(next);
        };
      });
      return next.revision;
    },
  };
}
