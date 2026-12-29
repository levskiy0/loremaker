import {useState,type CSSProperties} from 'react';
import {Box,Shapes} from 'lucide-react';
import {Button} from '../kit/Controls';
import {ShapePicker,type ShapeChoice} from '../editor/Appearance';
import {IconPicker,SymbolIcon,type IconGroups} from '../editor/IconPicker';
import type {Face} from '../host';
import type {Asset} from '../pages/types';
import {AssetImage,AssetPicker} from './AssetPicker';
import type {Size} from './thumbnails';
import type {Entity} from './Drafts';

declare const __LORE_SYMBOLS__:IconGroups;
const groups=typeof __LORE_SYMBOLS__==='undefined'?{}:__LORE_SYMBOLS__;
const symbols=new Set(Object.values(groups).flat());
const names=['Tide key','Compass','Echo vial','Bell','Mara','North lock','Harbor','Salt house',
  'Admiral','Nera','Ivar','Red mask','Lighthouse','North Star','Island','Temple',
  'Shell','Charter','Saber','Clock','Wave','Order of the Sun','Storm','Ravens'];
const colors=['#81d7b6','#89c6f2','#efb467','#bea6f7','#ed9dbb','#70cabb'];
export function tint(category='',color?:string) {
  let hash=0;
  for(const c of category)hash=(hash*31+c.charCodeAt(0))>>>0;
  return color??colors[hash%colors.length];
}
export const hasPicture=(face?:{art?:unknown,symbol?:unknown,asset?:Asset})=>!!face&&(!!face.asset||typeof face.symbol==='string'&&symbols.has(face.symbol)||
  face.art!==undefined&&face.art!==''&&+(face.art as number)>=0&&+(face.art as number)<24);
export function Picture({art,symbol,asset,size}:{art?:unknown,symbol?:unknown,asset?:unknown,size?:Size}){
  if(asset)return <AssetImage asset={asset as Asset} size={size} fallback={<Picture art={art} symbol={symbol}/>}/>;
  const i=typeof art==='string'&&/^\d+$/.test(art)?+art:art;
  return typeof symbol==='string'&&symbols.has(symbol)?<SymbolIcon id={symbol}/>:
    typeof i==='number'&&Number.isInteger(i)&&i>=0&&i<24?<span className={'portrait'+(i<8?'':' more')} style={{
      '--x':i%4*100/3+'%','--y':(i<8?Math.floor(i/4)*100:Math.floor((i-8)/4)*100/3)+'%'
    } as CSSProperties}/>:<Box size={21}/>;
}
export function Glyph({face,doc,size}:{size?:Size,face?:Face,doc?:Partial<Entity>}){
  // The face already falls back to the category's symbol.
  const own=doc&&(doc.art!==undefined||doc.symbol!==undefined||doc.asset!==undefined)?doc:undefined;
  return <span className="li-glyph" style={{'--li-color':tint(face?.category,face?.color)} as CSSProperties}>
    <Picture art={own?own.art:face?.art} symbol={own?own.symbol:face?.symbol} asset={own?own.asset:face?.asset} size={size}/>
  </span>;
}
export type PictureChoice={art?:number,symbol?:string,asset?:Asset};
// Project images, bundled icons and, for records, the bundled art.
export function PictureTabs({value,change,art}:{value:{art?:unknown,symbol?:unknown,asset?:unknown},change:(next:PictureChoice)=>void,art?:boolean}){
  const [tab,open]=useState(value.symbol?'Icons':art&&value.art!==undefined?'Art':'Images');
  const pick=(next:PictureChoice)=>change({art:undefined,symbol:undefined,asset:undefined,...next});
  return <><div className="ln-tabs" role="group" aria-label="Picture source">
      {['Images','Icons',...art?['Art']:[]].map(name=><Button key={name} aria-pressed={tab===name} onClick={()=>open(name)}>{name}</Button>)}
    </div>
    {tab==='Icons'?<IconPicker groups={groups} value={typeof value.symbol==='string'?value.symbol:''} onChange={symbol=>pick({symbol})}/>:
      tab==='Images'?<AssetPicker value={value.asset as Asset|undefined} onChange={asset=>pick({asset})}/>:
      <div className="ln-gallery">{names.map((name,i)=><button type="button" aria-label={name} title={name} key={i}
        aria-pressed={String(i)===String(value.art)} onClick={()=>pick({art:i})}><Picture art={i}/></button>)}</div>}</>;
}
export function PicturePicker({face,doc,change,shape}:{
  face?:Face,doc:Entity,change:(patch:Partial<Entity>)=>void,shape?:ShapeChoice
}){
  return <div className="ln-picker">
    <div className="ln-preview">
      <div data-shape={shape??face?.shape??'circle'} style={{'--tint':tint(face?.category,face?.color)} as CSSProperties}>
        <Picture {...hasPicture(doc as {asset?:Asset})?doc:face} size={256}/>
      </div>
      <div><strong>{doc.name||'New entity'}</strong>
        <Button onClick={()=>change({symbol:undefined,art:undefined,asset:undefined})}>Remove image</Button>
      </div>
    </div>
    <PictureTabs art value={doc} change={change}/>
    {face&&<div className="ln-category">
      <h3><Shapes size={16}/> Category shape</h3>
      <p>Applies to {face.categoryName} and its inheriting subcategories.</p>
      <ShapePicker value={shape??face.ownShape??''} parent={face.parentShape} onChange={categoryShape=>change({categoryShape})}/>
    </div>}
  </div>;
}
