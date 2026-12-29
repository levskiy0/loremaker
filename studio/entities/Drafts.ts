import type {Header,Ref} from '../host';
import type {ShapeChoice} from '../editor/Appearance';

export type Attributes=Record<string,unknown>;
export type Edge={id:string,type:string,target?:Ref,weight:number,attributes?:Attributes};
export type Entity=Header & {
  kind:'entity',category:string,body:string,parent?:string,order?:number,tags?:string[],attributes?:Attributes,
  relations?:Edge[],art?:number|string,symbol?:string
};
type Patch=Partial<Entity> & {categoryShape?:ShapeChoice};
export type Draft={ref:Ref,base:string,original?:Entity,patch:Patch,tagDraft?:string,undo:Patch[],redo:Patch[]};
const key=(ref:Ref)=>ref.project+'/'+ref.id;

// A draft owns the original bytes' revision, including during navigation.
// Snapshots share unchanged properties. Limit both count and retained text.
export class Drafts {
  private records=new Map<string,Draft>();
  private sizes=new WeakMap<Patch,number>();
  private listeners=new Set<()=>void>();
  private version=0;
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn)}};
  snapshot=()=>this.version;
  private changed(){this.version++;this.listeners.forEach(fn=>fn())}
  get all(){return [...this.records.values()]}
  read(ref:Ref){return this.records.get(key(ref))}
  put(ref:Ref,base:string,patch:Patch,original?:Entity) {
    const old=this.read(ref);
    if(old&&old.base!==base)throw Error('The draft belongs to a different revision.');
    if(!old&&this.records.size>=8)throw Error('Eight pending drafts. Save or discard a draft to continue.');
    const undo=old?[...old.undo,old.patch].slice(-50):[];
    let used=0;
    for(let i=undo.length-1;i>=0;i--){
      const size=this.sizes.get(undo[i])??JSON.stringify(undo[i]).length;
      this.sizes.set(undo[i],size);
      used+=size;
      if(used>2*1024*1024){undo.splice(0,i);break}
    }
    this.records.set(key(ref),{ref,base,tagDraft:old?.tagDraft,original:old?.original??original,patch:{...old?.patch,...patch},undo,redo:[]});
    this.changed();
  }
  setTagDraft(ref:Ref,text:string){
    const draft=this.read(ref);
    if(!draft||(draft.tagDraft??'')===text)return;
    this.records.set(key(ref),{...draft,tagDraft:text});
    this.changed();
  }
  private step(ref:Ref,from:'undo'|'redo',to:'undo'|'redo') {
    const draft=this.read(ref);
    if(!draft?.[from].length)return;
    const patch=draft[from].at(-1)!;
    this.records.set(key(ref),{...draft,patch,[from]:draft[from].slice(0,-1),[to]:[...draft[to],draft.patch]});
    this.changed();
  }
  undo(ref:Ref){this.step(ref,'undo','redo')}
  redo(ref:Ref){this.step(ref,'redo','undo')}
  // Only a confirmed, single-entity commit extending this exact base may
  // carry sibling entity drafts forward. A new preview still validates
  // dependencies and uniqueness. Never rebase a schema change or a delta.
  committed(ref:Ref,base:string,revision:string){
    this.carry(ref,base,revision);
    this.drop(ref);
  }
  carry(ref:Ref,base:string,revision:string){
    for(const [id,draft] of this.records){
      if(id===key(ref)||draft.ref.project!==ref.project||draft.base!==base)continue;
      if(draft.patch.categoryShape!==undefined||draft.undo.some(step=>step.categoryShape!==undefined)||
        draft.redo.some(step=>step.categoryShape!==undefined))continue;
      this.records.set(id,{...draft,base:revision});
    }
    this.changed();
  }
  drop(ref:Ref){if(this.records.delete(key(ref)))this.changed()}
}
export const modified=(draft:Draft)=>!draft.original||!!draft.tagDraft||!!Object.keys(draft.patch).length;
function rawEntity(draft:Draft){
  const {categoryShape,...patch}=draft.patch;
  return {...draft.original,...patch} as Entity;
}

// Imported optional metadata need not follow the current UI's conventions.
// Controls get safe display values. The writer keeps untouched source data.
export function entity(draft:Draft):Entity {
  const doc=rawEntity(draft);
  return {...doc,name:typeof doc.name==='string'?doc.name:doc.id,
    tags:Array.isArray(doc.tags)?doc.tags.filter(tag=>typeof tag==='string'):[],
    order:typeof doc.order==='number'&&Number.isFinite(doc.order)?doc.order:undefined,
    parent:typeof doc.parent==='string'?doc.parent:undefined,
    relations:Array.isArray(doc.relations)?doc.relations.filter(edge=>!!edge&&typeof edge.id==='string'&&typeof edge.type==='string'):[],
    attributes:doc.attributes&&typeof doc.attributes==='object'&&!Array.isArray(doc.attributes)?doc.attributes:{}};
}
// An empty number control can also mean a partial sign or exponent. Keep
// its slot through paging, undo and navigation. No Markdown value can be
// this marker, and it must never reach a JSON or IPC serializer.
export const pendingNumber=Symbol('Incomplete number');
export function hasPendingNumber(value:unknown):boolean{
  return value===pendingNumber||!!value&&typeof value==='object'&&Object.values(value).some(hasPendingNumber);
}
export function documentForSave(draft:Draft){
  if(hasPendingNumber(draft.patch))throw Error('INCOMPLETE_NUMBER');
  const doc=rawEntity(draft);
  const tag=draft.tagDraft?.trim().replace(/^#+/,'');
  if(tag)doc.tags=[...new Set([...(entity(draft).tags??[]),tag])];
  return doc;
}
export function newEdge():Edge{return {id:'edge-'+crypto.randomUUID(),type:'',weight:3}}
