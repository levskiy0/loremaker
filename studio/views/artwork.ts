import atlas from '../art/atlas.webp';
import sea from '../art/sea.webp';

// Decoded thumbnails are shared by every dense board. They are released with
// the page. The two sheets are fetched once the page is at rest, so the first
// portrait is there together with its record.
type Picture={image:CanvasImageSource,full:boolean};
const sheets=new Map<string,HTMLImageElement>();
const pictures=new Map<string,Picture>();
const waiting=new Map<string,Set<()=>void>>();
function load(key:string,url:string,ready:()=>void){
  const image=new Image();
  waiting.set(key,new Set([ready]));
  const done=()=>{const calls=waiting.get(key);waiting.delete(key);calls?.forEach(call=>call())};
  image.onload=done;
  image.onerror=done;
  image.src=url;
  return image;
}
if(typeof requestIdleCallback==='function')requestIdleCallback(()=>{for(const url of [atlas,sea])if(!sheets.has(url))sheets.set(url,load(url,url,()=>{}))});
export function artwork(art:unknown,ready:()=>void):Picture|undefined{
  const i=typeof art==='string'&&/^\d+$/.test(art)?+art:art;
  if(typeof i!=='number'||!Number.isInteger(i)||i<0||i>23)return;
  const known=pictures.get('art-'+i);
  if(known)return known;
  const url=i<8?atlas:sea,rows=i<8?2:4,cell=i<8?i:i-8;
  let sheet=sheets.get(url);
  if(!sheet){sheet=load(url,url,ready);sheets.set(url,sheet)}
  if(!sheet.complete){waiting.get(url)?.add(ready);return}
  if(!sheet.naturalWidth)return;
  const image=document.createElement('canvas');
  image.width=image.height=128;
  const w=sheet.naturalWidth/4,h=sheet.naturalHeight/rows;
  image.getContext('2d')?.drawImage(sheet,cell%4*w,Math.floor(cell/4)*h,w,h,0,0,128,128);
  const picture={image,full:true};
  pictures.set('art-'+i,picture);
  return picture;
}
// Only symbols from the bundled sprite exist, so an ID never becomes markup.
export function glyph(symbol:unknown,color:string,ready:()=>void):Picture|undefined{
  if(typeof symbol!=='string')return;
  const key=symbol+color,known=pictures.get(key);
  if(known){
    const image=known.image as HTMLImageElement;
    if(!image.complete)waiting.get(key)?.add(ready);
    return image.complete&&image.naturalWidth?known:undefined;
  }
  const source=document.getElementById('i-'+symbol);
  if(!(source instanceof SVGSymbolElement))return;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox',source.getAttribute('viewBox')??'0 0 24 24');
  for(const [name,value] of Object.entries({width:'96',height:'96',fill:'none',stroke:color,color,
    'stroke-width':'1.75','stroke-linecap':'round','stroke-linejoin':'round'}))svg.setAttribute(name,value);
  svg.append(...[...source.childNodes].map(node=>node.cloneNode(true)));
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
  const image=load(key,url,()=>{URL.revokeObjectURL(url);ready()});
  pictures.set(key,{image,full:false});
}
