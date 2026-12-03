const utf8=new TextDecoder('utf-8',{fatal:true});
const xmlPartLimit=8*1024*1024;
const expandedLimit=16*1024*1024;
const invalidArchive=()=>new TypeError('Не удалось прочитать книгу XLSX. Сохраните её заново в Excel.');
const badXml=()=>new TypeError('Не удалось прочитать структуру XLSX. Сохраните её заново в Excel.');

const crcTable=Uint32Array.from({length:256},(_,value)=>{
  for(let bit=0;bit<8;bit++) value=value&1 ? 0xedb88320^(value>>>1) : value>>>1;
  return value;
});
function crc32(bytes) {
  let crc=0xffffffff;
  for(const byte of bytes) crc=crcTable[(crc^byte)&255]^(crc>>>8);
  return (crc^0xffffffff)>>>0;
}

function archiveEntries(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true);
  let eocd=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--) {
    if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length) { eocd=i; break; }
  }
  if(eocd<0||u16(eocd+4)||u16(eocd+6)||u16(eocd+8)!==u16(eocd+10)) throw invalidArchive();
  const count=u16(eocd+10), directoryStart=u32(eocd+16);
  if(!count||count>1024||directoryStart+u32(eocd+12)!==eocd) throw invalidArchive();
  let at=directoryStart;
  const entries=new Map();
  for(let n=0;n<count;n++) {
    if(at+46>eocd||u32(at)!==0x02014b50||u16(at+34)) throw invalidArchive();
    const flags=u16(at+8), method=u16(at+10), crc=u32(at+16);
    const compressed=u32(at+20), expanded=u32(at+24), fileOffset=u32(at+42);
    const nameLen=u16(at+28), nameStart=at+46;
    const end=nameStart+nameLen+u16(at+30)+u16(at+32);
    if(!nameLen||end>eocd||fileOffset+30>directoryStart) throw invalidArchive();
    let path;
    try { path=utf8.decode(bytes.subarray(nameStart,nameStart+nameLen)); }
    catch { throw invalidArchive(); }
    if(entries.has(path)) throw invalidArchive();
    entries.set(path,{flags,method,crc,compressed,expanded,fileOffset,nameStart,nameLen});
    at=end;
  }
  if(at!==eocd) throw invalidArchive();

  let total=0;
  async function get(path) {
    const entry=entries.get(path);
    if (!entry) throw badXml();
    const {flags,method,crc,compressed,expanded,fileOffset,nameStart,nameLen}=entry;
    if (flags&0x2041||method!==0&&method!==8) throw new TypeError('Для импорта нужна обычная книга XLSX без пароля и шифрования.');
    if (expanded>xmlPartLimit||total+expanded>expandedLimit) throw new RangeError('После распаковки книга XLSX превышает допустимый размер.');
    if(u32(fileOffset)!==0x04034b50||u16(fileOffset+6)!==flags||u16(fileOffset+8)!==method||u16(fileOffset+26)!==nameLen) throw invalidArchive();
    const dataStart=fileOffset+30+nameLen+u16(fileOffset+28);
    if(dataStart+compressed>directoryStart||!bytes.subarray(nameStart,nameStart+nameLen).every((byte,i)=>bytes[fileOffset+30+i]===byte)) throw invalidArchive();
    const packed=bytes.subarray(dataStart,dataStart+compressed);
    let unpacked;
    if (method===0) unpacked=packed;
    else {
      let inflate;
      try { inflate=new DecompressionStream('deflate-raw'); }
      catch { throw new TypeError('Этот браузер не читает сжатый XLSX. Обновите браузер или откройте CSV.'); }
      const reader=new Blob([packed]).stream().pipeThrough(inflate).getReader();
      unpacked=new Uint8Array(expanded);
      let offset=0;
      try {
        for (;;) {
          const {done,value}=await reader.read();
          if (done) break;
          if(offset+value.length>expanded) {
            await reader.cancel();
            throw invalidArchive();
          }
          unpacked.set(value,offset);
          offset+=value.length;
        }
      } catch { throw invalidArchive(); }
      finally { reader.releaseLock(); }
      if(offset!==expanded) throw invalidArchive();
    }
    if(unpacked.length!==expanded||crc32(unpacked)!==crc) throw invalidArchive();
    total+=expanded;
    return unpacked;
  }
  return {has:path=>entries.has(path),get};
}

function one(element,name) { return [...element.children].find(child=>child.localName===name); }
function children(element,name) { return element?[...element.children].filter(child=>child.localName===name):[]; }
function parseXml(bytes,root) {
  let markup;
  try { markup=utf8.decode(bytes); } catch { throw badXml(); }
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(markup)) throw badXml();
  const parsed=new DOMParser().parseFromString(markup,'application/xml');
  if (parsed.documentElement?.localName!==root||parsed.getElementsByTagNameNS('*','parsererror').length) throw badXml();
  return parsed.documentElement;
}

function relationshipType(rel,type) {
  return rel.getAttribute('Type')?.endsWith('/'+type);
}

function internalTarget(relationship,fromPath='') {
  if (!relationship||relationship.getAttribute('TargetMode')?.toLowerCase()==='external') return undefined;
  let target;
  try { target=decodeURIComponent(relationship.getAttribute('Target')??''); }
  catch { throw badXml(); }
  if(!target||target.startsWith('//')||/[:\\?#\0]/.test(target)) throw badXml();
  const path=target.startsWith('/')?[]:fromPath.split('/').slice(0,-1);
  for(const part of target.split('/')) {
    if(!part||part==='.') continue;
    if(part==='..') {
      if(!path.length) throw badXml();
      path.pop();
    } else path.push(part);
  }
  return path.join('/');
}

function relationshipFile(path) {
  const entries=path.split('/');
  const file=entries.pop();
  return [...entries,'_rels',file+'.rels'].join('/');
}

function readString(node) {
  return [...(node?.children??[])].map(item=>item.localName==='t'?item.textContent:
    item.localName==='r'?one(item,'t')?.textContent??'':'').join('');
}

function zeroFormats(styles) {
  const custom=new Map(children(one(styles,'numFmts'),'numFmt').map(fmt=>[fmt.getAttribute('numFmtId'),fmt.getAttribute('formatCode')]));
  return children(one(styles,'cellXfs'),'xf').map(style=>{
    const format=custom.get(style.getAttribute('numFmtId'));
    return /^0{1,80}$/.test(format??'')?format.length:0;
  });
}

function columnFromRef(reference) {
  const match=/^([A-Z]{1,3})[1-9]\d{0,6}$/.exec(reference);
  if(!match) throw badXml();
  return [...match[1]].reduce((column,letter)=>column*26+letter.charCodeAt(0)-64,0)-1;
}

function readCell(cell,strings,formats) {
  if(one(cell,'f')) return {issue:'Ячейка содержит формулу. Вставьте в неё готовое значение.'};
  const type=cell.getAttribute('t'), value=one(cell,'v')?.textContent??'';
  if(type==='inlineStr') return {value:readString(one(cell,'is'))};
  if(type==='s') {
    const index=/^\d+$/.test(value)?Number(value):-1;
    return index>=0&&index<strings.length?{value:strings[index]}:{issue:'Не удалось прочитать текст ячейки.'};
  }
  if(type==='e') return {issue:'В книге Excel в этой ячейке сохранена ошибка.'};
  if(type==='b') return {value:value==='1'?'1':value==='0'?'0':''};
  const mask=formats[Number(cell.getAttribute('s')??0)]??0;
  return {value:mask&&/^\d+$/.test(value)?value.padStart(mask,'0'):value};
}

export async function readXlsxRows(bytes,{rowLimit,columnLimit,cellLimit}) {
  const archive=archiveEntries(bytes);
  const folder=archive.has('_rels/.rels')?children(parseXml(await archive.get('_rels/.rels'),'Relationships'),'Relationship'):[];
  const workbook=internalTarget(folder.find(rel=>relationshipType(rel,'officeDocument')))??'xl/workbook.xml';
  const book=parseXml(await archive.get(workbook),'workbook');
  const rels=children(parseXml(await archive.get(relationshipFile(workbook)),'Relationships'),'Relationship');
  const byId=new Map(rels.map(rel=>[rel.getAttribute('Id'),rel]));
  const sheets=children(one(book,'sheets'),'sheet').map(sheet=>{
    const id=[...sheet.attributes].find(attribute=>attribute.localName==='id')?.value;
    return {sheet,rel:byId.get(id)};
  });
  const selected=sheets.find(({sheet,rel})=>(sheet.getAttribute('state')??'visible')==='visible'&&rel&&
    relationshipType(rel,'worksheet')&&rel.getAttribute('TargetMode')?.toLowerCase()!=='external');
  const worksheetPath=internalTarget(selected?.rel,workbook);
  if(!worksheetPath) throw new TypeError('В книге нет видимого листа с товарными строками.');
  const worksheet=parseXml(await archive.get(worksheetPath),'worksheet');
  const stringPath=internalTarget(rels.find(rel=>relationshipType(rel,'sharedStrings')),workbook);
  const stylePath=internalTarget(rels.find(rel=>relationshipType(rel,'styles')),workbook);
  const strings=stringPath?children(parseXml(await archive.get(stringPath),'sst'),'si').map(readString):[];
  const formats=stylePath?zeroFormats(parseXml(await archive.get(stylePath),'styleSheet')):[];
  const rows=[];
  let lastLine=0;
  for(const row of children(one(worksheet,'sheetData'),'row')) {
    const line=Number(row.getAttribute('r')??lastLine+1);
    if(!Number.isSafeInteger(line)||line<=lastLine||line>1048576) throw badXml();
    lastLine=line;
    const cells=[],issues=[];
    let nextColumn=0;
    for(const cell of children(row,'c')) {
      const col=cell.hasAttribute('r')?columnFromRef(cell.getAttribute('r')):nextColumn;
      if(col<nextColumn) throw badXml();
      nextColumn=col+1;
      const item=readCell(cell,strings,formats);
      if(!item.issue&&!item.value) continue;
      if(col>=columnLimit) {
        if(!issues.some(issue=>issue.column===null)) issues.push({column:null,message:'В таблице допустимо до '+columnLimit+' заполненных столбцов.'});
        continue;
      }
      if(item.issue) issues.push({column:col,message:item.issue});
      else if(item.value.length>cellLimit) issues.push({column:col,message:'Ячейка длиннее '+cellLimit+' знаков.'});
      else cells[col]=item.value;
    }
    if(cells.some(value=>value.trim())||issues.length) rows.push({line,cells,issues});
    if(rows.length>rowLimit) throw new RangeError('В таблице слишком много товарных строк. Максимум 1000.');
  }
  return {sheetName:selected.sheet.getAttribute('name')??'',rows};
}
