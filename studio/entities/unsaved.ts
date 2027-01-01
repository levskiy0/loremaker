import type {Entity} from './Drafts';

// The text of one record as it will be once every edit of this window is written,
// and the texts of its file it may replace.
export type Kept={id:string,before:string[],after:Entity};
const prefix='lore.unsaved/';
const sorted=(value:unknown):unknown=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'?
  Object.fromEntries(Object.entries(value).filter(([,item])=>item!==undefined).sort(([a],[b])=>a<b?-1:1).map(([key,item])=>[key,sorted(item)])):value;
export async function printOf(doc:unknown){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(sorted(doc))));
  return [...new Uint8Array(bytes)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}

// Edits on their way to the files, kept in this browser. A window that closed
// without warning leaves them to the next one. Each window owns a lock, so the
// edits of a window that is still open are never taken for lost ones.
export class Unsaved{
  private own=prefix+crypto.randomUUID();
  private items=new Map<string,Kept>();
  // Found edits wait here for an answer, and survive another crash meanwhile.
  private found:Kept[]=[];
  private line:Promise<unknown>=Promise.resolve();
  private release?:()=>void;
  readonly active:boolean;
  constructor(private project:string){
    let store=false;
    try{store=!!localStorage}catch{/* Storage can be refused. */}
    this.active=store&&typeof navigator!=='undefined'&&!!navigator.locks&&!!globalThis.crypto?.subtle;
    if(this.active)void navigator.locks.request(this.own,()=>new Promise<void>(done=>{this.release=done})).catch(()=>{});
  }
  close(){if(!this.items.size&&!this.found.length)this.release?.()}
  // One at a time, in the order of the edits.
  private next(job:()=>Promise<void>|void){if(this.active)this.line=this.line.then(job).catch(()=>{})}
  private keep():boolean{
    try{
      const items=[...this.found,...this.items.values()];
      if(items.length)localStorage.setItem(this.own,JSON.stringify({project:this.project,items}));else localStorage.removeItem(this.own);
      return true;
    }catch{/* A full storage keeps the last text that fitted. */return false}
  }
  // An edit that waits for its turn. `started` tells that a save has taken it over.
  wait(id:string,change:(doc:Entity)=>Entity,read:()=>Promise<Entity>,started:()=>boolean){
    this.next(async()=>{
      if(started())return;
      const known=this.items.get(id),doc=known?.after??await read();
      if(started())return;
      const after=JSON.parse(JSON.stringify(change(doc))) as Entity;
      this.items.set(id,{id,before:[...known?.before??[],await printOf(doc)],after});
      if(!started())this.keep();
    });
  }
  // A save has begun: this is what it replaces and what it writes.
  begin(items:{id:string,before:Entity,after:Entity}[]){
    this.next(async()=>{
      for(const {id,before,after} of items)this.items.set(id,{id,before:[await printOf(before)],after});
      this.keep();
    });
  }
  // It is over. Only records with edits still waiting are kept.
  end(ids:string[],waiting:(id:string)=>boolean){
    this.next(()=>{
      for(const id of ids)if(!waiting(id))this.items.delete(id);
      this.keep();
    });
  }
  async orphans():Promise<Kept[]>{
    if(!this.active)return [];
    for(const key of Object.keys(localStorage)){
      if(!key.startsWith(prefix)||key===this.own)continue;
      await navigator.locks.request(key,{ifAvailable:true},lock=>{
        const text=lock&&localStorage.getItem(key);
        if(!text)return;
        try{
          const {project,items}=JSON.parse(text) as {project:string,items:Kept[]};
          if(project!==this.project)return;
          this.found.push(...items);
        }catch{/* Unreadable text belongs to nobody. */}
        // Two copies may not fit. The old one goes only when the new one is there.
        if(this.keep())localStorage.removeItem(key);
      });
    }
    return [...this.found];
  }
  settle(items:Kept[]){this.found=this.found.filter(item=>!items.includes(item));this.keep()}
}
