import {useEffect,useRef,useState,type DragEvent} from 'react';
import {Download,FileText,FolderOpen,ImageOff,ImagePlus,Paperclip,Replace,X} from 'lucide-react';
import * as Popover from '@radix-ui/react-popover';
import {Button} from '../kit/Controls';
import {Dialog} from '../kit/Overlays';
import {useSchema} from '../schema/controls';
import {newId} from '../pages/data';
import type {Asset,AssetItem} from '../pages/types';
import {AssetImage,AssetPicker,encode,imageTypes,reasonOf} from './AssetPicker';
import {thumbnailsOf} from './thumbnails';
import {settled,useKept,useRequest,useWindow,useWorkspace} from './data';
import './file.css';

export type FileType='image'|'file';
export const isFile=(type:string):type is FileType=>type==='image'||type==='file';
export function sizeOf(bytes?:number){
  if(bytes===undefined)return '';
  return bytes<1024?bytes+' B':bytes<1024*1024?Math.round(bytes/1024)+' KB':(bytes/1024/1024).toFixed(1).replace('.0','')+' MB';
}
const fileName=(item?:AssetItem)=>item&&!item.missing?item.name+(item.type==='file'&&item.extension&&item.extension!=='bin'?'.'+item.extension:''):'Missing file';

// The original is read only when someone asks to see or keep it.
export function useOriginal(asset:Asset|undefined,wanted:boolean){
  const {client}=useSchema(),[found,set]=useState<{url?:string,name?:string,missing?:boolean}>();
  useEffect(()=>{
    if(!wanted||!asset||!client)return;
    let url:string|undefined,left=false;
    settled(()=>client.query({type:'assetFile',asset})).then(file=>{
      if(left)return;
      if(file.state==='ready')url=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data!),c=>c.charCodeAt(0))],{type:file.type}));
      set({url,name:file.name,missing:!url});
    },()=>{if(!left)set({missing:true})});
    return ()=>{left=true;if(url)URL.revokeObjectURL(url);set(undefined)};
  },[wanted,asset?.collection,asset?.id,client]);
  return found;
}
function Viewer({asset,name,close}:{asset:Asset,name:string,close:()=>void}){
  const file=useOriginal(asset,true);
  return <Dialog title={name} open onOpenChange={open=>{if(!open)close()}}><div className="lf-viewer" aria-busy={!file||undefined}>
    {file?.url?<img src={file.url} alt={name}/>:file?.missing?<p><ImageOff size={18}/>The file is not in the project folder.</p>:null}</div></Dialog>;
}

// One picture or one file of a record: seen, opened, added, replaced and taken
// off in the same place. A picture is a preview, any other file is a line.
export function FileValue({label,type,value,change,small,required}:{label:string,type:FileType,value?:Asset,change?:(next?:Asset)=>void,small?:boolean,required?:boolean}){
  const {client,project}=useSchema(),{notice,asset}=useWorkspace(),latest=useRef(change);
  useEffect(()=>{latest.current=change});
  const input=useRef<HTMLInputElement>(null);
  const [busy,setBusy]=useState(false),[over,setOver]=useState(false),[choosing,choose]=useState(false),[viewing,view]=useState(false);
  const info=useRequest(value?{type:'assetInfo',assets:[value]}:undefined);
  const item=useKept(info?.data,project+JSON.stringify(value),info?.error)?.items[0];
  const picture=type==='image',what=picture?'image':'file';
  async function upload(file?:File){
    if(!file||!client||!change)return;
    setBusy(true);
    try{
      // New files join the first collection of their kind, or start one.
      const known=(await settled(()=>client.query({type:'assets',kind:type,limit:1}))).items[0]?.asset.collection;
      const data=await encode(file),result=await settled(()=>asset({action:'import',collection:known??newId(picture?'images':'files'),...!known&&{collectionName:picture?'Images':'Files'},
        ...!picture&&{as:'file'},name:file.name,data}));
      if(result.asset){thumbnailsOf(client,project).forget(result.asset);latest.current?.(result.asset)}
    }catch(problem){notice(picture?reasonOf(problem):/ASSET_TOO_LARGE/.test(String(problem))?'The file is too large. Use one up to 8 MB.':/ASSET_INVALID/.test(String(problem))?'The file is empty.':'The file was not saved. Try again.')}
    finally{setBusy(false)}
  }
  async function keep(){
    try{
      const file=await settled(()=>client!.query({type:'assetFile',asset:value!}));
      if(file.state!=='ready'){notice('The file is not in the project folder.');return}
      const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data!),c=>c.charCodeAt(0))],{type:file.type})),link=document.createElement('a');
      link.href=url;link.download=file.name!;link.click();
      setTimeout(()=>URL.revokeObjectURL(url),10_000);
    }catch{notice('The file could not be read. Try again.')}
  }
  const drop=change&&{
    onDragOver:(event:DragEvent)=>{if(event.dataTransfer.types.includes('Files')){event.preventDefault();event.stopPropagation();setOver(true)}},
    onDragLeave:()=>setOver(false),
    onDrop:(event:DragEvent)=>{if(!event.dataTransfer.files.length)return;event.preventDefault();event.stopPropagation();setOver(false);void upload(event.dataTransfer.files[0])}};
  const name=fileName(item),ask=()=>input.current?.click();
  const existing=change&&<Popover.Root open={choosing} onOpenChange={choose}>
    <Popover.Trigger asChild><Button variant="icon" aria-label={'Choose '+what+' from the project for '+label} title="Choose from the project" disabled={busy}><FolderOpen size={14}/></Button></Popover.Trigger>
    <Popover.Portal><Popover.Content side="bottom" align="end" sideOffset={6} collisionPadding={8} className="lk-kit lk-menu lf-choose" onClick={event=>event.stopPropagation()}>
      {picture?<AssetPicker value={value} onChange={next=>{choose(false);if(next)change(next)}}/>:<FileList value={value} pick={next=>{choose(false);change(next)}}/>}</Popover.Content></Popover.Portal>
  </Popover.Root>;
  return <div className="lf-value" data-type={type} data-small={small||undefined} data-over={over||undefined} data-empty={!value||undefined} aria-busy={busy||undefined} role="group" aria-label={label} {...drop}
    onClick={event=>event.stopPropagation()} onPaste={change&&(event=>{const file=event.clipboardData.files[0];if(file){event.preventDefault();void upload(file)}})}>
    {change&&<input ref={input} type="file" hidden aria-label={'File for '+label} accept={picture?imageTypes.join(','):undefined} onChange={event=>{const file=event.target.files?.[0];event.target.value='';void upload(file)}}/>}
    {value?<><button type="button" className="lf-open" title={name} aria-label={(picture?'View ':'Download ')+name} onClick={()=>picture?view(true):void keep()}>
        {picture?<AssetImage asset={value} size={small?64:256}/>:<FileText size={small?14:18}/>}
        {(!picture||small)&&<span>{name}</span>}{!picture&&!small&&item&&!item.missing&&<small>{sizeOf(item.bytes)}</small>}</button>
      <span className="lf-tools">{picture&&!small&&<Button variant="icon" aria-label={'Download '+name} title="Download" onClick={()=>void keep()}><Download size={14}/></Button>}
        {change&&<><Button variant="icon" aria-label={'Replace '+what+' of '+label} title="Upload another" disabled={busy} onClick={ask}><Replace size={14}/></Button>{!small&&existing}
          {!required&&<Button variant="icon" aria-label={'Remove '+what+' of '+label} title="Take off this record. The file stays in the project." disabled={busy} onClick={()=>change(undefined)}><X size={14}/></Button>}</>}</span></>:
      change?<><button type="button" className="lf-add" aria-label={'Add '+what+' to '+label} disabled={busy} onClick={ask}>{picture?<ImagePlus size={small?14:16}/>:<Paperclip size={14}/>}
        <span>{busy?'Adding…':over?'Drop it here':small?'Add':picture?'Add image':'Add file'}</span></button>{!small&&existing}</>:<span className="li-value">—</span>}
    {viewing&&value&&<Viewer asset={value} name={name} close={()=>view(false)}/>}
  </div>;
}
function FileList({value,pick}:{value?:Asset,pick:(asset:Asset)=>void}){
  const [text,setText]=useState('');
  const list=useWindow({type:'assets',kind:'file',text:text.trim()||undefined,limit:60} as const);
  return <div className="lf-list"><input className="lk-input" type="search" autoFocus aria-label="Search files" placeholder="Search files" value={text} onChange={event=>setText(event.target.value)}/>
    <div role="listbox" aria-label="Files">{list.data?.items.map(item=><button type="button" role="option" key={item.asset.collection+'/'+item.asset.id} aria-selected={item.asset.id===value?.id} onClick={()=>pick(item.asset)}>
      <FileText size={15}/><span>{fileName(item)}</span><small>{sizeOf(item.bytes)}</small></button>)}</div>
    {list.data&&!list.data.items.length&&<p>{text?'No file has this name.':'No files yet. Upload the first one.'}</p>}</div>;
}
