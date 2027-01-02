import {useEffect,useRef,useState,type DragEvent} from 'react';
import {ImageOff,Images,Plus,Replace,Search,Trash2,Upload} from 'lucide-react';
import {Button,Combobox} from '../kit/Controls';
import {Confirmation} from '../kit/Overlays';
import {useSchema} from '../schema/controls';
import {newId} from '../pages/data';
import type {Asset,AssetItem} from '../pages/types';
import {settled,More,useKept,useRequest,useWindow,useWorkspace} from './data';
import {thumbnailsOf,useThumbnail,type Size} from './thumbnails';
import './assets.css';

const same=(a?:Asset,b?:Asset)=>!!a&&!!b&&a.id===b.id&&a.collection===b.collection;
export const imageTypes=['image/png','image/jpeg','image/webp','image/svg+xml'],largest=8*1024*1024;
export const reasons:Record<string,string>={
  ASSET_TOO_LARGE:'The image is too large. Use one up to 8 MB and 4096 pixels on a side.',
  ASSET_TYPE:'This is not a PNG, JPEG, WebP or SVG image.',
  ASSET_INVALID:'The image is damaged or contains scripts or outside links.',
  ASSET_REFERENCED:'The image is still used. Choose another one there first.',
  ACCESS_DENIED:'You have no access to change images.'
};
export const reasonOf=(error:unknown)=>reasons[Object.keys(reasons).find(code=>String(error).includes(code))??'']??'The image was not saved. Try again.';
export async function encode(file:File){
  if(file.size>largest)throw Error('ASSET_TOO_LARGE');
  const bytes=new Uint8Array(await file.arrayBuffer());
  let text='';
  for(let i=0;i<bytes.length;i+=0x8000)text+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return btoa(text);
}

// An image of the project. It loads only when it comes into view.
export function AssetImage({asset,size=64,fallback}:{asset:Asset,size?:Size,fallback?:React.ReactNode}){
  const {client,project}=useSchema();
  const node=useRef<HTMLSpanElement>(null);
  const [visible,show]=useState(typeof IntersectionObserver==='undefined');
  useEffect(()=>{
    if(visible||!node.current)return;
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))show(true)},{rootMargin:'200px'});
    observer.observe(node.current);
    return ()=>observer.disconnect();
  },[visible]);
  const {state,url}=useThumbnail(client?thumbnailsOf(client,project):undefined,asset,size,visible);
  return <span ref={node} className="la-image" data-state={state}>{url?<img src={url} alt="" draggable={false}/>:state==='missing'?fallback??<ImageOff size={18}/>:null}</span>;
}

// One set of images for the whole project: records, categories and boards.
export function AssetPicker({value,onChange}:{value?:Asset,onChange:(asset?:Asset)=>void}){
  const {client,project,editable}=useSchema(),{asset}=useWorkspace();
  const [text,setText]=useState(''),[collection,setCollection]=useState('');
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[over,setOver]=useState(false);
  const [naming,setNaming]=useState<string>(),[removing,setRemoving]=useState<AssetItem>();
  const files=useRef<HTMLInputElement>(null),replacing=useRef<AssetItem>(undefined);
  const list=useWindow({type:'assets',text:text.trim()||undefined,collection:collection||undefined,limit:60} as const);
  const data=useKept(list.data,project,list.error);
  const picked=data?.items.find(item=>same(item.asset,value));
  const usage=useRequest(picked?{type:'assetUsages',asset:picked.asset}:undefined);
  async function change(label:string,run:()=>Promise<void>){
    setBusy(label);setError('');
    try{await run()}catch(problem){setError(reasonOf(problem))}
    finally{setBusy('')}
  }
  const upload=(added:File[])=>change('Adding…',async()=>{
    const target=replacing.current;
    replacing.current=undefined;
    let last:Asset|undefined,failed='';
    // One bad file never stops the others.
    let place=target?.asset.collection??(collection||data?.collections[0]?.id),name:string|undefined;
    if(naming?.trim()){place=newId('images');name=naming.trim()}
    // A picture can come before the list does. A second set of the same name would keep the same bytes twice.
    if(!place&&!data)place=(await settled(()=>client!.query({type:'assets',limit:1}))).collections[0]?.id;
    if(!place){place=newId('images');name='Images'}
    for(const file of added.slice(0,target?1:20)){
      try{
        const data=await encode(file),result=await settled(()=>asset({action:'import',collection:place,collectionName:name,name:file.name,data,assetId:target?.asset.id}));
        if(result.asset){last=result.asset;thumbnailsOf(client!,project).forget(result.asset)}
      }catch(problem){failed=(added.length>1?file.name+': ':'')+reasonOf(problem)}
    }
    if(last){setText('');if(name){setCollection(place);setNaming(undefined)}if(!target)onChange(last)}
    if(failed)setError(failed);
  });
  const remove=(item:AssetItem)=>change('Deleting…',async()=>{
    const result=await settled(()=>asset({action:'delete',collection:item.asset.collection,id:item.asset.id}));
    if(result.blocking?.length)throw Error(result.blocking[0].code);
    thumbnailsOf(client!,project).forget(item.asset);
  });
  const drop=(event:DragEvent)=>{
    event.preventDefault();setOver(false);
    const added=[...event.dataTransfer.files];
    if(added.length&&editable)void upload(added);
  };
  const ask=(item?:AssetItem)=>{replacing.current=item;files.current?.click()};
  return <div className="la-assets" data-over={over||undefined} aria-busy={!!busy||undefined}
    onDragOver={event=>{if(event.dataTransfer.types.includes('Files')){event.preventDefault();setOver(true)}}} onDragLeave={()=>setOver(false)} onDrop={drop}
    onPaste={event=>{const added=[...event.clipboardData.files];if(added.length&&editable){event.preventDefault();void upload(added)}}}>
    <div className="la-assetbar">
      <label className="lr-search"><Search size={15}/><input type="search" aria-label="Search images" placeholder="Search images" value={text} onChange={event=>setText(event.target.value)}/></label>
      {!!data&&data.collections.length>1&&<Combobox label="Image collection" value={collection} options={[{id:'',name:'All collections'},...data.collections.map(item=>({id:item.id,name:item.name??'Untitled'}))]} onChange={setCollection}/>}
    </div>
    <input ref={files} type="file" hidden aria-label="Image files" multiple accept={imageTypes.join(',')} onChange={event=>{
      const added=[...event.target.files??[]];
      event.target.value='';
      if(added.length)void upload(added);
    }}/>
    <div className="la-assetgrid" role="listbox" aria-label="Images">
      {editable&&<button type="button" className="la-add" disabled={!!busy} onClick={()=>ask()}><Upload size={18}/>{busy||'Upload'}</button>}
      {data?.items.map(item=><button type="button" role="option" key={item.asset.collection+'/'+item.asset.id} title={item.name} aria-label={item.name}
        aria-selected={same(item.asset,value)} onClick={()=>onChange(same(item.asset,value)?undefined:item.asset)}><AssetImage asset={item.asset} size={128}/></button>)}
    </div>
    {data&&!data.items.length&&<p className="la-none"><Images size={16}/>{text?'No image has this name.':editable?'Drop pictures here, paste one, or press Upload.':'No images yet.'}</p>}
    <More previous={list.previous} next={list.next} label="images"/>
    {error&&<p role="alert" className="lk-error">{error}</p>}
    {picked&&<div className="la-picked"><div><strong title={picked.name}>{picked.name}</strong>
      <small>{[picked.width&&picked.width+' × '+picked.height,usage?.data&&'Used in '+usage.data.total+(usage.data.total===1?' place':' places')].filter(Boolean).join(' · ')}</small></div>
      {editable&&<><Button variant="icon" aria-label={'Replace '+picked.name} title="Replace the file everywhere" disabled={!!busy} onClick={()=>ask(picked)}><Replace size={15}/></Button>
        <Button variant="icon" aria-label={'Delete '+picked.name} title="Delete from the project" disabled={!!busy} onClick={()=>setRemoving(picked)}><Trash2 size={15}/></Button></>}</div>}
    {editable&&(naming===undefined?<Button className="la-newset" onClick={()=>setNaming('')}><Plus size={14}/>New collection</Button>:
      <div className="la-assetbar"><input className="lk-input" autoFocus aria-label="Collection name" placeholder="Collection name" value={naming} onChange={event=>setNaming(event.target.value)}
        onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();setNaming(undefined)}if(event.key==='Enter'){event.preventDefault();if(naming.trim())ask()}}}/>
        <Button variant="secondary" disabled={!naming.trim()||!!busy} onClick={()=>ask()}>Add images</Button></div>)}
    {removing&&<Confirmation title="Delete this image?" action="Delete image" onCancel={()=>setRemoving(undefined)} onConfirm={()=>{
      const item=removing;
      setRemoving(undefined);
      void remove(item);
    }}><p>{removing.name} is removed from the project files. This cannot be undone.</p></Confirmation>}
  </div>;
}
