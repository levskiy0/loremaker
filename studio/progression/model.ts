import type {Edge} from '../entities/Drafts';
import type {Progression,RankNode} from '../pages/types';
import type {Ref} from '../host';
import type {StepDoc} from '../flow/model';

export type NeedEdge=Edge & {group?:string};
export type SkillDoc=StepDoc & {progression?:{maxRank?:number,cost?:number,field?:string,requires?:unknown,[key:string]:unknown}};
const points=(count:number)=>count+(count===1?' point':' points');
export {points};

// Would the first skill, directly or through others, wait for the second?
export function waitsFor(nodes:RankNode[],from:string,target:string):boolean{
  const byId=new Map(nodes.map(node=>[node.node,node])),seen=new Set<string>(),queue=[from];
  while(queue.length){
    const id=queue.pop()!;
    if(id===target)return true;
    if(seen.has(id))continue;
    seen.add(id);
    queue.push(...byId.get(id)?.prerequisites.map(need=>need.node)??[]);
  }
  return false;
}
// What is still missing, as a sentence that names the skills.
export function explainLock(node:RankNode,nodes:RankNode[],condition:(value:unknown)=>string):string[]{
  const named=(id:string,need:number)=>{const other=nodes.find(item=>item.node===id);return (other?.name??'a skill')+(need>1||(other?.maxRank??1)>1?' at rank '+need:'')};
  return node.reasons.map(reason=>reason.code==='REQUIRES'?'Learn '+named(reason.node!,reason.need??1)+' first':
    reason.code==='REQUIRES_ANY'?'Learn '+(reason.of??[]).map(item=>named(item.node,item.need)).join(' or ')+' first':
    reason.code==='POINTS'?'Needs '+(reason.need??1)+' more '+((reason.need??1)===1?'point':'points'):'Only when '+(condition(node.requires)||'a condition is true'));
}
export function connectNeed(doc:SkillDoc,type:string,target:Ref,id:string):SkillDoc{
  const list=(doc.relations??[]) as NeedEdge[];
  if(list.some(edge=>edge.type===type&&edge.target?.id===target.id))return doc;
  // A new line joins the way the others already count.
  const group=list.find(edge=>edge.type===type)?.group;
  return {...doc,relations:[...list,{id,type,target,weight:1,attributes:{rank:1},...group&&{group}} as NeedEdge]};
}
export function countNeeds(doc:SkillDoc,type:string,any:boolean):SkillDoc{
  return {...doc,relations:((doc.relations??[]) as NeedEdge[]).map(edge=>{
    if(edge.type!==type)return edge;
    const {group,...rest}=edge;
    return any?{...rest,group:'any'}:rest;
  })};
}
export const refusals:Record<string,string>={LOCKED:'Something has to be learned first.',MAX_RANK:'It is already at the highest rank.',INSUFFICIENT_POINTS:'There are not enough points.',
  DEPENDENT_RANK:'Another learned skill needs it. Take that one back first.',NOTHING_TO_UNDO:'Nothing has been learned yet.',SUBJECT_TYPE:'This tree is for another kind of record.',
  ACCESS_DENIED:'You may look, but not change it.'};
export const faults:Record<string,string>={REQUIREMENT_CYCLE:'Some skills wait for each other in a circle.',IMPOSSIBLE_REQUIREMENT:'A skill asks for a rank that another skill does not have.',
  UNKNOWN_REQUIREMENT:'A skill waits for something that is not in this tree.',INVALID_RANK:'A skill has a wrong number of ranks or a wrong cost.',INVALID_EXPRESSION:'A condition of a skill is not finished.',TREE_LIMIT:'The tree is too large to show.'};
export const codeOf=(error:unknown,list:Record<string,string>)=>Object.keys(list).find(code=>String(error).includes(code));

// An edit is made on the document of a skill. What is drawn comes from the project
// a moment later, so the same edit is made on the picture of it as well.
export function redrawSkill(node:RankNode,change:(doc:SkillDoc)=>SkillDoc,type='prerequisite'):RankNode{
  const {name,description,face,maxRank,cost,size,field,requires,prerequisites}=node;
  const doc=change({id:node.node,name,description,body:'',...face,progression:{maxRank,cost,size,field,requires},
    relations:prerequisites.map(({node:id,rank,group})=>({id,type,weight:1,target:{project:'',id},attributes:{rank},...group!==undefined&&{group}}))} as unknown as SkillDoc);
  const own=Object.fromEntries(['art','symbol','asset'].flatMap(key=>(doc as Record<string,unknown>)[key]===undefined?[]:[[key,(doc as Record<string,unknown>)[key]]]));
  const next=doc.progression??{};
  // Without a picture of its own a skill wears that of its category, and only the project knows it.
  return {...node,name:doc.name,description:doc.description as string|undefined,face:Object.keys(own).length?own as RankNode['face']:face,
    maxRank:next.maxRank??1,cost:next.cost??1,size:next.size as RankNode['size'],field:next.field,requires:next.requires,
    prerequisites:((doc.relations??[]) as NeedEdge[]).flatMap(edge=>edge.target?.id?[{node:edge.target.id,rank:Number((edge.attributes as {rank?:number}|undefined)?.rank??1),...edge.group!==undefined&&{group:edge.group}}]:[])};
}
export function redrawTree(tree:Progression['tree'],change:(doc:SkillDoc)=>SkillDoc):Progression['tree']{
  const {id,name,...progression}=tree,doc=change({id,name,body:'',progression} as unknown as SkillDoc);
  return {...doc.progression,id,name:doc.name,points:Number(doc.progression?.points??0)} as Progression['tree'];
}
