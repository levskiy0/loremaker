import type {Header,Operation,SessionClient} from '../host';
import {useWorkspace} from '../entities/data';
import {useSchema} from '../schema/controls';
import {useFeatures} from '../Features';
import {newId} from '../pages/data';

export type Role='scenario'|'step'|'tree'|'rank'|'start'|'transition'|'prerequisite'|'requires-completion';
type Doc=Header & {body:string};
const uuid=(prefix:string)=>prefix+'-'+crypto.randomUUID();
const make=(kind:string,id:string,rest:Record<string,unknown>)=>({lore:2 as const,kind,id,body:'',...rest}) as Doc;
export async function definitionFor(client:SessionClient,kind:'category'|'relation',role:Role){
  let cursor:string|null=null;
  do{
    const page:{items:{ref:{id:string}}[],next:string|null}=await client.query({type:'definitions',kind,role,limit:1,cursor});
    if(page.items.length)return page.items[0].ref.id;
    cursor=page.next;
  }while(cursor);
}
// The first process or tree of a project brings the few definitions it needs.
export function useStructures(){
  const {client,write,openPage,notice}=useWorkspace(),{project}=useSchema();
  const {switching}=useFeatures();
  async function ensure(ops:Operation[],kind:'category'|'relation',role:Role,rest:Record<string,unknown>){
    const found=await definitionFor(client,kind,role);
    if(found)return found;
    const id=uuid(kind==='category'?'cat':'rel');
    ops.push({op:'put',doc:make(kind,id,{...rest,role})});
    return id;
  }
  const undoOf=(ops:Operation[],before:Operation[])=>[...ops.filter(op=>op.op==='put'&&!before.some(old=>old.op==='put'&&old.doc.id===op.doc.id)).map(op=>({op:'remove' as const,id:(op as {doc:Doc}).doc.id})).reverse(),...before];
  async function createProcess(place:{folder?:string}={}){
    const id=uuid('ent');
    try{
      await write('flow/new',async base=>{
        const {ops,undo}=await switching({scenarios:true},base);
        const step=await ensure(ops,'category','step',{name:'Steps',color:'#8f96ab'});
        const scenario=await ensure(ops,'category','scenario',{name:'Processes',color:'#7f9bff',allowedChildren:[step]});
        const then=await ensure(ops,'relation','transition',{name:'Then',source:step,target:step});
        const [start,end]=[uuid('ent'),uuid('ent')],ref=(id:string)=>({project,id});
        ops.push({op:'put',doc:make('entity',id,{name:'New process',category:scenario,order:Date.now(),scenario:{inputs:[],variables:[],outputs:[]},...place})},
          {op:'put',doc:make('entity',start,{name:'Start',category:step,parent:id,order:0,step:{type:'start'},relations:[{id:newId('edge'),type:then,target:ref(end),weight:1}]})},
          {op:'put',doc:make('entity',end,{name:'Done',category:step,parent:id,order:1,step:{type:'end'}})});
        return {ops,undo:undoOf(ops,undo)};
      });
      openPage({kind:'flow',id});
    }catch(error){notice('The process was not created. '+(error as Error).message)}
  }
  async function createTree(place:{folder?:string}={}){
    const id=uuid('ent');
    try{
      await write('tree/new',async base=>{
        const {ops,undo}=await switching({progression:true},base);
        const rank=await ensure(ops,'category','rank',{name:'Skills',color:'#e2a55e'});
        const tree=await ensure(ops,'category','tree',{name:'Skill trees',color:'#59c7a7',allowedChildren:[rank]});
        await ensure(ops,'relation','prerequisite',{name:'Needs',source:rank,target:rank});
        ops.push({op:'put',doc:make('entity',id,{name:'New skill tree',category:tree,order:Date.now(),progression:{points:3},...place})},
          {op:'put',doc:make('entity',uuid('ent'),{name:'First skill',category:rank,parent:id,order:0,progression:{maxRank:1,cost:1}})});
        return {ops,undo:undoOf(ops,undo)};
      });
      openPage({kind:'tree',id});
    }catch(error){notice('The tree was not created. '+(error as Error).message)}
  }
  return {createProcess,createTree};
}
