import { readXlsxRows } from './xlsx-table.mjs';

export const productFields = Object.freeze([
  ['title','Наименование',140,['наименование','наименование товара','наименование продукции','название','название товара','название продукта','продукт','товар','product name','product','name']],
  ['description','Описание',260,['описание','краткое описание','описание товара','описание продукта','короткое описание','description']],
  ['productType','Вид продукта',60,['вид продукта','вид товара','тип продукта','product type']],
  ['netWeight','Масса нетто',24,['масса','масса нетто','вес','вес нетто','net weight']],
  ['roast','Обжарка',60,['обжарка','степень обжарки','roast']],
  ['origin','Происхождение',110,['происхождение','страна происхождения','регион происхождения','origin']],
  ['details','Реквизиты',680,['реквизиты','реквизиты и технический текст','состав','технический текст','текст маркировки','details','ingredients']],
  ['manufacturer','Производитель',140,['производитель','изготовитель','название производителя','производитель товара','manufacturer']],
  ['sku','Артикул',80,['артикул','артикул товара','sku','item number','код товара','номенклатурный номер']],
  ['barcode','Штрихкод',13,['штрихкод','штрих код','цифры штрихкода','ean','ean8','ean 8','ean13','ean 13','gtin','gtin 13','barcode']],
  ['qr','Содержимое QR',330,['qr','qr код','содержимое qr','qr content']],
  ['batch','Партия',50,['партия','номер партии','серия','lot','batch']],
  ['quantity','Количество',50,['количество','количество шт','кол во','quantity','qty']],
]);

const cleanHeading = value => String(value??'').normalize('NFKC').toLowerCase().replace(/ё/g,'е')
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const aliases=new Map(productFields.flatMap(([key,, ,names]) => names.map(name=>[name,key])));
const fieldIndex=new Map(productFields.map(field=>[field[0],field]));
const markerHeadings=new Set(['данные','происхождение данных','тип данных','учебный пример','demo']);
const demoValues=new Set(['учебный пример','учебные','учебные данные','демоданные','демо','образец','demo','yes','да','1','true']);
const byteLimit=8*1024*1024;
const rowLimit=1000;
const columnLimit=40;
const cellLimit=4096;

export function guessProductColumns(headers) {
  const claimed=new Set();
  return headers.map((header,i)=>{
    const label=String(header??'').trim();
    const normalized=cleanHeading(label);
    const marker=markerHeadings.has(normalized);
    const candidate=aliases.get(normalized);
    const key=candidate&&!claimed.has(candidate)?candidate:null;
    if (key) claimed.add(key);
    return {label:label || 'Столбец '+(i+1),key,...(marker?{marker:true}:{})};
  });
}

function eanType(code) {
  if (!/^(?:\d{8}|\d{13})$/.test(code)) return undefined;
  const sum=[...code.slice(0,-1)].reverse().reduce((result,digit,i)=>result+Number(digit)*(i%2===0?3:1),0);
  return (10-sum%10)%10===Number(code.at(-1)) ? 'ean'+code.length : undefined;
}

export function productRow(row,mapping) {
  const fields={}, errors=[], used=new Set();
  const keyAt=at=>typeof mapping[at]==='string'?mapping[at]:mapping[at]?.key;
  const mention=message=>'Строка '+row.line+'. '+message;
  let barcodeType;
  for (const [i,cell] of row.cells.entries()) {
    const key=keyAt(i), field=fieldIndex.get(key);
    if (!field) continue;
    const value=String(cell??'').trim();
    if (!value) continue;
    if (used.has(key)) {
      errors.push(mention('У поля «'+field[1]+'» несколько заполненных столбцов.'));
      continue;
    }
    used.add(key);
    if (value.length>field[2]) {
      errors.push(mention('Слишком длинное поле «'+field[1]+'». Максимум '+field[2]+' знаков.'));
      continue;
    }
    if (key==='barcode') {
      barcodeType=eanType(value);
      if (!barcodeType) {
        errors.push(mention('Штрихкод должен содержать 8 или 13 цифр с верной контрольной цифрой. Другой код можно сопоставить с артикулом или QR.'));
        continue;
      }
    }
    fields[key]=value;
  }
  for(const issue of row.issues??[]) {
    if (issue.column===null||keyAt(issue.column)) errors.push(mention(issue.message));
  }
  return {fields,errors,demo:row.demo===true,barcodeType};
}

function decodeCsv(bytes) {
  const [a,b]=bytes;
  try {
    if (a===0xff&&b===0xfe||a===0xfe&&b===0xff) {
      return new TextDecoder(a===0xff?'utf-16le':'utf-16be',{fatal:true}).decode(bytes);
    }
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  } catch {
    return new TextDecoder('windows-1251').decode(bytes);
  }
}

function csvDelimiter(text) {
  const separators=[';',',','\t'];
  const samples=[];
  let quoted=false, counts=[0,0,0], nonblank=false;
  for (let i=0;i<text.length&&samples.length<12;i++) {
    const char=text[i];
    if (char==='"') {
      if (quoted&&text[i+1]==='"') i++;
      else quoted=!quoted;
      nonblank=true;
    } else if (!quoted&&(char==='\r'||char==='\n')) {
      if (nonblank||counts.some(Boolean)) samples.push(counts);
      counts=[0,0,0]; nonblank=false;
      if (char==='\r'&&text[i+1]==='\n') i++;
    } else if (!quoted&&separators.includes(char)) {
      counts[separators.indexOf(char)]++;
    } else if (char.trim()) nonblank=true;
  }
  if (nonblank||counts.some(Boolean)) samples.push(counts);
  const score=separators.map((_,i)=>{
    const spread=new Map();
    for(const sample of samples) if(sample[i]) spread.set(sample[i],(spread.get(sample[i])??0)+1);
    return Math.max(0,...[...spread].map(([width,repeat])=>repeat*100+Math.min(width,40)));
  });
  return separators[score.indexOf(Math.max(...score))];
}

function csvRows(text) {
  if (text.includes('\0')) throw new TypeError('CSV должен быть текстовым файлом. Сохраните его в UTF-8.');
  const directive=/^sep=([;,\t])(?:\r\n|[\r\n])/i.exec(text);
  const divider=directive?.[1]??csvDelimiter(text);
  if (directive) text=text.slice(directive[0].length);
  let rows=[], cells=[], cell='', quoted=false, closed=false, line=directive?2:1, rowLine=line;

  function addCell() {
    if (cell.length>cellLimit||cells.length>=columnLimit) {
      throw new RangeError('Строка '+rowLine+'. Допустимо до '+columnLimit+' столбцов и '+cellLimit+' знаков на ячейку.');
    }
    cells.push(cell);
    cell='';
    closed=false;
  }
  function addRow() {
    addCell();
    if (cells.some(value=>value.trim())) {
      rows.push({line:rowLine,cells});
      if (rows.length>rowLimit+20) throw new RangeError('В таблице допустимо до '+rowLimit+' товарных строк.');
    }
    cells=[];
  }

  for (let i=0;i<text.length;i++) {
    const char=text[i];
    if (char==='\"') {
      if (quoted) {
        if (text[i+1]==='\"') { cell+='\"'; i++; }
        else { quoted=false; closed=true; }
      } else if (!cell&&!closed) quoted=true;
      else throw new TypeError('Строка '+line+'. Проверьте кавычки в CSV.');
    } else if (!quoted&&char===divider) addCell();
    else if (char==='\r'||char==='\n') {
      if (char==='\r'&&text[i+1]==='\n') i++;
      if (quoted) cell+='\n';
      else addRow();
      line++;
      if (!quoted) rowLine=line;
    } else if (closed) {
      if (!/\s/.test(char)) throw new TypeError('Строка '+line+'. После закрывающей кавычки нужен разделитель.');
    } else cell+=char;
  }
  if (quoted) throw new TypeError('Строка '+rowLine+'. В CSV осталась незакрытая кавычка.');
  if (cell||cells.length||closed) addRow();
  return rows;
}

function prepareRows(rawRows) {
  const first=rawRows.findIndex(row=>row.cells.some(cell=>String(cell??'').trim()));
  if (first<0) throw new TypeError('Таблица пуста. Добавьте заголовки и хотя бы один товар.');
  const headerBlock=rawRows.slice(first,first+20);
  let offset=headerBlock.findIndex(row=>{
    const recognized=guessProductColumns(row.cells).filter(column=>column.key).length;
    return recognized>=2||recognized===1&&row.cells.filter(Boolean).length===1;
  });
  if (offset<0) offset=0;
  const header=rawRows[first+offset];
  const headings=[...header.cells];
  while(headings.length>1&&!headings.at(-1)) headings.pop();
  if (headings.length>columnLimit) throw new RangeError('Допустимо до '+columnLimit+' столбцов.');
  const columns=guessProductColumns(headings);
  const rows=rawRows.slice(first+offset+1).filter(row=>row.cells.some(cell=>String(cell??'').trim())||row.issues?.length).map(row=>{
    const issues=[...(row.issues??[])];
    if (row.cells.slice(columns.length).some(cell=>String(cell??'').trim())) {
      issues.push({column:null,message:'За пределами шапки есть заполненные ячейки. Добавьте названия столбцов.'});
    }
    const cells=Array.from({length:columns.length},(_,i)=>row.cells[i]??'');
    const demo=columns.some((column,i)=>column.marker&&demoValues.has(cleanHeading(cells[i])));
    return {...row,cells,issues,demo};
  });
  if (!rows.length) throw new TypeError('Под заголовками нет товарных строк.');
  if (rows.length>rowLimit) throw new RangeError('В таблице допустимо до '+rowLimit+' товарных строк.');
  const warnings=rows.some(row=>row.issues.length)?['Некоторые ячейки требуют проверки. Причины указаны по строкам.']:[];
  for (const [i,column] of columns.entries()) {
    if (column.key||column.marker) continue;
    const label=cleanHeading(column.label);
    const samples=rows.slice(0,20).map(row=>row.cells[i].trim()).filter(Boolean);
    let suggestedKey;
    if (/^(?:код|код позиции|id|code)$/.test(label)&&samples.length) {
      suggestedKey=samples.every(eanType)?'barcode':samples.every(value=>/^https?:\/\//i.test(value))?'qr':'sku';
    } else if (/(?:наименование|название|product name)/.test(label)) suggestedKey='title';
    else if (/(?:примечание|комментарий|маркировка)/.test(label)) suggestedKey='details';
    if (suggestedKey&&!columns.some(another=>another.key===suggestedKey)) column.suggestedKey=suggestedKey;
  }
  return {columns,rows,warnings};
}

export async function readProductTable(file) {
  const fileName=String(file?.name??'');
  const ext=fileName.match(/\.(csv|xlsx)$/i)?.[1]?.toLowerCase();
  if (!ext) throw new TypeError('Выберите таблицу XLSX или CSV.');
  if (!Number.isFinite(file.size)||file.size<1||file.size>byteLimit) throw new RangeError('Размер таблицы должен быть от 1 байта до 8 МБ.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if (bytes.length!==file.size||bytes.length>byteLimit) throw new RangeError('Не удалось прочитать файл целиком.');
  let sheetName;
  let rawRows;
  if (ext==='xlsx') ({rows:rawRows,sheetName}=await readXlsxRows(bytes,{rowLimit:rowLimit+20,columnLimit,cellLimit}));
  else rawRows=csvRows(decodeCsv(bytes));
  return {fileName,...prepareRows(rawRows),...(sheetName?{sheetName}:{})};
}
