import {useEffect,useMemo,useRef,useState} from 'react';
import type {Page,SessionClient,Summary} from '../host';
import {useSchema} from '../schema/controls';
import {firstOpen,folderTree,totalOf,type Folder} from '../schema/tree';
import {passing,useKept,useRequest,useWorkspace} from '../entities/data';

export type Arrange='folders'|'tree'|'list';
const key='lore.table';
export const readArrange=():Arrange=>{
  try{const value=localStorage.getItem(key);if(value==='tree'||value==='list')return value}catch{/* Storage can be refused. */}
  return 'folders';
};
export const keepArrange=(value:Arrange)=>{try{localStorage.setItem(key,value)}catch{/* Storage can be refused. */}};

export type Entry=
  {kind:'folder',key:string,folder:Folder,total:number,depth:number,open:boolean}|
  {kind:'row',key:string,item:Summary,peers:Summary[],depth:number,open:boolean}|
  {kind:'more',key:string,branch:string,depth:number}|
  {kind:'earlier',key:string,branch:string,depth:number};
type Branch={stamp:string,pages:Page[],anchor?:string,earlier?:boolean,failed?:boolean};
const pageRows=50,maxPages=4;
const root='root',folderKey=(id:string)=>'category/'+id,recordKey=(id:string)=>'record/'+id;
const source=(branch:string)=>branch===root?{parent:null}:branch.startsWith('record/')?{parent:branch.slice(7)}:{parent:null,category:branch.slice(9)};

// What was open stays open when the person visits the graph and returns.
const remembered=new Map<string,{open:string[],lead?:string}>();

// A tree over the same bounded pages as a plain list. Only open branches are
// read, and a branch never holds more than a few pages.
export function useOutline(arrange:Arrange,client:SessionClient,place=''){
  const {project,base,editable}=useSchema();
  const {readerVersion}=useWorkspace();
  const enabled=arrange!=='list';
  const byFolder=enabled&&arrange==='folders';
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
  const folders=useMemo(()=>found&&(definitions||nameless)?
    folderTree(definitions?.items??[],new Map(found.items.map(item=>[item.category,item.total]))):undefined,[found,definitions,nameless]);
  const open=current.open??new Set(folders?firstOpen(folders).map(folderKey):[]);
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

  const entries:Entry[]=[],wanted:string[]=[];
  function branch(name:string,depth:number){
    wanted.push(name);
    const data=branches.get(name);
    if(data?.earlier)entries.push({kind:'earlier',key:name+'/earlier',branch:name,depth});
    for(const page of data?.pages??[])for(const item of page.items){
      const id=recordKey(item.ref.id),expanded=!!item.children&&open.has(id);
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
      visit(folder.children,depth+1);
      if(folder.total)branch(folderKey(folder.id),depth+1);
    }
  }
  if(byFolder)visit(folders??[],0);else if(enabled)branch(root,0);

  const pending=wanted.filter(name=>branches.get(name)?.stamp!==stamp);
  const work=JSON.stringify([stamp,pending]);
  useEffect(()=>{
    if(!enabled||!base||!pending.length)return;
    const abort=new AbortController();
    const queue=[...pending];
    async function run(){
      for(let name=queue.shift();name&&!abort.signal.aborted;name=queue.shift()){
        const old=live.current.get(name);
        // Loaded rows keep their place while a new revision replaces them.
        const anchor=old?.earlier?old.pages[0]?.items[0]?.ref.id??old.anchor:undefined;
        for(let tries=0;!abort.signal.aborted;tries++){
          try{await load(name,{anchor,count:old?.pages.length||1,stamp},abort.signal);break}
          catch(e){
            if(abort.signal.aborted)return;
            if(anchor&&!passing(e)){put(name,{stamp:'',pages:[]});break}
            if(!passing(e)||tries>5){put(name,{stamp,pages:old?.pages??[],failed:true});break}
            await new Promise(resolve=>setTimeout(resolve,120*(tries+1)));
          }
        }
      }
    }
    for(let i=0;i<4;i++)void run();
    return ()=>abort.abort();
  },[work,client,enabled]);

  const save=(next:Set<string>,lead=current.lead)=>{
    remembered.set(memory,{open:[...next],lead});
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
        names.push(...(path(folders??[])??[top.category]).map(folderKey));
      }
      const home=item.parent?recordKey(item.parent):byFolder?folderKey(item.category!):root;
      const shown=(data?:Branch)=>data?.pages.some(page=>page.items.some(row=>row.ref.id===id));
      if(!shown(live.current.get(home))){
        const first=await client.query({type:'page',...source(home),ordered:true,children:true,limit:pageRows});
        await load(home,{anchor:first.items.some(row=>row.ref.id===id)?undefined:id,stamp});
      }
      // A folder opened or closed meanwhile is the newer wish.
      if(turns.current!==turn)return;
      save(new Set([...open,...names]),byFolder?top.category??current.lead:undefined);
    }catch{/* The row stays reachable through its folder. */}
    finally{seek({id,busy:false})}
  }
  const lead=byFolder?current.lead&&found?.items.some(item=>item.category===current.lead)?current.lead:undefined:undefined;
  return {enabled,byFolder,entries,folders:folders??[],toggle,extend,reveal,sought:sought?.id,lead,
    restart:(name:string)=>put(name,{stamp:'',pages:[]}),
    collapse:()=>save(new Set(),undefined),anyOpen:open.size>0,
    failed:wanted.some(name=>branches.get(name)?.failed)||!!counts?.error&&!passing(counts.error),
    loading:enabled&&(!!sought?.busy||pending.length>0||byFolder&&!folders)};
}
function restore(memory:string):{memory:string,open?:Set<string>,lead?:string}{
  const kept=remembered.get(memory);
  return kept?{memory,open:new Set(kept.open),lead:kept.lead}:{memory};
}
export type Outline=ReturnType<typeof useOutline>;
