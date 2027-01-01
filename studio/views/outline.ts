import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {Page,SessionClient,Summary} from '../host';
import {useSchema} from '../schema/controls';
import {firstOpen,folderTree,inside,shelved,totalOf,type Folder} from '../schema/tree';
import {childrenOf,pathOf,type Place} from '../places/model';
import {useArriving} from '../kit/Arrival';
import {passing,useKept,useRequest,useWorkspace} from '../entities/data';

export type Arrange='folders'|'tree'|'list';
const key='lore.table';
export const readArrange=():Arrange=>{
  try{const value=localStorage.getItem(key);if(value==='tree'||value==='list')return value}catch{/* Storage can be refused. */}
  return 'folders';
};
export const keepArrange=(value:Arrange)=>{try{localStorage.setItem(key,value)}catch{/* Storage can be refused. */}};

export type Entry=
  // A place holds categories, or records of one category.
  {kind:'place',key:string,place:Place,total:number,depth:number,open:boolean,categories:string[]}|
  {kind:'folder',key:string,folder:Folder,total:number,depth:number,open:boolean}|
  // Everything of one sort: the drawings, the boards, the lore.
  {kind:'section',key:string,depth:0,open:boolean,total:number}|
  {kind:'row',key:string,item:Summary,peers:Summary[],depth:number,open:boolean}|
  {kind:'more',key:string,branch:string,depth:number}|
  {kind:'earlier',key:string,branch:string,depth:number};
type Branch={stamp:string,pages:Page[],anchor?:string,earlier?:boolean,failed?:boolean};
const pageRows=50,maxPages=4;
const root='root',folderKey=(id:string)=>'category/'+id,recordKey=(id:string)=>'record/'+id;
export const placeKey=(id:string)=>'folder/'+id;
const noPlaces:Place[]=[],noIds:string[]=[],quiet=()=>()=>{},zero=()=>0;
export const sectionKey=(name:string)=>'section/'+name;
const lore=sectionKey('lore');


// What was open stays open when the person visits the graph and returns.
const remembered=new Map<string,{open:string[],lead?:string}>();
const storage='lore.tree/';

// A tree over the same bounded pages as a plain list. Only open branches are
// read, and a branch never holds more than a few pages.
export function useOutline(arrange:Arrange,client:SessionClient,place='',
  // Categories that are sections of their own in the panel, like the quests.
  apart=noIds){
  const {project,base,editable}=useSchema();
  const {readerVersion}=useWorkspace();
  const enabled=arrange!=='list';
  const byFolder=enabled&&arrange==='folders';
  // Only the panel sorts by the folders of a person. A table groups by category.
  const side=place==='side';
  // The rows at the very top of the panel. One of them is open at a time, so
  // the others always stay in sight.
  const isTop=(key:string)=>side&&(key.startsWith('section/')||key.startsWith('category/')&&apart.includes(key.slice(9)));
  const source=(branch:string)=>branch===root?{parent:null}:branch.startsWith('record/')?{parent:branch.slice(7)}:
    branch.startsWith('folder/')?{parent:null,folder:branch.slice(7)}:{parent:null,category:branch.slice(9),...side&&{folder:null}};
  const memory=place+project+'/'+arrange;
  const [state,setState]=useState<{memory:string,open?:Set<string>,lead?:string}>(()=>restore(memory));
  const current=state.memory===memory?state:restore(memory);
  const stamp=JSON.stringify([base,readerVersion,editable]);
  const counts=useRequest(byFolder?{type:'folders'}:undefined);
  const found=useKept(counts?.data,project,counts?.error);
  const names=useRequest(byFolder?{type:'definitions',kind:'category',limit:100}:undefined);
  const definitions=useKept(names?.data,project,names?.error);
  // An answer that is about to be asked again is not a missing name. Folders
  // drawn too early would move under the pointer when their names arrive.
  const nameless=!!names?.error&&!passing(names.error);
  const places=side?found?.folders??noPlaces:noPlaces;
  const folders=useMemo(()=>{
    if(!found||!definitions&&!nameless)return;
    const totals=new Map(found.items.map(item=>[item.category,item.total]));
    return side?shelved(definitions?.items??[],totals,places):folderTree(definitions?.items??[],totals);
  },[found,definitions,nameless,side,places]);
  const open=current.open??new Set(folders?[...firstOpen(folders).map(folderKey).filter(key=>!isTop(key)),...places.filter(item=>item.kind!=='records').map(item=>placeKey(item.id)),...side?[lore]:[]]:[]);
  useSyncExternalStore(client.coming?.subscribe??quiet,client.coming?.now??zero);
  const [branches,setBranches]=useState<Map<string,Branch>>(new Map());
  const live=useRef(branches);live.current=branches;
  const [sought,seek]=useState<{id:string,busy:boolean}>();
  const put=(name:string,branch:Branch)=>setBranches(old=>new Map(old).set(name,branch));

  async function load(name:string,{anchor,count=1,stamp:at}:{anchor?:string,count?:number,stamp:string},signal?:AbortSignal){
    const pages:Page[]=[];
    let cursor:string|null|undefined;
    do{
      const page:Page=await client.query({type:'page',...source(name),ordered:true,children:true,limit:pageRows,seek:anchor,cursor},signal);
      if(page.revision!==base)throw Error('STALE_BASE');
      pages.push(page);cursor=page.next;
    }while(cursor&&pages.length<count);
    if(!signal?.aborted)put(name,{stamp:at,pages,anchor,earlier:!!anchor});
  }

  // Lists arrive one after another. A record that has just moved could stand in
  // the old and in the new one, so it is shown once.
  const entries:Entry[]=[],wanted:string[]=[],shown=new Set<string>();
  function branch(name:string,depth:number){
    wanted.push(name);
    // A branch that was read at this revision is there in the first frame.
    const page=!branches.has(name)&&client.answers?.recall({type:'page',...source(name),ordered:true,children:true,limit:pageRows,seek:undefined,cursor:undefined},base);
    if(page)branches.set(name,{stamp,pages:[page],earlier:false});
    const data=branches.get(name);
    if(data?.earlier)entries.push({kind:'earlier',key:name+'/earlier',branch:name,depth});
    for(const page of data?.pages.map(page=>client.coming?.lay({type:'page',...source(name),ordered:true},page)??page)??[])for(const item of page.items){
      const id=recordKey(item.ref.id),expanded=!!item.children&&open.has(id);
      if(shown.has(id))continue;
      shown.add(id);
      entries.push({kind:'row',key:id,item,peers:page.items,depth,open:expanded});
      if(expanded)branch(id,depth+1);
    }
    if(data?.pages.at(-1)?.next)entries.push({kind:'more',key:name+'/more',branch:name,depth});
  }
  function visit(list:Folder[],depth:number){
    for(const folder of list){
      const expanded=open.has(folderKey(folder.id));
      entries.push({kind:'folder',key:folderKey(folder.id),folder,total:totalOf(folder),depth,open:expanded});
      if(!expanded)continue;
      shelf(childrenOf(places,undefined,'records',folder.id),depth+1);
      visit(folder.children,depth+1);
      if(folder.total)branch(folderKey(folder.id),depth+1);
    }
  }
  function shelf(list:Place[],depth:number){
    for(const place of list){
      const key=placeKey(place.id),expanded=open.has(key),held=(folders??[]).filter(folder=>folder.folder===place.id);
      const below=(id:string):string[]=>[id,...places.filter(item=>item.parent===id).flatMap(item=>below(item.id))],all=below(place.id);
      const categories=place.kind==='categories'?(folders??[]).filter(folder=>folder.folder&&all.includes(folder.folder)):[];
      entries.push({kind:'place',key,place,depth,open:expanded,categories:categories.flatMap(inside),
        total:place.kind==='records'?places.reduce((sum,item)=>sum+(all.includes(item.id)?item.total:0),0):categories.reduce((sum,folder)=>sum+totalOf(folder),0)});
      if(!expanded)continue;
      shelf(childrenOf(places,place.id,place.kind),depth+1);
      visit(held,depth+1);
      if(place.kind==='records'&&place.total)branch(key,depth+1);
    }
  }
  const loose=(folders??[]).filter(folder=>!folder.folder||!places.some(item=>item.id===folder.folder));
  const standsApart=(folder:Folder)=>side&&loose.includes(folder)&&apart.includes(folder.id);
  if(side&&folders){
    visit(loose.filter(standsApart).sort((a,b)=>apart.indexOf(a.id)-apart.indexOf(b.id)),0);
    const expanded=open.has(lore),rest=loose.filter(folder=>!standsApart(folder));
    entries.push({kind:'section',key:lore,depth:0,open:expanded,total:folders.reduce((sum,folder)=>sum+(standsApart(folder)?0:totalOf(folder)),0)});
    if(expanded){shelf(childrenOf(places,undefined,'categories'),1);visit(rest,1)}
  }else if(byFolder&&!side)visit(loose,0);else if(enabled)branch(root,0);

  const pending=wanted.filter(name=>branches.get(name)?.stamp!==stamp);
  const work=JSON.stringify([stamp,pending]);
  // A branch that arrives leaves the others to be read on.
  const reading=useRef(new Map<string,AbortController>()),[read,ended]=useState(0);
  useEffect(()=>()=>{for(const job of reading.current.values())job.abort();reading.current.clear()},[stamp,client,enabled]);
  useEffect(()=>{
    if(!enabled||!base)return;
    const jobs=reading.current;
    async function run(name:string,job:AbortController){
      const old=live.current.get(name);
      // Loaded rows keep their place while a new revision replaces them.
      const anchor=old?.earlier?old.pages[0]?.items[0]?.ref.id??old.anchor:undefined;
      for(let tries=0;!job.signal.aborted;tries++){
        try{await load(name,{anchor,count:old?.pages.length||1,stamp},job.signal);break}
        catch(e){
          if(job.signal.aborted)return;
          if(anchor&&!passing(e)){put(name,{stamp:'',pages:[]});break}
          if(!passing(e)||tries>30){put(name,{stamp,pages:old?.pages??[],failed:true});break}
          await new Promise(resolve=>setTimeout(resolve,Math.min(1000,120*(tries+1))));
        }
      }
      if(jobs.get(name)===job){jobs.delete(name);ended(n=>n+1)}
    }
    for(const name of pending){
      if(jobs.size>=4)break;
      if(jobs.has(name))continue;
      const job=new AbortController();
      jobs.set(name,job);
      void run(name,job);
    }
  },[work,client,enabled,read]);

  // Whoever opens something after a save must not bring back the folders of before.
  const latest=useRef(open);latest.current=open;
  const show=(...names:string[])=>{turns.current++;save(new Set([...latest.current,...names]))};
  const save=(wanted:Set<string>,lead=current.lead)=>{
    const tops=[...wanted].filter(isTop),kept=tops.filter(key=>!latest.current.has(key)).at(-1)??tops.at(-1);
    const next=new Set([...wanted].filter(key=>!isTop(key)||key===kept));
    latest.current=next;
    remembered.set(memory,{open:[...next],lead});
    if(side)try{localStorage.setItem(storage+memory,JSON.stringify([...next]))}catch{/* Storage can be refused. */}
    setState({memory,open:next,lead});
  };
  const turns=useRef(0);
  function toggle(name:string,wanted=!open.has(name)){
    turns.current++;
    const next=new Set(open);
    if(wanted)next.add(name);else next.delete(name);
    save(next,name.startsWith('category/')&&wanted?name.slice(9):current.lead);
  }
  async function extend(name:string){
    const data=live.current.get(name),cursor=data?.pages.at(-1)?.next;
    if(!data||!cursor)return;
    try{
      const page=await client.query({type:'page',...source(name),ordered:true,children:true,limit:pageRows,seek:data.anchor,cursor});
      if(live.current.get(name)!==data)return;
      const pages=[...data.pages,page];
      put(name,{...data,pages:pages.slice(-maxPages),earlier:data.earlier||pages.length>maxPages});
    }catch{put(name,{...data,stamp:''})}
  }
  // Open every folder and record above a row, and turn to its page.
  async function reveal(id:string){
    seek({id,busy:true});
    const turn=turns.current;
    try{
      const read=async(id:string)=>(await client.query({type:'page',ids:[id]})).items[0] as Summary|undefined;
      const item=await read(id);
      if(!item)return;
      const names:string[]=[];
      let top=item;
      for(let depth=0;top.parent&&depth<64;depth++){
        names.push(recordKey(top.parent));
        const above=await read(top.parent);
        if(!above)break;
        top=above;
      }
      if(byFolder&&top.category){
        const path=(list:Folder[]):string[]|undefined=>{
          for(const folder of list){
            if(folder.id===top.category)return [folder.id];
            const below=path(folder.children);
            if(below)return [folder.id,...below];
          }
        };
        // A record in a folder stands under the category that owns the folder.
        const own=places.find(item=>item.id===top.folder),line=path(folders??[])??[top.category];
        const chain=own?line.slice(0,line.indexOf(own.of!)+1||undefined):line,shelfOf=(folders??[]).find(folder=>folder.id===chain[0])?.folder;
        if(side&&!(folders??[]).some(folder=>folder.id===line[0]&&standsApart(folder)))names.push(lore);
        names.push(...pathOf(places,shelfOf).map(placeKey),...chain.map(folderKey),...own?pathOf(places,own.id).map(placeKey):[]);
      }
      const home=item.parent?recordKey(item.parent):!byFolder?root:side&&item.folder?placeKey(item.folder):folderKey(item.category!);
      const shown=(data?:Branch)=>data?.pages.some(page=>page.items.some(row=>row.ref.id===id));
      if(!shown(live.current.get(home))){
        const first=await client.query({type:'page',...source(home),ordered:true,children:true,limit:pageRows});
        await load(home,{anchor:first.items.some(row=>row.ref.id===id)?undefined:id,stamp});
      }
      // A folder opened or closed meanwhile is the newer wish.
      if(turns.current!==turn)return;
      save(new Set([...latest.current,...names]),byFolder?top.category??current.lead:undefined);
    }catch{/* The row stays reachable through its folder. */}
    finally{seek({id,busy:false})}
  }
  const loading=enabled&&(!!sought?.busy||pending.length>0||byFolder&&!folders);
  useArriving(loading);
  const lead=byFolder?current.lead&&found?.items.some(item=>item.category===current.lead)?current.lead:undefined:undefined;
  return {enabled,byFolder,entries,folders:folders??[],places,toggle,show,extend,reveal,sought:sought?.id,lead,
    restart:(name:string)=>put(name,{stamp:'',pages:[]}),
    // The sections stay: without them there would be nothing to look at.
    isOpen:(key:string)=>open.has(key),collapse:()=>save(new Set([...open].filter(isTop)),undefined),anyOpen:[...open].some(key=>!isTop(key)),
    ready:!byFolder||!!folders||!!counts?.error&&!passing(counts.error),
    failed:wanted.some(name=>branches.get(name)?.failed)||!!counts?.error&&!passing(counts.error),
    loading};
}
function restore(memory:string):{memory:string,open?:Set<string>,lead?:string}{
  let kept=remembered.get(memory);
  if(!kept)try{
    const list:unknown=JSON.parse(localStorage.getItem(storage+memory)??'null');
    if(Array.isArray(list))kept={open:list.filter((key):key is string=>typeof key==='string')};
  }catch{/* What cannot be read is arranged anew. */}
  return kept?{memory,open:new Set(kept.open),lead:kept.lead}:{memory};
}
export type Outline=ReturnType<typeof useOutline>;
