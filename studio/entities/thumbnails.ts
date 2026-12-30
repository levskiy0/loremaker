import {useEffect,useState} from 'react';
import type {SessionClient} from '../host';
import {settled} from './data';
import type {Asset} from '../pages/types';

export type Size=32|64|128|256;
export type Thumbnail={state:'loading'|'ready'|'missing',url?:string};
export const cacheLimit=16*1024*1024;
type Entry={bytes:number,time:number,value:Thumbnail,load?:Promise<void>};
type Load=(asset:Asset,size:Size)=>Promise<{state:string,type?:string,data?:string}>;

// Small copies of the images on screen. The oldest leave first, so a long
// session never holds more than the limit. A few load at a time.
export class Thumbnails{
  private entries=new Map<string,Entry>();
  private listeners=new Set<()=>void>();
  private waiting:(()=>void)[]=[];
  private active=0;
  bytes=0;
  constructor(private load:Load,private limit=cacheLimit,private ttl=60_000){}
  static key=(asset:Asset,size:Size)=>JSON.stringify([asset.collection,asset.id,size]);
  get(asset:Asset,size:Size):Thumbnail{
    const key=Thumbnails.key(asset,size),entry=this.entries.get(key);
    if(!entry)return {state:'loading'};
    this.entries.delete(key);this.entries.set(key,entry);
    return entry.value;
  }
  // The picture on screen stays while a newer copy is read.
  async want(asset:Asset,size:Size){
    const key=Thumbnails.key(asset,size),known=this.entries.get(key);
    if(known?.load)return known.load;
    if(known&&Date.now()-known.time<this.ttl)return;
    const entry:Entry=known??{bytes:0,time:0,value:{state:'loading'}};
    this.entries.set(key,entry);
    entry.load=this.read(key,asset,size,entry);
    return entry.load;
  }
  private async read(key:string,asset:Asset,size:Size,entry:Entry){
    if(this.active>=4)await new Promise<void>(resolve=>this.waiting.push(resolve));else this.active++;
    let next:Thumbnail={state:'missing'},bytes=0,kept=true;
    try{
      const found=await this.load(asset,size);
      if(found.state==='ready'&&found.data){
        const data=Uint8Array.from(atob(found.data),c=>c.charCodeAt(0));
        bytes=data.length;
        next={state:'ready',url:URL.createObjectURL(new Blob([data],{type:found.type}))};
      }
    }catch{kept=false}
    finally{
      const other=this.waiting.shift();
      if(other)other();else this.active--;
    }
    entry.load=undefined;
    if(this.entries.get(key)!==entry){if(next.url)URL.revokeObjectURL(next.url);return}
    // A failed read is asked again the next time. It says nothing about the image.
    if(!kept){if(entry.value.state==='loading')this.entries.delete(key);return}
    if(entry.value.url)URL.revokeObjectURL(entry.value.url);
    this.bytes+=bytes-entry.bytes;
    Object.assign(entry,{value:next,bytes,time:Date.now()});
    for(const [old,item] of this.entries){
      if(this.bytes<=this.limit)break;
      if(old!==key&&!item.load)this.drop(old,item);
    }
    this.emit();
  }
  private drop(key:string,entry:Entry){
    this.entries.delete(key);this.bytes-=entry.bytes;
    if(entry.value.url)URL.revokeObjectURL(entry.value.url);
  }
  // After an image was replaced or deleted, all its sizes are read again.
  forget(asset:Asset){
    const prefix=JSON.stringify([asset.collection,asset.id]).slice(0,-1)+',';
    for(const [key,entry] of [...this.entries])if(key.startsWith(prefix))entry.time=0;
    this.emit();
  }
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener)}};
  private emit(){for(const listener of [...this.listeners])listener()}
}
const caches=new WeakMap<object,Map<string,Thumbnails>>();
export function thumbnailsOf(client:SessionClient,project:string){
  const owner=client.subscribe as unknown as object;
  let known=caches.get(owner);
  if(!known)caches.set(owner,known=new Map());
  let cache=known.get(project);
  if(!cache)known.set(project,cache=new Thumbnails((asset,size)=>settled(()=>client.query({type:'thumbnail',asset,size}))));
  return cache;
}
export function useThumbnail(cache:Thumbnails|undefined,asset:Asset|undefined,size:Size,visible=true):Thumbnail{
  const [,draw]=useState(0);
  const key=asset&&Thumbnails.key(asset,size);
  useEffect(()=>{
    if(!cache||!asset||!visible)return;
    const read=()=>{void cache.want(asset,size)};
    const off=cache.subscribe(()=>{draw(n=>n+1);read()});
    read();
    return off;
  },[cache,key,visible]);
  return cache&&asset?cache.get(asset,size):{state:'missing'};
}
