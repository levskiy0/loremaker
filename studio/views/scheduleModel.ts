import type {Ref} from '../host';
import type {WidgetField} from '../pages/types';
import type {Binding} from './rowModel';

// Days are text. Counting them in UTC keeps summer time out of the way.
const utc=(day:string)=>Date.parse(day.slice(0,10)+'T00:00:00Z');
export const daysBetween=(from:string,to:string)=>Math.round((utc(to)-utc(from))/864e5);
export function addDays(day:string,count:number){
  const date=new Date(utc(day)+count*864e5);
  return Number.isFinite(+date)&&date.getUTCFullYear()<=9999&&date.getUTCFullYear()>0?date.toISOString().slice(0,10)+day.slice(10):day;
}
export const today=()=>{const now=new Date();return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')};
export const dayName=(day:string,year=false)=>new Date(day.slice(0,10)+'T00:00').toLocaleDateString(undefined,{day:'numeric',month:'short',...year&&{year:'numeric'}});

export type Bar={start?:string,end?:string};
const longest=3650,firstDay='0001-01-01';
// The days a timeline shows: every bar with some room, but never centuries.
export function span(bars:Bar[],now:string,room=21){
  const days=bars.flatMap(bar=>[bar.start,bar.end].filter((day):day is string=>!!day).map(day=>day.slice(0,10)<firstDay?firstDay:day.slice(0,10))).sort();
  const begin=days[0]??now,end=days.at(-1)??now;
  // The calendar has a first and a last year. Near them there is less room.
  let from=daysBetween(firstDay,begin)<room?firstDay:addDays(begin,-room),to=addDays(end,Math.min(room,daysBetween(end,'9999-12-31')));
  if(daysBetween(from,to)<120){to=addDays(from,120);if(daysBetween(from,to)<120){to='9999-12-31';from=addDays(to,-120)}}
  if(daysBetween(from,to)>longest){
    from=now>from&&now<to?addDays(now,-longest/5):from;
    to=addDays(from,longest);
  }
  return {from,to};
}
export type Scale='week'|'month'|'year';
export const scales:Record<Scale,{name:string,width:number}>={week:{name:'Weeks',width:26},month:{name:'Months',width:8},year:{name:'Years',width:2.2}};
// Where the lines of the header stand, and what they say.
export function ticks(from:string,to:string,by:'day'|Scale):{at:string,label:string}[]{
  const found:{at:string,label:string}[]=[];
  for(let day=from,before='';day<=to&&day!==before;before=day,day=addDays(day,1)){
    const date=new Date(utc(day)),first=date.getUTCDate()===1;
    if(by==='week'?date.getUTCDay()===1:by==='month'?first:by==='year'?first&&!date.getUTCMonth():true)found.push({at:day,
      label:by==='year'?String(date.getUTCFullYear()):by==='month'?date.toLocaleDateString(undefined,{month:'short',timeZone:'UTC',...!date.getUTCMonth()&&{year:'numeric'}}):String(date.getUTCDate())});
  }
  return found;
}

export const laneFields=(columns:Binding[])=>columns.filter(column=>!!column.definition?.options||['enum','reference','boolean','key'].includes(column.type));
export const dateFields=(columns:Binding[])=>columns.filter(column=>column.type==='date'||column.type==='datetime');
export function guess(columns:Binding[]):{lanes?:string,start?:string,end?:string}{
  const lanes=laneFields(columns),dates=dateFields(columns);
  const begin=dates.find(column=>/start|begin|from|начал|старт/i.test(column.key+' '+column.label))??dates[0];
  return {lanes:(lanes.find(column=>column.definition?.options||column.type==='enum')??lanes.find(column=>column.type==='reference')??lanes[0])?.key,
    start:begin?.key,end:dates.find(column=>column!==begin)?.key};
}

export type Lane={id:string,name:string,value:unknown};
export const unset='';
const isLink=(value:unknown):value is {ref:Ref,name?:string}=>!!value&&typeof value==='object'&&'ref' in value;
// The column a value stands in. "No" and "nothing was written" are different.
export const laneOf=(value:unknown)=>value===null||value===undefined||value===''?unset:isLink(value)?value.ref.id:typeof value==='boolean'?value?':yes':':no':String(value);
export function lanesOf(field:WidgetField,rows:Record<string,unknown>[],key:string,known:{ref:Ref,name?:string}[]=[]):Lane[]{
  const lanes:Lane[]=field.type==='boolean'?[{id:':yes',name:'Yes',value:true},{id:':no',name:'No',value:false}]:
    field.options?.map(option=>({id:option.key,name:option.label,value:option.key}))??[];
  for(const value of [...known,...rows.map(row=>row[key])]){
    const id=laneOf(value);
    if(id!==unset&&!lanes.some(lane=>lane.id===id))lanes.push(isLink(value)?{id,name:value.name??'Untitled',value:value.ref}:{id,name:String(value),value});
  }
  if(rows.some(row=>laneOf(row[key])===unset))lanes.push({id:unset,name:'Not set',value:undefined});
  return lanes;
}
// One value the way a person would write it on a card.
export function readable(value:unknown,field?:WidgetField):string{
  if(value===null||value===undefined||value==='')return '';
  if(isLink(value))return value.name??'Untitled';
  if(typeof value==='boolean')return value?field?.name??'Yes':'';
  if(field?.options)return field.options.find(option=>option.key===value)?.label??String(value);
  if(field?.type==='date'||field?.type==='datetime')return dayName(String(value));
  if(typeof value==='number'||field?.type==='decimal'){
    const [whole,part]=String(value).split('.');
    return whole.replace(/\B(?=(\d{3})+$)/g,'\u202f')+(part?'.'+part:'')+(field?.unit?'\u00a0'+field.unit:'');
  }
  return Array.isArray(value)?value.map(item=>readable(item)).filter(Boolean).join(', '):typeof value==='object'?'':String(value);
}
