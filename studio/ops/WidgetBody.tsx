import type React from 'react';
import {CircleAlert,TriangleAlert,Unplug} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Glyph} from '../entities/Picture';
import {useFaces} from '../entities/data';
import {readable} from '../views/scheduleModel';
import type {Bucket,Widget,WidgetItem} from '../pages/types';
import {amount,filled,levels,periodName,reasons,sizeOf,type Answer,type Slice} from './widgets';

export type Act={open:(record:string)=>void,drill:(slice?:Slice)=>void,decide?:(item:WidgetItem,answer:string,label:string)=>void,review:(id:string)=>void};
const time=(at:number|string)=>new Date(at).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});

export function Unavailable({reason,children}:{reason?:string,children?:React.ReactNode}){
  return <p role="status" className="lw-note"><TriangleAlert size={15}/><span>{reasons[reason??'']??'This cannot be shown right now.'} {children}</span></p>;
}
export function WidgetBody({widget,data,act,editable,busy}:{widget:Widget,data:Answer,act:Act,editable:boolean,busy?:string}){
  if(data.state==='unavailable')return <Unavailable reason={data.reason}/>;
  const {kind}=widget;
  if(kind==='count'||kind==='sum')return <>
    <button type="button" className="lw-number" title="Show the records" onClick={()=>act.drill()}><strong>{kind==='sum'?amount(data.sum):amount(data.total)}{kind==='sum'&&data.unit&&<> <small>{data.unit}</small></>}</strong></button>
    {kind==='sum'&&!!data.missing&&<small className="lw-muted">{data.missing} without a value</small>}
    {kind==='sum'&&!!data.buckets?.length&&<Bars widget={widget} data={data} sum act={act}/>}</>;
  if(kind==='status')return <Bars widget={widget} data={data} act={act}/>;
  if(kind==='trend')return <Trend widget={widget} data={data} act={act}/>;
  if(widget.binding.outbox)return <Actions items={data.items??[]} act={act}/>;
  if(widget.binding.connector)return <Activity data={data} act={act}/>;
  return <Items widget={widget} data={data} act={act} editable={editable} busy={busy}/>;
}
export function Level({level}:{level?:Answer['level']}){
  if(!level||level==='ok')return null;
  return <span className="lw-level" data-level={level}>{level==='critical'?<CircleAlert size={14}/>:<TriangleAlert size={14}/>}{levels[level]}</span>;
}

const label=(bucket:Bucket)=>bucket.key===null?'Not set':bucket.key===true?'Yes':bucket.key===false?'No':bucket.label??String(bucket.key);
// Every bar carries its own name and number, so color says nothing alone.
function Bars({data,sum,act}:{widget:Widget,data:Answer,sum?:boolean,act:Act}){
  const buckets=data.buckets??[],most=Math.max(...buckets.map(bucket=>Math.abs(sizeOf(bucket,!!sum))),0);
  if(!buckets.length)return <p className="lw-none">Nothing here yet.</p>;
  return <ul className="lw-bars">{buckets.map(bucket=>{
    const size=sizeOf(bucket,!!sum),text=sum?amount(bucket.sum,data.unit):amount(bucket.count);
    return <li key={String(bucket.key)}><button type="button" disabled={!bucket.count} data-none={!bucket.count||undefined} title={label(bucket)+' · '+text+(sum?' · '+bucket.count+' records':'')} onClick={()=>act.drill({key:bucket.key,label:label(bucket)})}>
      <span>{label(bucket)}</span><b>{text}</b><i><i data-minus={size<0||undefined} style={{width:most?Math.max(Math.abs(size)/most*100,size?1.5:0)+'%':0}}/></i></button></li>;
  })}{data.truncated&&<li><small className="lw-muted">Only the first groups are shown.</small></li>}</ul>;
}
function Trend({widget,data,act}:{widget:Widget,data:Answer,act:Act}){
  const sum=!!widget.field,buckets=filled(data.buckets??[],widget.interval);
  if(!buckets.length)return <p className="lw-none">{data.undated?'None of these records has a date yet.':'Nothing here yet.'}</p>;
  const sizes=buckets.map(bucket=>sizeOf(bucket,sum)),top=Math.max(...sizes,0),low=Math.min(...sizes,0),range=top-low||1;
  const peak=sizes.indexOf(top),every=Math.ceil(buckets.length/6);
  return <><div className="lw-trend" role="group" aria-label="Chart" style={{'--lw-zero':-low/range*100+'%'} as React.CSSProperties}>
    {buckets.map((bucket,at)=>{
      const value=sum?amount(bucket.sum,data.unit):amount(bucket.count),name=periodName(String(bucket.key),widget.interval),size=sizes[at];
      return <button type="button" key={String(bucket.key)} aria-label={name+': '+value} disabled={!bucket.count} onClick={()=>act.drill({key:bucket.key,label:name})}>
        <span className="lw-column"><i data-minus={size<0||undefined} style={{height:Math.abs(size)/range*100+'%',bottom:(size<0?(size-low)/range:-low/range)*100+'%'}}/></span>
        <em data-side={at<buckets.length/3?'start':at>buckets.length*2/3?'end':undefined}><b>{value}</b>{name}</em>
        {at===peak&&top>0&&<strong data-side={value.length<5?undefined:at<buckets.length/3?'start':at>buckets.length*2/3?'end':undefined}>{value}</strong>}
        <small>{at%every?'':name}</small></button>;
    })}</div>
    {!!data.undated&&<small className="lw-muted">{data.undated} without a date</small>}</>;
}
function Items({widget,data,act,editable,busy}:{widget:Widget,data:Answer,act:Act,editable:boolean,busy?:string}){
  const items=data.items??[],{faces}=useFaces(items.map(item=>item.ref.id)),columns=widget.columns??[],{decisions}=widget;
  if(!items.length)return <p className="lw-none">{widget.kind==='approvals'?'Nothing waits for a decision.':'Nothing here yet.'}</p>;
  const answer=(key:string)=>data.fields?.[widget.field!]?.options?.find(option=>option.key===key)?.label??key;
  return <div className="lw-scroll"><table className="lw-table"><thead><tr><th scope="col">Name</th>{columns.map(key=><th key={key} scope="col" data-number={numeric(data.fields?.[key]?.type)||undefined}>{data.fields?.[key]?.name??''}</th>)}{decisions&&editable&&<th scope="col" aria-label="Decision"/>}</tr></thead>
    <tbody>{items.map(item=>{
      const {ref:{id},name='Untitled'}=item,face=faces.get(id);
      return <tr key={id} onClick={()=>act.open(id)}><th scope="row"><button type="button" onClick={event=>{event.stopPropagation();act.open(id)}}>{face&&(face.asset||face.symbol||face.art!==undefined)&&<Glyph face={face}/>}<span>{name}</span></button></th>
        {columns.map(key=><td key={key} data-number={numeric(data.fields?.[key]?.type)||undefined}>{readable(item.values?.[key],data.fields?.[key])||'—'}</td>)}
        {decisions&&editable&&<td className="lw-decide" onClick={event=>event.stopPropagation()}><Button variant="secondary" disabled={busy===id} aria-label={answer(decisions.approve)+': '+name} onClick={()=>act.decide?.(item,decisions.approve,answer(decisions.approve))}>{answer(decisions.approve)}</Button>
          <Button disabled={busy===id} aria-label={answer(decisions.reject)+': '+name} onClick={()=>act.decide?.(item,decisions.reject,answer(decisions.reject))}>{answer(decisions.reject)}</Button></td>}</tr>;
    })}</tbody></table>{(data.total??0)>items.length&&<Button className="lw-all" onClick={()=>act.drill()}>Show all {amount(data.total)}</Button>}</div>;
}
const numeric=(type?:string)=>!!type&&['integer','number','decimal'].includes(type);

export const actionStates={pending:'Waits for you',rejected:'Declined',dispatching:'Being sent',succeeded:'Done',failed:'Not done',unknown:'Delivery unknown'} as const;
function Actions({items,act}:{items:WidgetItem[],act:Act}){
  if(!items.length)return <p className="lw-none">No action waits for a decision.</p>;
  return <ul className="lw-list">{items.map(item=>{
    const action=item.action as {actionId?:string,target?:string}|undefined,state=item.state as keyof typeof actionStates;
    return <li key={item.id}><button type="button" onClick={()=>act.review(item.id!)}><strong>{action?.actionId?.replaceAll('-',' ')}</strong><span>{action?.target}</span><small data-state={state}>{actionStates[state]}</small></button></li>;
  })}</ul>;
}
function Activity({data,act}:{data:Answer,act:Act}){
  const {schedule}=data,items=(data.items??[]) as (WidgetItem & {summary?:string,sourceTime?:string,state?:string})[];
  return <>{data.state==='disconnected'&&<p role="status" className="lw-note"><Unplug size={15}/><span>The connection is down.{data.lastSuccess?' This is what was known on '+time(data.lastSuccess)+'.':''}</span></p>}
    {data.state==='unknown'&&<p className="lw-none">Nothing has been received yet.</p>}
    <ul className="lw-list">{items.map(item=><li key={item.ref.id}><button type="button" onClick={()=>act.open(item.ref.id)}><strong>{item.summary??item.name??'Activity'}</strong>{item.sourceTime&&<span>{time(item.sourceTime)}</span>}{item.state==='stale'&&<small>Out of date</small>}</button></li>)}</ul>
    {schedule&&<small className="lw-muted">Runs by {schedule.owner}{schedule.every?' · '+schedule.every:''}{schedule.next?' · next '+(Number.isNaN(Date.parse(schedule.next))?schedule.next:time(schedule.next)):''}</small>}
    {data.state==='ok'&&!!data.lastSuccess&&<small className="lw-muted">Received {time(data.lastSuccess)}</small>}</>;
}
