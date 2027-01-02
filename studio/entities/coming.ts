import type {EditField,Face,Graph,Operation,Query,Summary} from '../host';
import type {Entity} from './Drafts';

type Edit={id:string,change:(doc:Entity)=>Entity};
type Whole=Record<string,unknown>&{id:string,kind?:string};
type Known=(id:string)=>Summary|undefined;
// `from` is the place in the line of revisions that first holds the edit.
// `whole` is what a save is about to write: a full text, or nothing for a removed record.
type Item={edits:Edit[],whole?:Map<string,Whole|undefined>,base:number,from?:number};
// A page kept on screen can still speak of the revision before the save.
const linger=30_000;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const looks=['mark','symbol','art','asset'] as const;

// Edits of this window that the project has not answered with yet. They are laid
// over every answer, so the graph, the tree and the panel all show an edit in the
// next frame, and the files follow in their own time.
export class Coming{
  private items:Item[]=[];
  private line:string[]=[];
  private turn=0;
  private listeners=new Set<()=>void>();
  private laid=new WeakMap<object,{turn:number,key:string,answer:object}>();
  private names=new WeakMap<Item,number>();
  private asked=new WeakMap<object,{query:Query,answer:object}>();
  private count=0;
  constructor(private known:Known=()=>undefined){}
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener)}};
  now=()=>this.turn;
  private tell(){this.turn++;for(const listener of [...this.listeners])listener()}
  move(revision?:string){if(revision&&this.line.at(-1)!==revision)this.line.push(revision)}
  // Returns what to call once the save is over: with its revision, or with nothing when it failed.
  add(edits:Edit[]){return this.put({edits,base:this.line.length-1})}
  // The texts a save writes. Edits that gathered into it are laid already, so
  // `known` ones only say which lists the records belong to.
  // A step back is `last`: it goes over everything that is on screen when it is taken.
  write(ops:Operation[],known=false,last=false){
    const whole=new Map<string,Whole|undefined>();
    for(const op of ops)if(op.op==='put')whole.set(op.doc.id,op.doc as Whole);else if(op.op==='remove')whole.set(op.id,undefined);
    const edits=known?[]:[...whole].flatMap(([id,doc])=>doc?[{id,change:()=>doc as unknown as Entity}]:[]);
    return this.put({edits,whole,base:this.line.length-1},last);
  }
  private put(item:Item,last=false){
    this.names.set(item,this.count++);
    // An edit still waiting for its turn is newer than the save that runs.
    const at=item.whole&&!last?this.items.findIndex(other=>other.from===undefined):-1;
    if(at<0)this.items.push(item);else this.items.splice(at,0,item);
    this.tell();
    const drop=()=>{this.items=this.items.filter(other=>other!==item);this.tell()};
    return (revision?:string)=>{
      if(revision===undefined){drop();return}
      const at=this.line.lastIndexOf(revision),now=this.line.length-1;
      // The project may go on to a later revision without naming this one.
      item.from=at>item.base?at:now>item.base?now:now+1;
      this.tell();
      setTimeout(drop,linger);
    };
  }
  // The same answer, or a copy of it with the edits it does not hold yet.
  lay<T extends object>(query:Query,answer:T):T{
    this.asked.set(answer,{query,answer});
    if(!this.items.length)return answer;
    const before=this.laid.get(answer);
    if(before?.turn===this.turn)return before.answer as T;
    const at=this.line.lastIndexOf((answer as {revision?:string}).revision??'');
    const items=this.items.filter(item=>item.from===undefined||at<item.from);
    const key=items.map(item=>this.names.get(item)).join();
    const next=before?.key===key?before.answer:items.length?over(query,answer,changesOf(items),new Map(items.flatMap(item=>[...item.whole??[]])),this.known):answer;
    this.laid.set(answer,{turn:this.turn,key,answer:next});
    this.asked.set(next,{query,answer});
    return next as T;
  }
  // An answer that stays on screen while it is read again still takes newer edits.
  again<T>(shown:T):T{
    const source=shown&&typeof shown==='object'?this.asked.get(shown):undefined;
    return source?this.lay(source.query,source.answer) as T:shown;
  }
}
type Change=(doc:Entity)=>Entity;
function changesOf(items:Item[]){
  const all=new Map<string,Change[]>();
  for(const item of items)for(const {id,change} of item.edits)all.set(id,[...all.get(id)??[],change]);
  return all;
}
// An answer holds a part of a record. A change that needs the rest waits for the project.
function apply(doc:object,changes:Change[]){
  return changes.reduce((now,change)=>{try{return change(structuredClone(now))}catch{return now}},doc as Entity);
}
const nothing=(value:unknown)=>value??null;
// A moved record leaves one list and joins another. A removed one leaves them all.
function placed(query:Query&{type:'page'},answer:object,whole:Map<string,Whole|undefined>,known:Known){
  const list=(answer as {items:Summary[]}).items,{next}=answer as {next?:string|null};
  const fits=(doc:Whole)=>(query.parent===undefined||nothing(doc.parent)===query.parent)&&
    (query.category===undefined||doc.category===query.category)&&(query.folder===undefined||nothing(doc.folder)===query.folder);
  const plain=query.parent!==undefined||query.category!==undefined||query.folder!==undefined;
  const stays=list.filter(item=>{const id=item.ref.id,doc=whole.get(id);return !whole.has(id)||!!doc&&(!plain||doc.kind!=='entity'||fits(doc))});
  const come=plain&&query.ordered&&!next&&!query.cursor?[...whole].flatMap(([id,doc])=>{
    const item=doc?.kind==='entity'&&fits(doc)&&!list.some(other=>other.ref.id===id)?known(id):undefined;
    return item?[{...item,name:doc!.name as string,category:doc!.category as string,parent:doc!.parent as string,order:doc!.order as number}]:[];
  }):[];
  if(!come.length)return stays.length===list.length?answer:{...answer,items:stays};
  const at=(item:Summary)=>item.order??0;
  return {...answer,items:[...stays,...come].sort((a,b)=>at(a)-at(b)||(a.ref.id<b.ref.id?-1:1))};
}
type Shelf={id:string,name:string,total:number};
function over(query:Query,answer:object,changes:Map<string,Change[]>,whole:Map<string,Whole|undefined>,known:Known):object{
  const mine=(id:string)=>changes.get(id);
  const summary=(item:Summary):Summary=>{
    const edits=mine(item.ref.id);
    if(!edits)return item;
    const {name,tags}=apply({id:item.ref.id,name:item.name,tags:item.tags},edits);
    return same([name,tags],[item.name,item.tags])?item:{...item,name,tags};
  };
  // The list itself stays when none of it changed, so nothing is drawn for nothing.
  const each=<T>(list:T[]|undefined,step:(item:T)=>T)=>{
    const next=list?.map(step);
    return next?.some((item,i)=>item!==list![i])?next:undefined;
  };
  if(query.type==='get'){
    const edits=mine(query.ref.id),{header,item}=answer as {header?:object,item:Summary};
    if(!edits)return answer;
    if(!header)return {...answer,item:summary(item)};
    const {body:_,...next}=apply(header,edits) as Entity&{body?:string};
    return same(next,header)?answer:{...answer,header:next,item:{...item,name:next.name,tags:next.tags}};
  }
  if(query.type==='sheet'){
    const edits=mine(query.ref.id),{sheet}=answer as {sheet?:Record<string,unknown>};
    if(!edits||!sheet)return answer;
    const doc=apply({id:query.ref.id,...sheet},edits) as unknown as Record<string,unknown>,next:Record<string,unknown>={ref:sheet.ref};
    for(const key of ['name','order','view','cohort','drawing'])if(doc[key]!==undefined)next[key]=doc[key];
    for(const key of ['placements','links'])next[key]=doc[key]??[];
    return same(next,sheet)?answer:{...answer,sheet:next};
  }
  if(query.type==='faces'){
    const items=each((answer as {items:Face[]}).items,face=>{
      const edits=mine(face.ref.id),group=whole.get(face.category);
      if(group&&typeof group.name==='string'&&group.name!==face.categoryName)face={...face,categoryName:group.name};
      if(!edits||face.ref.id===face.category)return face;
      const old={id:face.ref.id,mark:face.mark,symbol:face.symbol,art:face.art,asset:face.asset},doc=apply(old,edits) as unknown as Face;
      // Without a picture of its own it takes the one of its category, which only the project knows.
      const bare=looks.slice(1).every(key=>doc[key]===undefined),next=bare?{mark:doc.mark}:{mark:doc.mark,symbol:doc.symbol,art:doc.art,asset:doc.asset};
      return Object.entries(next).every(([key,value])=>same(value,face[key as 'mark']))?face:{...face,...next};
    });
    return items?{...answer,items}:answer;
  }
  if(query.type==='editFields'){
    const ids=[...changes.keys()],shown=(answer as {items:EditField[]}).items;
    let items=shown;
    for(const id of ids){
      if(!shown.some(item=>item.values[id]))continue;
      const own=Object.fromEntries(shown.flatMap(({field,values:{[id]:value}})=>value?.explicit&&!value.truncated?[[field.key,value.state==='needs_review'?value.raw:value.value]]:[]));
      const next=apply({id,attributes:own},mine(id)!).attributes??{};
      items=items.map(item=>{
        const key=item.field.key,now=item.values[id];
        if(!now||now.truncated||same(next[key],own[key]))return item;
        const value=next[key]!==undefined?{state:'valid' as const,explicit:true,value:next[key]}:item.field.default!==undefined?
          {state:'valid' as const,explicit:false,value:item.resolvedDefault??item.field.default}:{state:item.field.required?'missing_required' as const:'unset' as const,explicit:false};
        return {...item,values:{...item.values,[id]:value}};
      });
    }
    return items===shown?answer:{...answer,items};
  }
  if(query.type==='definitions'){
    const items=each((answer as {items:{ref:{id:string},name?:string}[]}).items,item=>{
      const doc=whole.get(item.ref.id);
      return doc&&typeof doc.name==='string'&&doc.name!==item.name?{...item,name:doc.name}:item;
    });
    return items?{...answer,items}:answer;
  }
  if(query.type==='folders'){
    const root=[...whole.values()].find(doc=>doc?.kind==='project');
    if(!root)return answer;
    const old=(answer as {folders?:Shelf[]}).folders??[],totals=new Map(old.map(item=>[item.id,item.total]));
    return {...answer,folders:((root.folders??[]) as Shelf[]).map(item=>({...item,total:totals.get(item.id)??0}))};
  }
  const list=answer as {items?:Summary[],nodes?:Summary[]};
  if(query.type==='page'){const items=each(list.items,summary);return placed(query,items?{...answer,items}:answer,whole,known)}
  if(query.type==='search'){const items=each(list.items,summary);return items?{...answer,items}:answer}
  if(query.type==='neighbors'||query.type==='around'||query.type==='links'){
    const graph=answer as Graph,gone=(id:string)=>whole.has(id)&&!whole.get(id);
    const nodes=each(list.nodes,summary)??graph.nodes,left=nodes.filter(item=>!gone(item.ref.id)),edges=graph.edges.filter(edge=>!gone(edge.source.id)&&!gone(edge.target.id));
    return left.length===graph.nodes.length&&edges.length===graph.edges.length&&nodes===graph.nodes?answer:
      {...answer,nodes:left,edges:edges.length===graph.edges.length?graph.edges:edges};
  }
  return answer;
}
