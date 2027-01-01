import {Coming} from './coming';
import type {Face,Query,ResponseFor,SessionClient,Summary} from '../host';

// What an answer says depends on the revision alone for these. Runs, proposals,
// live values and everything with an effect are always asked again.
const lasting=new Set<Query['type']>(['page','folders','definitions','definitionFields','editFields','faces','links','rowLinks','around','neighbors',
  'members','aggregate','get','section','sheet','sheetPage','drawings','plans','schemaWindow','progression','search','assets','assetUsages','images']);
const keeps=(query:Query)=>lasting.has(query.type)&&!query.fresh&&!('trial' in query&&query.trial);
const keyOf=({requestId:_,...query}:Query)=>JSON.stringify(query);
const most=500;

// The answers of one revision, as one reader may see them. A page that was
// open a moment ago is drawn from here in its first frame.
export class Answers{
  private items=new Map<string,{revision?:string|null}>();
  // Every record an answer spoke of, so the next page can begin with what is already known.
  private records=new Map<string,Summary>();
  private looks=new Map<string,Face>();
  private revision?:string;
  private turn=0;
  move(revision?:string){if(revision!==this.revision){this.revision=revision;this.clear()}}
  clear(){this.items.clear();this.records.clear();this.looks.clear();this.turn++}
  known(id:string):{item?:Summary,face?:Face}{return {item:this.records.get(id),face:this.looks.get(id)}}
  private put(key:string,answer:{revision?:string|null}){
    this.items.set(key,answer);
    if(this.items.size>most)this.items.delete(this.items.keys().next().value!);
  }
  private learn(query:Query,answer:object){
    if(query.type==='faces'){
      if(!query.targets)for(const face of (answer as {items:Face[]}).items)this.looks.set(face.ref.id,face);
      return;
    }
    const list=query.type==='page'?(answer as {items?:Summary[]}).items:query.type==='neighbors'||query.type==='around'?(answer as {nodes?:Summary[]}).nodes:undefined;
    for(const item of list??[])if(item.category)this.records.set(item.ref.id,item);
  }
  recall<Q extends Query>(query:Q,revision=this.revision):ResponseFor<Q>|undefined{
    if(!revision||revision!==this.revision||!keeps(query))return;
    const key=keyOf(query),found=this.items.get(key);
    if(found){this.items.delete(key);this.items.set(key,found)}
    if(found||query.type!=='faces'||query.targets)return found as ResponseFor<Q>|undefined;
    // How a record looks does not depend on what it was asked for with.
    const items=query.ids.flatMap(id=>this.looks.get(id)??[]);
    if(!items.length||items.length<query.ids.length)return;
    const made={revision,items};
    this.put(key,made);
    return made as unknown as ResponseFor<Q>;
  }
  // An answer asked for before the access changed is not kept after it.
  waiting(query:Query){
    const {turn}=this;
    return (answer:{revision?:string|null})=>{
      if(turn!==this.turn||!this.revision||answer.revision!==this.revision||!keeps(query))return;
      this.put(keyOf(query),answer);
      this.learn(query,answer);
    };
  }
}
export function remembering(client:SessionClient):SessionClient{
  const answers=new Answers(),coming=new Coming(id=>answers.known(id).item);
  return {...client,answers,coming,async query<Q extends Query>(query:Q,signal?:AbortSignal,slot?:string){
    const known=!slot&&!signal?.aborted&&answers.recall(query);
    if(known)return known;
    const keep=answers.waiting(query);
    try{
      const answer=await client.query(query,signal,slot);
      keep(answer as {revision?:string|null});
      return answer;
    }catch(error){
      // A cursor of a kept page is no longer known. Its page is asked for again.
      if(/CURSOR_EXPIRED/.test(String(error)))answers.clear();
      throw error;
    }
  }};
}
