import {useHand} from '../kit/useHand';
import {useLayoutEffect,useMemo,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import {CalendarPlus} from 'lucide-react';
import {Button} from '../kit/Controls';
import {addDays,dayName,daysBetween,scales,span,ticks,today,type Scale} from './scheduleModel';
import {useSheetDrag} from './TableTools';
import './schedule.css';

export type Span={id:string,name:string,start?:string,end?:string,icon?:ReactNode,group?:string,tone?:string,note?:string};
type Dates={start?:string,end?:string};
type Props={items:Span[],scale:Scale,editable:boolean,ends:boolean,selected?:string,onOpen:(id:string)=>void,onChange:(id:string,dates:Dates)=>void};

// Bars over days. A bar moves as a whole or by either end.
export function Timeline({items,scale,editable,ends,selected,onOpen,onChange}:Props){
  const area=useRef<HTMLDivElement>(null),dropped=useRef(false);
  useSheetDrag(area);
  const [drag,setDrag,held]=useHand<{id:string,part:'whole'|'start'|'end',by:number}|undefined>(undefined);
  const origin=useRef<{pointer:number,x:number}>(undefined);
  const now=today(),width=scales[scale].width;
  const dated=items.filter(item=>item.start||item.end),undated=items.filter(item=>!item.start&&!item.end);
  // While a bar is in the hand the days under it must not run away.
  const shown=span(dated.map(({start,end})=>({start,end})),now);
  const kept=useRef(shown);
  if(shown.from<kept.current.from||shown.to>kept.current.to)kept.current={from:shown.from<kept.current.from?shown.from:kept.current.from,to:shown.to>kept.current.to?shown.to:kept.current.to};
  const range=daysBetween(kept.current.from,kept.current.to)>3700?shown:kept.current;
  const total=daysBetween(range.from,range.to)+1,left=(day:string)=>daysBetween(range.from,day)*width;
  const major=useMemo(()=>ticks(range.from,range.to,scale==='year'?'year':'month'),[range.from,range.to,scale]);
  const minor=useMemo(()=>scale==='year'?ticks(range.from,range.to,'month'):ticks(range.from,range.to,'week'),[range.from,range.to,scale]);
  const first=dated.map(item=>item.start??item.end!).sort()[0];
  useLayoutEffect(()=>{
    const box=area.current;
    if(!box)return;
    const inside=dated.some(item=>(item.start??item.end!)<=now&&(item.end??item.start!)>=now);
    box.scrollLeft=Math.max(0,left(inside||!first?now:first)-box.clientWidth*.25);
  },[scale,!!first]);
  function shifted(item:Span,part:'whole'|'start'|'end',by:number):Dates{
    const start=item.start??item.end!,end=item.end??item.start!;
    if(part==='whole')return {...item.start&&{start:addDays(item.start,by)},...item.end&&{end:addDays(item.end,by)}};
    if(part==='start'){const next=addDays(start,by);return {start:next>end?end.slice(0,10)+start.slice(10):next,...item.end&&{end:item.end}}}
    const next=addDays(end,by);
    return {start:item.start??start,end:next<start?start.slice(0,10)+end.slice(10):next};
  }
  const places=(item:Span)=>drag?.id===item.id?{...item,...shifted(item,drag.part,drag.by)}:item;
  function down(event:PointerEvent<HTMLElement>,id:string,part:'whole'|'start'|'end'){
    dropped.current=false;
    if(!editable||event.button)return;
    event.stopPropagation();
    if(event.pointerType==='touch'&&part==='whole')return;
    event.currentTarget.setPointerCapture(event.pointerId);
    origin.current={pointer:event.pointerId,x:event.clientX};
    setDrag({id,part,by:0});
  }
  function move(event:PointerEvent<HTMLElement>){
    const drag=held.current;
    if(!drag||origin.current?.pointer!==event.pointerId)return;
    const by=Math.round((event.clientX-origin.current.x)/width);
    if(by!==drag.by)setDrag({...drag,by});
  }
  function up(event:PointerEvent<HTMLElement>){
    const drag=held.current;
    if(!drag||origin.current?.pointer!==event.pointerId)return;
    const item=items.find(item=>item.id===drag.id);
    dropped.current=Math.abs(event.clientX-origin.current.x)>4;
    origin.current=undefined;setDrag(undefined);
    if(item&&drag.by)onChange(item.id,shifted(item,drag.part,drag.by));
  }
  const cancel=()=>{origin.current=undefined;setDrag(undefined)};
  const groups=[...new Set(dated.map(item=>item.group))];
  const text=(item:Dates)=>item.start&&item.end&&item.start.slice(0,10)!==item.end.slice(0,10)?dayName(item.start)+' – '+dayName(item.end,true):dayName((item.start??item.end)!,true);
  return <div className="lz-page"><div ref={area} className="lz-area" data-dragging={!!drag||undefined}>
    <div className="lz-sheet" style={{width:total*width+(scale==='year'?0:0)}}>
      <div className="lz-days" aria-hidden="true">{major.map(tick=><span key={tick.at} style={{left:left(tick.at)}}>{tick.label}</span>)}
        {scale!=='year'&&minor.map(tick=><small key={tick.at} style={{left:left(tick.at)}}>{tick.label}</small>)}</div>
      <div className="lz-lines" aria-hidden="true">{minor.map(tick=><i key={tick.at} style={{left:left(tick.at)}}/>)}{major.map(tick=><b key={tick.at} style={{left:left(tick.at)}}/>)}
        {now>=range.from&&now<=range.to&&<em style={{left:left(now)+width/2}}><span>Today</span></em>}</div>
      {groups.map(group=><section key={group??''} aria-label={group??'Timeline'}>{groups.length>1&&<h3><span>{group??'Not set'}</span></h3>}
        <ul>{dated.filter(item=>item.group===group).map(item=>{
          const place=places(item),from=place.start??place.end!,to=place.end??place.start!,broken=to<from,x=left(broken?to:from),size=(Math.abs(daysBetween(from,to))+1)*width,short=size<item.name.length*7.4+30;
          return <li key={item.id} data-tone={broken?'late':item.tone} aria-current={selected===item.id||undefined} data-held={drag?.id===item.id||undefined}>
            <span className="lz-bar" data-short={short||undefined} style={{left:x,width:Math.max(size,10)}}>
              <button type="button" aria-label={item.name+', '+text(place)} title={item.name+' · '+text(place)+(broken?' · ends before it starts':'')} aria-keyshortcuts={editable?'ArrowLeft ArrowRight'+(ends?' Shift+ArrowLeft Shift+ArrowRight':''):undefined}
                onPointerDown={event=>down(event,item.id,'whole')} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
                onClick={()=>{if(dropped.current){dropped.current=false;return}onOpen(item.id)}}
                onKeyDown={event=>{
                  const step={ArrowLeft:-1,ArrowRight:1}[event.key];
                  if(event.key==='Escape'&&drag){event.stopPropagation();cancel()}
                  if(!step||!editable||event.shiftKey&&!ends)return;
                  event.preventDefault();
                  onChange(item.id,shifted(item,event.shiftKey?'end':'whole',step));
                }}><span>{item.icon}<strong>{item.name}</strong></span></button>
              {editable&&ends&&(['start','end'] as const).map(part=><i key={part} data-part={part} title={part==='start'?'Drag to change the start':'Drag to change the end'}
                onPointerDown={event=>down(event,item.id,part)} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}/>)}
              {drag?.id===item.id&&<output>{text(place)}</output>}</span></li>;
        })}</ul></section>)}
      {!dated.length&&<p className="lz-none" style={{left:0}}>Nothing has dates yet.{undated.length?' Put the records below on the line.':''}</p>}
    </div></div>
    {!!undated.length&&<section className="lz-undated" aria-label="Without dates"><h3>Without dates <small>{undated.length}</small></h3><ul>{undated.map(item=><li key={item.id}>
      <button type="button" onClick={()=>onOpen(item.id)}>{item.icon}<span>{item.name}</span></button>
      {editable&&<Button variant="icon" aria-label={'Set dates for '+item.name} title="Put it on the line today" onClick={()=>onChange(item.id,{start:now,...ends&&{end:addDays(now,scale==='week'?2:6)}})}><CalendarPlus size={14}/></Button>}</li>)}</ul></section>}
  </div>;
}
