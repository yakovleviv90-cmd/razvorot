export const portableKind = 'razvorot-project';
export const portableLimit = 47 * 1024 * 1024;

export function readPortableProject(value) {
  if (value?.kind !== portableKind || value.version !== 1 ||
      typeof value.name !== 'string' || value.name.length > 120 || !value.name.trim() ||
      !Array.isArray(value.products) || !value.products.length || value.products.length > 1000 ||
      !Number.isInteger(value.selected) || value.selected < 0 || value.selected >= value.products.length) {
    throw new Error('В файле нет поддерживаемого проекта с товарными позициями.');
  }
  const products=value.products.map((row,index)=>{
    if (typeof row?.name!=='string'||typeof row.article!=='string'||row.document?.kind!=='razvorot-artwork') {
      throw new Error(`Позиция ${index+1} в проекте повреждена.`);
    }
    return {name:row.name,article:row.article,line:Number.isInteger(row.line)?row.line:undefined,document:row.document};
  });
  return {name:value.name.trim(),selected:value.selected,products};
}

export function writePortableProject(project) {
  const products=project.products.map(({name,article,line,document})=>({name,article,line,document}));
  const text=JSON.stringify({kind:portableKind,version:1,name:project.name,selected:project.selected,products});
  if (new Blob([text]).size>portableLimit) throw new Error('Файл проекта больше 47 МБ. Уменьши размер вложений.');
  return text;
}
