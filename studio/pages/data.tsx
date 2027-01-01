import {createElement} from 'react';
import {Boxes,CalendarRange,Compass,DraftingCompass,GitPullRequestArrow,LayoutDashboard,ListChecks,Network,SquareKanban,TrendingUp,Workflow,type LucideIcon} from 'lucide-react';
import {readDocument,type Header,type Operation,type Ref} from '../host';
import {useKept,useRequest,useWorkspace,type Workspace} from '../entities/data';
import {useSchema} from '../schema/controls';
import type {Folder} from '../schema/tree';
import type {Page,PageKind,SheetSummary} from './types';

export type Entry={ref:Ref,name:string,page:Page,mode:string,order?:number,folder?:string};
export const modes:Record<string,{name:string,icon:LucideIcon,kind:PageKind}>={
  graph:{name:'Board',icon:Network,kind:'board'},
  dashboard:{name:'Dashboard',icon:LayoutDashboard,kind:'dashboard'},
  board:{name:'Kanban',icon:SquareKanban,kind:'schedule'},
  timeline:{name:'Timeline',icon:CalendarRange,kind:'schedule'},
  drawing:{name:'Drawing',icon:DraftingCompass,kind:'drawing'},
  plan:{name:'Plan',icon:ListChecks,kind:'plan'}
};
const other:Partial<Record<PageKind,LucideIcon>>={schema:Boxes,proposals:GitPullRequestArrow,flow:Workflow,tree:TrendingUp,home:Compass,drawing:DraftingCompass,flows:Workflow,trees:TrendingUp};
export const modeOf=(mode?:string)=>mode&&Object.hasOwn(modes,mode)?mode:'graph';
export function PageIcon({mode,kind,size=15}:{mode?:string,kind?:PageKind,size?:number}){
  return createElement(kind&&other[kind]||modes[modeOf(mode)].icon,{size});
}
// A canvas fills the window. Every other page scrolls like a document.
export const canvases=new Set<PageKind>(['board','schema','flow','tree','drawing']);

export function entryOf(item:SheetSummary):Entry{
  const mode=modeOf(item.mode);
  return {ref:item.ref,name:item.name||'Untitled',page:{kind:modes[mode].kind,id:item.ref.id},mode,order:item.order,folder:item.folder};
}
// Processes and skill trees are records, found by what their category means.
export type Kind='flow'|'tree';
export function useRole(role:'scenario'|'tree'|'step'|'rank'){
  const {project}=useSchema();
  const kinds=useRequest({type:'definitions',kind:'category',role,limit:20});
  const found=useKept(kinds?.data,project+role,kinds?.error);
  return {ready:!!found||!!kinds?.error,items:found?.items.filter(item=>item.role===role).map(item=>({id:item.ref.id,name:item.name??'Untitled'}))??[]};
}
// Categories of steps and of skills, each beside the category that owns it.
export function useParts(){
  const flows=useRole('scenario'),steps=useRole('step'),trees=useRole('tree'),ranks=useRole('rank');
  const pairs=(owners:typeof flows,parts:typeof flows)=>owners.items[0]?parts.items.map(({id})=>({of:owners.items[0].id,id})):[];
  return {ready:[flows,steps,trees,ranks].every(role=>role.ready),parts:[...pairs(flows,steps),...pairs(trees,ranks)]};
}
// What a record in the tree opens: a process and a skill tree are drawn.
export function useDrawn(folders:Folder[]){
  const flows=useRole('scenario').items.map(item=>item.id),trees=useRole('tree').items.map(item=>item.id),drawn=new Map<string,'flow'|'tree'>();
  (function visit(list:Folder[],above?:'flow'|'tree'){
    for(const folder of list){
      const kind=flows.includes(folder.id)?'flow':trees.includes(folder.id)?'tree':above;
      if(kind)drawn.set(folder.id,kind);
      visit(folder.children,kind);
    }
  })(folders);
  return drawn;
}
function useStructurePages(role:'scenario'|'tree'):Entry[]{
  const {project}=useSchema();
  const clauses=useRole(role).items.map(({id:category})=>({op:'descendant-of' as const,category}));
  const read=useRequest(clauses.length?{type:'members',limit:12,cohort:{filter:clauses.length===1?clauses[0]:{op:'any',clauses}}}:undefined);
  const found=useKept(read?.data,project+role,read?.error),kind=role==='scenario'?'flow' as const:'tree' as const;
  return clauses.length?found?.items.map(({ref,name}):Entry=>({ref,name:name||'Untitled',mode:kind,page:{kind,id:ref.id}}))??[]:[];
}
export function usePages(){
  const {project}=useSchema();
  const sheets=useRequest({type:'sheetPage',mode:'directory',limit:100});
  const plans=useRequest({type:'plans',limit:100});
  const found=useKept(sheets?.data,project,sheets?.error),planned=useKept(plans?.data,project,plans?.error);
  const flows=useStructurePages('scenario'),trees=useStructurePages('tree');
  return {ready:!!found&&(!!planned||!!plans?.error),items:[...found?.items.map(entryOf)??[],
    ...planned?.items.map(({ref,name,folder}):Entry=>({ref,name,folder,mode:'plan',page:{kind:'plan',id:ref.id}}))??[],...flows,...trees]};
}

type Host=Pick<Workspace,'write'|'openPage'|'notice'|'client'|'page'|'onSelect'>;
export const newId=(prefix:string)=>prefix+'-'+crypto.randomUUID();
export function usePageActions(){
  const workspace=useWorkspace() as Host,{project}=useSchema();
  const {write,openPage,notice,client,page}=workspace;
  const fail=(text:string)=>(error:Error)=>notice(text+' '+error.message);
  async function create(mode:string,extra:Record<string,unknown>={},name='New '+modes[mode].name.toLowerCase()){
    const id=newId(mode==='plan'?'plan':'sheet');
    const doc={lore:2 as const,kind:mode==='plan'?'plan':'sheet',id,name,body:'',
      ...mode==='plan'?{tasks:[]}:{order:Date.now(),view:{mode,layout:mode==='graph'?'manual':'force',...mode==='dashboard'?{widgets:[]}:{}},...mode==='drawing'?{drawing:{unit:'m',sheets:[{id:'map',name:'Map',kind:'plan'}],shapes:[]}}:{},placements:[],links:[]},...extra} as Header & {body:string};
    try{
      await write('page/'+id,()=>({ops:[{op:'put',doc}],undo:[{op:'remove',id}]}));
      openPage({kind:modes[mode].kind,id});
      return id;
    }catch(error){fail('The page was not created.')(error as Error)}
  }
  const rename=(id:string,name:string)=>write('page/'+id,async base=>{
    const doc=await readDocument(client,{project,id},base);
    return {ops:[{op:'put',doc:{...doc,name}}],undo:[{op:'put',doc}]};
  }).catch(fail('Not renamed.'));
  async function duplicate(entry:Entry){
    try{
      const copy=entry.mode==='plan'?undefined:(await client.query({type:'sheetDuplicate',ref:entry.ref,name:entry.name+' copy'})).doc;
      let id=copy?.id;
      await write('page/copy',async base=>{
        const doc=copy??{...await readDocument(client,entry.ref,base),id:newId('plan'),name:entry.name+' copy'};
        id=doc.id;
        return {ops:[{op:'put',doc}],undo:[{op:'remove',id:doc.id}]};
      });
      openPage({...entry.page,id});
    }catch(error){fail('Not duplicated.')(error as Error)}
  }
  async function remove(entry:Entry){
    try{
      await write('page/'+entry.ref.id,async base=>{
        const doc=await readDocument(client,entry.ref,base);
        if(entry.page.kind==='flow'||entry.page.kind==='tree'){
          // Its steps or skills have no meaning on their own.
          const inside:Header[]=[];
          let cursor:string|null=null;
          do{
            const page:{items:{ref:Ref}[],next:string|null}=await client.query({type:'page',parent:entry.ref.id,limit:100,cursor});
            for(const item of page.items)inside.push(await readDocument(client,item.ref,base));
            cursor=page.next;
          }while(cursor);
          return {ops:[...inside,doc].map((doc):Operation=>({op:'remove',id:doc.id})),undo:[doc,...inside].map((doc):Operation=>({op:'put',doc:doc as Doc}))};
        }
        // Links on other pages keep their label and say that the page is gone.
        return {ops:[{op:'remove',id:entry.ref.id,acknowledgeBrokenShortcuts:true}],undo:[{op:'put',doc}]};
      },'Page deleted');
      if(page?.id===entry.ref.id)workspace.onSelect(undefined,'Graph');
    }catch(error){fail('Not deleted.')(error as Error)}
  }
  // The order is written only for the pages whose place really changed. The
  // page that was moved also takes the folder of the place it moved to.
  const reorder=(entries:Entry[],moved?:{id:string,folder?:string})=>write('page/order',async base=>{
    const ops:Operation[]=[],undo:Operation[]=[];
    for(const [order,entry] of entries.entries()){
      const settles=entry.ref.id===moved?.id&&entry.folder!==moved.folder;
      if(entry.order===order&&!settles)continue;
      const doc=await readDocument(client,entry.ref,base);
      const {folder,...rest}=doc as Doc & {folder?:string};
      ops.push({op:'put',doc:{...rest,order,...settles?moved.folder&&{folder:moved.folder}:folder!==undefined&&{folder}} as Doc});undo.push({op:'put',doc});
    }
    return {ops,undo};
  }).catch(fail('Not moved.'));
  return {create,rename,duplicate,remove,reorder};
}

type Doc=Header & {body:string};
// One change of a page document, always made on its latest text.
export function usePageEdit(id:string){
  const {write,client,notice}=useWorkspace(),{project}=useSchema();
  return (change:(doc:Doc)=>Doc,done?:string)=>write('page/'+id,async base=>{
    const doc=await readDocument(client,{project,id},base) as Doc;
    const next=change(doc);
    return next===doc?{ops:[],undo:[]}:{ops:[{op:'put',doc:next}],undo:[{op:'put',doc}]};
  },done).then(()=>true,(error:Error)=>{notice('Not saved. '+error.message);return false});
}
