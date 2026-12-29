import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Box, Check, Circle, CornerLeftUp, Diamond, Hexagon, ImagePlus, Shapes, Square, Upload, X } from 'lucide-react';
import { Button } from '../kit/Controls';
import { Drawer } from '../kit/Overlays';
import './appearance.css';

const shapes = {circle:Circle, square:Square, diamond:Diamond, hexagon:Hexagon};
export type Shape = keyof typeof shapes;
export type ShapeChoice = Shape|'';
const title=(key:string)=>key.charAt(0).toUpperCase()+key.slice(1);
export function ShapePicker({value, parent, onChange}:{
  value:ShapeChoice, parent?:Shape, onChange:(shape:ShapeChoice)=>void
}) {
  return <div className="ln-shapes" role="group" aria-label="Node shape">
    {parent && <button type="button" aria-pressed={!value} onClick={()=>onChange('')}
      title={'Inherit '+parent+' from parent'}><CornerLeftUp size={18}/>Inherit</button>}
    {(Object.keys(shapes) as Shape[]).map(key=>{
      const Icon=shapes[key];
      return <button type="button" key={key} aria-pressed={key===(value||(!parent&&'circle'))}
        onClick={()=>onChange(key)}><Icon size={19}/>{title(key)}</button>;
    })}
  </div>;
}

type ImageAsset={id:string, name:string, webp:string};
export type Library={images:ImageAsset[], symbols:string[]};
export type Selection={art:string, image:string, symbol:string, upload?:ImageAsset};
const blank:Selection={art:'',image:'',symbol:''};
const names=['Tide key','Compass','Echo vial','Bell','Mara','North lock','Harbor','Salt house',
  'Admiral','Nera','Ivar','Red mask','Lighthouse','North Star','Island','Temple',
  'Shell','Charter','Saber','Clock','Wave','Order of the Sun','Storm','Ravens'];
const sets={Art:names.map((_,i)=>i),People:[4,8,9,10,11],Items:[0,1,2,3,13,16,17,18,19],Places:[5,6,12,14,15]};
function Thumb({asset}:{asset:ImageAsset}){
  const ref=useRef<HTMLImageElement>(null);
  useEffect(()=>{
    const bytes=Uint8Array.from(atob(asset.webp),c=>c.charCodeAt(0));
    const url=URL.createObjectURL(new Blob([bytes],{type:'image/webp'}));
    ref.current!.src=url;
    return ()=>URL.revokeObjectURL(url);
  },[asset]);
  return <img ref={ref} alt=""/>;
}
function Art({id}:{id:number}){
  return <span className={'portrait'+(id<8?'':' more')} style={{
    '--x':id%4*100/3+'%', '--y':(id<8?Math.floor(id/4)*100:Math.floor((id-8)/4)*100/3)+'%'
  } as CSSProperties}/>;
}
function SymbolIcon({id}:{id:string}){
  return <svg className="icon" aria-hidden="true"><use href={'#i-'+id}/></svg>;
}
// Inspect encoded dimensions before asking the browser to allocate the bitmap.
function imageSize(bytes:Uint8Array):[number,number]{
  const view=new DataView(bytes.buffer);
  const prefix=String.fromCharCode(...bytes.subarray(0,16));
  if(bytes.length>=24&&prefix.startsWith('\x89PNG\r\n\x1a\n')&&prefix.slice(12)==='IHDR')
    return [view.getUint32(16),view.getUint32(20)];
  if(bytes.length>=30&&prefix.startsWith('RIFF')&&prefix.slice(8,12)==='WEBP'){
    switch(prefix.slice(12)){
      case 'VP8X':return [1+(view.getUint32(24,true)&0xffffff),1+(view.getUint32(26,true)>>>8)];
      case 'VP8L':return [1+(view.getUint32(21,true)&16383),1+((view.getUint32(21,true)>>>14)&16383)];
      case 'VP8 ':return [view.getUint16(26,true)&16383,view.getUint16(28,true)&16383];
    }
  }
  if(prefix.startsWith('\xff\xd8')){
    let offset=2;
    while(offset+9<=bytes.length&&bytes[offset]===255){
      const marker=bytes[offset+1];
      if(marker===255){offset++;continue}
      if(marker===0xda||marker===0xd9)break;
      const length=view.getUint16(offset+2);
      if(length<2||offset+2+length>bytes.length)break;
      if(length>=8&&[0xc0,0xc1,0xc2].includes(marker))
        return [view.getUint16(offset+7),view.getUint16(offset+5)];
      offset+=2+length;
    }
  }
  throw Error('Choose a PNG, JPEG or WebP image.');
}
async function thumbnail(file:File):Promise<ImageAsset>{
  if(file.size>10*1024*1024)throw Error('Choose an image smaller than 10 MB.');
  const [width,height]=imageSize(new Uint8Array(await file.arrayBuffer()));
  if(!width||!height||width*height>40000000)throw Error('Choose a smaller image (up to 40 megapixels).');
  const source=await createImageBitmap(file).catch(()=>{throw Error('Cannot read this image. Choose a different file.')});
  try{
    if(source.width*source.height>40000000)throw Error('Choose a smaller image (up to 40 megapixels).');
    const size=Math.min(source.width,source.height);
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=256;
    const ctx=canvas.getContext('2d')!;
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(source,(source.width-size)/2,(source.height-size)/2,size,size,0,0,256,256);
    const result=canvas.toDataURL('image/webp',.86);
    if(!result.startsWith('data:image/webp;base64,')||result.length>98327)throw Error('Unable to create a WebP thumbnail.');
    const name=file.name.replace(/\.[^.]+$/,'').trim().slice(0,100).replace(/[\ud800-\udbff]$/,'');
    return {name:name||'Image',id:'',webp:result.split(',')[1]};
  }finally{source.close()}
}
export function ImagePicker({library, value, onChange, onBusy, shape, color, name}:{
  library:Library, value:Selection, onChange:(next:Selection)=>void, onBusy:(busy:boolean)=>void,
  shape:Shape, color?:string, name:string
}){
  const [tab,select]=useState<keyof typeof sets|'Icons'|'Project'>('Art');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const input=useRef<HTMLInputElement>(null);
  const token=useRef(0);
  const {images,symbols}=library;
  const asset=value.upload||images.find(img=>img.id===value.image);
  const hasArt=value.art!==''&&+value.art<24;
  const chosen=asset||hasArt||value.symbol||value.art;
  useEffect(()=>()=>{token.current++},[]);
  function choose(next:Partial<Selection>){
    token.current++;setError('');setBusy(false);onBusy(false);onChange({...blank,...next});
  }
  async function upload(file?:File){
    if(!file)return;
    const current=++token.current;
    setBusy(true);onBusy(true);setError('');
    try{
      const upload=await thumbnail(file);
      if(current!==token.current)return;
      const existing=images.find(img=>img.webp===upload.webp);
      choose(existing?{image:existing.id}:{upload});
    }catch(e){
      if(current===token.current){
        setBusy(false);onBusy(false);setError(e instanceof Error?e.message:'Could not read this image.');
      }
    }
  }
  const tabs=[...Object.keys(sets),'Icons',...(images.length?['Project']:[])] as (typeof tab)[];
  return <div className="ln-picker" onDragOver={event=>event.preventDefault()}
    onDrop={event=>{event.preventDefault();upload(event.dataTransfer.files[0])}}>
    <div className="ln-preview">
      <div data-shape={shape} style={{'--tint':color} as CSSProperties}>
        {asset?<Thumb asset={asset}/>:hasArt?<Art id={+value.art}/>:value.symbol?<SymbolIcon id={value.symbol}/>:<Box/>}
      </div>
      <div><strong>{name||'New entity'}</strong>
        <span>{busy?'Preparing image…':asset?.name||(hasArt?names[+value.art]:title(value.symbol)||'Default icon')}</span>
        <div className="ln-actions">
          <input ref={input} type="file" hidden aria-label="Choose image file" accept="image/png,image/jpeg,image/webp"
            onChange={e=>{upload(e.target.files?.[0]);e.target.value=''}}/>
          <Button variant="secondary" onClick={()=>input.current?.click()}><Upload size={15}/>Upload image</Button>
          {chosen&&<Button onClick={()=>choose({})}><X size={15}/>Remove</Button>}
        </div>
      </div>
    </div>
    {error&&<div className="lk-error" role="alert">{error}</div>}
    <div className="ln-note">Drop a PNG, JPEG or WebP here · Up to 10 MB</div>
    <div className="ln-tabs" role="group" aria-label="Image library">
      {tabs.map(key=><button type="button" key={key} aria-pressed={tab===key} onClick={()=>select(key)}>{key}</button>)}
    </div>
    <div className="ln-gallery">
      {tab==='Project'?images.map(img=><button key={img.id} type="button" title={img.name} aria-label={img.name}
        onClick={()=>choose({image:img.id})} aria-pressed={value.image===img.id}><Thumb asset={img}/></button>):
      tab==='Icons'?symbols.map(symbol=><button key={symbol} type="button" title={title(symbol)} aria-label={title(symbol)}
        onClick={()=>choose({symbol})} aria-pressed={value.symbol===symbol}><SymbolIcon id={symbol}/></button>):
      sets[tab].map(id=><button key={id} type="button" title={names[id]} aria-label={names[id]} aria-pressed={value.art===String(id)}
        onClick={()=>choose({art:String(id)})}><Art id={id}/>{value.art===String(id)&&<Check size={15}/>}</button>)}
    </div>
  </div>;
}

export type AppearanceProps={
  name:string, initial:Selection, library:Library, category:string, shape:ShapeChoice, parent?:Shape, color:string,
  onClose:()=>void, onSave:(picture:Selection,shape:ShapeChoice)=>void
};
export function Appearance({name,initial,library,category,shape,parent,color,onClose,onSave}:AppearanceProps){
  const [value,setValue]=useState(initial);
  const [choice,setChoice]=useState(shape);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const dirty=choice!==shape||JSON.stringify(initial)!==JSON.stringify(value);
  return <Drawer title="Node appearance" icon={ImagePlus} onClose={onClose} action="Save"
    dirty={dirty||busy} error={error} disabled={!dirty||busy} onSubmit={()=>{
      if(!dirty||busy)return;
      try{onSave(value,choice)}catch(e){setError(e instanceof Error?e.message:'Could not save changes.')}
    }}>
    <ImagePicker library={library} value={value} onBusy={setBusy} onChange={v=>{setError('');setValue(v)}}
      shape={choice||parent||'circle'} name={name} color={color}/>
    <div className="ln-category">
      <h3><Shapes size={17}/>Category shape</h3>
      <p>Applies to <strong>{category}</strong> and subcategories that inherit its shape.</p>
      <ShapePicker value={choice} parent={parent} onChange={v=>{setError('');setChoice(v)}}/>
    </div>
  </Drawer>;
}
