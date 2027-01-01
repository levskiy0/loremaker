import type {Query,ResponseFor,SessionClient} from '../host';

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
  private revision?:string;
  private turn=0;
  move(revision?:string){if(revision!==this.revision){this.revision=revision;this.clear()}}
  clear(){this.items.clear();this.turn++}
  recall<Q extends Query>(query:Q,revision=this.revision):ResponseFor<Q>|undefined{
    if(!revision||revision!==this.revision||!keeps(query))return;
    const key=keyOf(query),found=this.items.get(key);
    if(found){this.items.delete(key);this.items.set(key,found)}
    return found as ResponseFor<Q>|undefined;
  }
  // An answer asked for before the access changed is not kept after it.
  waiting(query:Query){
    const {turn}=this;
    return (answer:{revision?:string|null})=>{
      if(turn!==this.turn||!this.revision||answer.revision!==this.revision||!keeps(query))return;
      this.items.set(keyOf(query),answer);
      if(this.items.size>most)this.items.delete(this.items.keys().next().value!);
    };
  }
}
export function remembering(client:SessionClient):SessionClient{
  const answers=new Answers();
  return {...client,answers,async query<Q extends Query>(query:Q,signal?:AbortSignal,slot?:string){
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
