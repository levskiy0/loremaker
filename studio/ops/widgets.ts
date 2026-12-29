import type {Predicate,Scalar} from '../host';
import type {Bucket,Widget,WidgetData,WidgetField,WidgetKind} from '../pages/types';
import {dateFields,guess,laneFields} from '../views/scheduleModel';
import {clauseOf,filterable,type Rule} from '../views/tableConfig';
import type {Binding} from '../views/rowModel';

export const kindNames:Record<WidgetKind,string>={count:'Number of records',sum:'Total',status:'Breakdown',trend:'Over time',list:'List',approvals:'Waiting for approval',graph:'Linked records'};
// Widths a widget can snap to, in twelfths of the page.
export const widths=[3,4,6,8,12];
const usual:Record<WidgetKind,number>={count:3,sum:3,status:6,trend:6,list:6,approvals:6,graph:6};
export const widthOf=(widget:Widget)=>{
  const wanted=widget.grid?.w||usual[widget.kind]||6;
  return widths.reduce((best,item)=>Math.abs(item-wanted)<Math.abs(best-wanted)?item:best);
};
export const resized=(widget:Widget,w:number):Widget=>({...widget,grid:{x:0,y:0,h:1,...widget.grid,w}});

export const numberFields=(columns:Binding[])=>columns.filter(column=>['integer','number','decimal'].includes(column.type));
export const shownFields=(columns:Binding[])=>columns.filter(column=>!['map','composite','markdown','list','image','file'].includes(column.type));
export const choiceFields=(columns:Binding[])=>columns.filter(column=>!!column.definition?.options);
// The host refuses a setting that a kind does not know, so each kind keeps its own.
const own:Record<WidgetKind,(keyof Widget)[]>={count:[],sum:['field','group'],status:['group'],trend:['date','interval','field','group'],list:['columns','sort'],graph:[],approvals:['field','pending','decisions','columns']};
const common:(keyof Widget)[]=['id','title','kind','binding','predicate','threshold','grid','destination','refresh','ttl'];
const waits=/^(?:pending|waiting|submitted|review|requested|new|to ?do|open)|ожида|соглас|провер|(?:^|\s)нов/i,yes=/approv|accept|paid|done|ready|согласован(?!и)|одобр|принят|готов/i,no=/reject|declin|refus|cancel|откл|отказ|отмен/i;
// Another kind or another category keeps what still fits and fills the gaps.
export function complete(widget:Widget,columns:Binding[]):Widget{
  const {kind}=widget,known=(key?:string)=>key!==undefined&&(['name','category','order'].includes(key)||columns.some(column=>column.key===key));
  const next=Object.fromEntries([...common,...own[kind]].filter(key=>widget[key]!==undefined).map(key=>[key,widget[key]])) as Widget;
  const pick=(key:'field'|'group'|'date',from:Binding[],needed:boolean)=>{
    if(!from.some(column=>column.key===next[key]))delete next[key];
    if(needed&&!next[key]&&from[0])next[key]=from[0].key;
  };
  if(kind==='sum'||kind==='trend')pick('field',numberFields(columns),kind==='sum');
  if(kind==='sum')pick('group',laneFields(columns),false);
  if(kind==='status'){const best=guess(columns).lanes;pick('group',[...columns.filter(column=>column.key===best),...laneFields(columns)],true)}
  if(kind==='trend'){pick('date',dateFields(columns),true);delete next.group;next.interval??='month'}
  if(kind==='list'){
    next.columns=(next.columns??shownFields(columns).slice(0,2).map(column=>column.key)).filter(known);
    if(next.sort&&!known(next.sort.field))delete next.sort;
  }
  if(kind==='approvals'){
    pick('field',choiceFields(columns),true);
    const options=columns.find(column=>column.key===next.field)?.definition?.options?.map(option=>typeof option==='string'?{key:option,name:option}:{key:option.key,name:option.name??option.key})??[];
    const valid=(key?:string)=>options.some(option=>option.key===key),like=(rule:RegExp)=>options.find(option=>rule.test(option.name))?.key;
    const pending=next.pending?.filter(valid);
    next.pending=pending?.length?pending:options.length?[like(waits)??options[0].key]:undefined;
    const approve=valid(next.decisions?.approve)?next.decisions!.approve:options.find(option=>yes.test(option.name)&&!next.pending?.includes(option.key))?.key??options.find(option=>!next.pending?.includes(option.key))?.key;
    const reject=valid(next.decisions?.reject)?next.decisions!.reject:like(no)??options.find(option=>option.key!==approve&&!next.pending?.includes(option.key))?.key;
    if(approve&&reject)next.decisions={approve,reject};else delete next.decisions;
    next.columns=next.columns?.filter(known)??shownFields(columns).filter(column=>column.key!==next.field).slice(0,2).map(column=>column.key);
  }
  return next;
}
// What still has to be chosen before the widget can show anything.
export function lacks(widget:Widget):string|undefined{
  const {kind,binding}=widget;
  if(binding.outbox||binding.connector)return;
  if(!binding.category)return 'Choose the records it shows.';
  if(kind==='sum'&&!widget.field)return 'These records have no number to add up.';
  if(kind==='status'&&!widget.group)return 'These records have no choice or link to group by.';
  if(kind==='trend'&&!widget.date)return 'These records have no date.';
  if(kind==='approvals'&&(!widget.field||!widget.pending?.length))return 'These records have no choice that could mean “waiting”.';
}
export const fresh=():string=>'w-'+crypto.randomUUID().slice(0,8);
// A useful first page: what there is, how it is divided, how it changes, what it costs.
export function starter(category:string,columns:Binding[]):Widget[]{
  const make=(kind:WidgetKind,extra:Partial<Widget>={})=>complete({id:fresh(),kind,binding:{category},...extra},columns);
  const numbers=numberFields(columns);
  return [make('count'),...numbers.slice(0,3).map(column=>make('sum',{field:column.key})),make('status'),make('trend'),
    ...choiceFields(columns).some(column=>column.definition!.options!.some(option=>waits.test(typeof option==='string'?option:option.name??option.key)))?[make('approvals')]:[],
    resized(make('list'),12)].filter(widget=>!lacks(widget));
}

export function titleOf(widget:Widget,category?:string,fields:Record<string,{name:string}>={}):string{
  if(widget.title)return widget.title;
  if(widget.binding.outbox)return 'External actions';
  if(widget.binding.connector)return 'Activity';
  const name=(key?:string)=>key&&(fields[key]?.name??undefined),by=widget.kind==='sum'?name(widget.field):widget.kind==='status'?name(widget.group):widget.kind==='trend'?name(widget.field)??name(widget.date):widget.kind==='approvals'?'waiting':widget.kind==='list'?'list':undefined;
  return [category??'Records',by].filter(Boolean).join(' · ');
}

// Money arrives as exact text and is never turned into a rounded number.
export function amount(value?:string|number,unit?:string):string{
  if(value===undefined||value==='')return '—';
  const [whole,part]=String(value).split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g,'\u202f')+(part?.replace(/0+$/,'')?'.'+part:'')+(unit?'\u00a0'+unit:'');
}
export const sizeOf=(bucket:Bucket,sum:boolean)=>sum?Number(bucket.sum??0):bucket.count;
export function periodName(key:string,interval:Widget['interval']='month'):string{
  if(interval==='year')return key;
  const date=new Date((key.length===7?key+'-01':key)+'T00:00');
  return date.toLocaleDateString(undefined,interval==='month'?{month:'short',year:'2-digit'}:{day:'numeric',month:'short'});
}
// Months without records are part of the picture. A very long gap is not filled.
export function filled(buckets:Bucket[],interval:Widget['interval']='month'):Bucket[]{
  if(buckets.length<2)return buckets;
  const found=new Map(buckets.map(bucket=>[String(bucket.key),bucket])),out:Bucket[]=[];
  const next=(key:string)=>{
    if(interval==='year')return String(+key+1).padStart(4,'0');
    const date=new Date((interval==='month'?key+'-01':key)+'T00:00:00Z');
    if(interval==='month')date.setUTCMonth(date.getUTCMonth()+1);else date.setUTCDate(date.getUTCDate()+(interval==='week'?7:1));
    return date.toISOString().slice(0,interval==='month'?7:10);
  };
  const last=String(buckets.at(-1)!.key);
  for(let key=String(buckets[0].key);key<=last;key=next(key)){
    out.push(found.get(key)??{key,label:key,count:0,...buckets[0].sum!==undefined&&{sum:'0'}});
    if(out.length>120)return buckets;
  }
  return out.length>=buckets.length?out:buckets;
}

// Does this record stand behind the bar that was clicked?
export type Slice={key:Scalar|null,label:string};
export function inSlice(widget:Widget,slice:Slice,values:Record<string,unknown>={}):boolean{
  const by=widget.kind==='trend'?widget.date:widget.group,value=by?values[by]:undefined;
  if(value===null||value===undefined)return slice.key===null;
  if(widget.kind!=='trend')return typeof value==='object'?(value as {ref?:{id:string}}).ref?.id===slice.key:value===slice.key;
  const text=String(value).slice(0,10),{interval='month'}=widget;
  if(interval==='week'){const date=new Date(text+'T00:00:00Z');date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);return date.toISOString().slice(0,10)===slice.key}
  return text.slice(0,{day:10,month:7,year:4}[interval])===slice.key;
}

// Conditions the simple filter can show. Anything else is kept untouched.
export function rulesFrom(predicate:unknown,columns:Binding[]):{rules:Rule[],rest:Predicate[]}{
  const root=predicate as {op?:string,clauses?:Predicate[]}|undefined;
  const clauses=!root?[]:root.op==='all'&&root.clauses?root.clauses:[root as Predicate],rules:Rule[]=[],rest:Predicate[]=[];
  clauses.forEach((clause,at)=>{
    const item=clause as {op:string,field?:string,value?:Scalar,values?:Scalar[],min?:number,max?:number};
    const field=columns.find(column=>'attributes.'+column.key===item.field&&filterable(column)),id='rule-'+at;
    const rule:Rule|undefined=!field?undefined:item.op==='in'?{id,field,values:item.values}:item.op==='eq'?{id,field,values:[item.value!]}:
      item.op==='range'?{id,field,min:item.min===undefined?undefined:String(item.min),max:item.max===undefined?undefined:String(item.max)}:item.op==='contains'?{id,field,text:String(item.value)}:undefined;
    if(rule&&clauseOf(rule))rules.push(rule);else rest.push(clause);
  });
  return {rules,rest};
}
export function predicateOf(rules:Rule[],rest:Predicate[]):Predicate|undefined{
  const clauses=[...rules.flatMap(rule=>clauseOf(rule)??[]),...rest];
  return clauses.length?{op:'all',clauses}:undefined;
}
export const reasons:Record<string,string>={FIELD:'The field it was built on is gone or closed to you.',CATEGORY:'These records are gone or closed to you.',FIELD_TYPE:'The field has another type now.',
  TOO_LARGE:'There are too many records to count exactly. Narrow it with a filter.',CONNECTOR:'This connection is not set up on this computer.'};
export const levels={warn:'Needs attention',critical:'Critical'} as const;
export type Answer=WidgetData & {fields?:Record<string,WidgetField>,lastSuccess?:number|null,schedule?:{owner:string,every?:string,next?:string}|null};
