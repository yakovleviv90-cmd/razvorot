import {activeTemplates,validPreset} from './catalog-items.mjs';
import {calculate,defaultValues} from './templates.mjs';
import {applyArtworkFields,artworkVersion,composeArtwork,defaultArtwork,validateArtwork} from './artwork.mjs';
import {defaultLeading} from './artwork-leading.mjs';
import {artworkFont} from './artwork-fonts.mjs';
import {coffeeDesigns,coffeeSample,coffeeTemplate,chooseCoffeeDesign} from './coffee-design.mjs';
import {importGraphic,importLogo} from './supplier-svg.mjs';

const field=(key,label,placeholder,required=false)=>({key,label,placeholder,required});
const title=example=>field('title','Название',example,true);
const type=example=>field('productType','Вид продукта',example);
const mass=example=>field('netWeight','Масса нетто',example,true);

export const guidedProducts=[
  {id:coffeeTemplate,name:'Кофейный пакет',detail:'Пакет с плоским дном',
    fields:[title('Эфиопия Гуджи'),mass('250 г'),type('Кофе в зёрнах'),
      field('roast','Обжарка','Средняя'),field('origin','Происхождение','Эфиопия, регион Гуджи')],
    variants:coffeeDesigns,example:coffeeSample},
  {id:'gost-9142-a',name:'Гофрокороб',detail:'Короб с четырьмя клапанами',
    fields:[title('Утренний маршрут'),field('description','Описание','Зёрна средней обжарки'),
      field('sku','Артикул','000413'),field('quantity','Количество','24 шт.')],
    variants:[
      {id:'cover-contour',name:'Рисунок через грани',hint:'Крупная графика продолжается на боках',studio:'contour',palette:'ember'},
      {id:'info',name:'Складская отметка',hint:'Название и место для маркировки',studio:'warehouse',palette:'store'},
      {id:'cover-wrap',name:'Крупная полоса',hint:'Цвет объединяет стенки короба',studio:'',palette:'pine'},
    ],example:{title:'Утренний маршрут',description:'Кофе в зёрнах',sku:'0042',quantity:'24 шт.'}},
  {id:'label-cylinder',name:'Круговая этикетка',detail:'Для банки и другой круглой тары',
    fields:[title('Северная черника'),mass('220 г'),type('Ягодный джем'),field('origin','Происхождение','Карелия')],
    variants:[
      {id:'framed',name:'Название в рамке',hint:'Название и чистая цветная рамка',studio:'retail',palette:'plum'},
      {id:'emblem',name:'Крупный знак',hint:'Знак над названием',studio:'',palette:'marine'},
      {id:'repeat',name:'Название и рисунок',hint:'Рисунок продолжается вокруг банки',studio:'gift',palette:'warm'},
    ],example:{title:'Северная черника',productType:'Ягодный джем',netWeight:'220 г',origin:'Карелия'}},
];
export const guidedProduct=id=>guidedProducts.find(product=>product.id===id);

function activePalette(state,product) {
  const current=product.variants.find(item=>item.id===state.preset);
  return state.guidePalette===state.style||current&&state.style!==current.palette ? state.style : '';
}

export function workflowPalette(document) {
  const product=guidedProduct(document.id);
  return product ? activePalette(document.design,product) : '';
}

function withChoice(state, product, choice, palette) {
  const guidePalette=palette??activePalette(state,product), style=guidePalette||choice.palette;
  const keepsChoice=state.preset===choice.id;
  const result=keepsChoice ? {...state,style} : product.id===coffeeTemplate
    ? chooseCoffeeDesign(state,choice.id,style)
    : {...state,preset:choice.id,studio:choice.studio,style};
  return {...result,guidePalette};
}

export function newProductDocument(id, from) {
  const product=guidedProduct(id),item=activeTemplates.get(id);
  if (!product||!item) throw new Error('Для этой конструкции доступен профессиональный редактор.');
  const design=withChoice(defaultArtwork(),product,product.variants[0],'');
  design.showTech=false;
  design.leading={...defaultLeading};
  if (from?.design) {
    const source=from.design;
    const keys=new Set([...product.fields.map(field=>field.key),'barcode','qr','manufacturer','details']);
    const content=Object.fromEntries(Object.entries(source.content).filter(([key])=>keys.has(key)&&!source.demoFields?.[key]));
    applyArtworkFields(design,content,{barcodeType:source.barcodeType});
    for (const [key] of Object.entries(content)) design.enabled[key]=source.enabled[key]!==false;
    design.logos=source.logos.filter(logo=>!logo.demo).map(({target,...logo})=>logo);
    design.printColor.inks=structuredClone(source.printColor.inks);
  }
  return {kind:'razvorot-artwork',version:artworkVersion,templateVersion:artworkVersion,id,values:defaultValues(item),design};
}

export function productExample(id) {
  const document=newProductDocument(id);
  applyArtworkFields(document.design,guidedProduct(id).example,{demo:true});
  return document;
}

export async function workflowOptions(document,{palette}={}) {
  const product=guidedProduct(document.id), preset=validPreset(document);
  if(!product||!preset)throw new Error('Уточни изделие и его размеры.');
  const design=validateArtwork(document.design,document.id);
  const geometry=calculate(activeTemplates.get(document.id),preset.values);
  const logos=design.logos.map(logo=>({...importLogo(logo.xml),name:logo.name,on:logo.on,turn:logo.turn,target:logo.target}));
  const graphics=design.graphics.map(image=>({...image,geometry:importGraphic(image.xml)}));
  return Promise.all(product.variants.map(async choice=>{
    const option=withChoice(design,product,choice,palette), header=await artworkFont(option.font);
    const body=option.bodyFont?await artworkFont(option.bodyFont):header;
    const composition=composeArtwork(document.id,preset.values,geometry,option,logos,{400:body[400],700:header[700]},graphics);
    return {choice,document:{...document,design:option},geometry,composition};
  }));
}
