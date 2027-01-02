import {useState,type MouseEvent,type ReactNode} from 'react';
import {Columns2,CornerDownRight,Layers,Search,Slice,Square} from 'lucide-react';
import {NameText} from '../kit/NameText';
import {Group} from '../kit/Group';
import {Button} from '../kit/Controls';
import {measure,type Shape,type ShapeType,type Sheet,type Unit} from './model';
import {kindNames,named,tools} from './looks';

// Everything a drawing consists of: its floors, what it shows from the side and
// the shapes of the open sheet. It is the way around, so nothing opens over it.
export const floorsOf=(sheets:Sheet[])=>sheets.filter(sheet=>sheet.kind==='plan').sort((a,b)=>(b.level??0)-(a.level??0));
export const levelOf=(sheet:Sheet,unit:Unit)=>((sheet.level??0)>0?'+':'')+measure(sheet.level??0,unit);
const order:[ShapeType[],string][]=[[['room'],'Rooms'],[['place'],'Places'],[['area'],'Areas'],[['line'],'Lines'],[['wall'],'Walls'],[['door'],'Doors and windows'],[['item'],'Things'],[['lift'],'Stairs and lifts'],[['route'],'Ways on foot'],[['dimension'],'Sizes'],[['text'],'Texts']];
const step=40;
type Props={
  sheets:Sheet[],shapes:Shape[],all:Shape[],current:Sheet,beside?:string,unit:Unit,marks:Map<string,string>,editable:boolean,selected:Set<string>,numbers:Map<string,number>,
  nameOf:(shape:Shape)=>string|undefined,leads:(shape:Shape)=>string|undefined,
  open:(sheet:string)=>void,aside?:(sheet:string)=>void,pick:(shape:Shape,add:boolean)=>void,enter:(shape:Shape)=>void,point:(at?:{shape?:Shape,view?:Sheet})=>void,
  rename:(sheet:Sheet,name:string)=>void,menu:(at:MouseEvent,about:{sheet?:Sheet,shape?:Shape})=>void,addFloor?:ReactNode,addView?:ReactNode
};
export function Outline({sheets,shapes,all,current,beside,unit,marks,editable,selected,numbers,nameOf,leads,open,aside,pick,enter,point,rename,menu,addFloor,addView}:Props){
  const [naming,name]=useState<string>(),[text,setText]=useState(''),[more,grow]=useState<Record<string,number>>({});
  const floors=floorsOf(sheets),views=sheets.filter(sheet=>sheet.kind!=='plan'),wanted=text.trim().toLowerCase();
  const row=(sheet:Sheet,mark:ReactNode,note?:string)=>{
    const title=sheet.name??kindNames[sheet.kind];
    return <li key={sheet.id} className="dw-row" data-open={sheet.id===current.id||undefined} data-beside={sheet.id===beside||undefined} onContextMenu={event=>{event.preventDefault();menu(event,{sheet})}}
      onPointerEnter={()=>{if(sheet.line)point({view:sheet})}} onPointerLeave={()=>point()}>
      {naming===sheet.id?<span className="dw-to"><i>{mark}</i><NameText label="Sheet name" className="dw-typed" value={title} done={next=>{name(undefined);if(next)rename(sheet,next)}}/></span>:
        <button type="button" className="dw-to" aria-current={sheet.id===current.id?'page':undefined} title={editable?'Double-click to rename':undefined} onClick={()=>open(sheet.id)} onDoubleClick={()=>{if(editable)name(sheet.id)}}><i>{mark}</i><span>{title}</span>{note&&<small>{note}</small>}</button>}
      {sheet.line&&aside&&current.kind==='plan'&&<Button variant="icon" aria-label={'Show '+title+' beside the plan'} title="Show beside the plan" aria-pressed={sheet.id===beside} onClick={()=>aside(sheet.id)}><Columns2 size={14}/></Button>}
    </li>;
  };
  const say=(shape:Shape)=>nameOf(shape)??shape.text??named(shape),floorOf=(shape:Shape)=>shape.sheet===current.id||!shape.sheet?undefined:sheets.find(sheet=>sheet.id===shape.sheet)?.name;
  const leaf=(shape:Shape)=>{
    const {icon:Icon}=tools[shape.type],to=leads(shape),own=nameOf(shape)??shape.text;
    return <li key={shape.id} className="dw-row" data-chosen={selected.has(shape.id)||undefined} onPointerEnter={()=>point({shape})} onPointerLeave={()=>point()} onContextMenu={event=>{event.preventDefault();menu(event,{shape})}}>
      <button type="button" className="dw-to" aria-current={selected.has(shape.id)||undefined} data-plain={!own||undefined} onClick={event=>pick(shape,event.shiftKey||event.metaKey)} onDoubleClick={()=>enter(shape)}><i>{numbers.has(shape.id)?<b>{numbers.get(shape.id)}</b>:<Icon size={14}/>}</i><span>{say(shape)}</span>{wanted&&floorOf(shape)&&<small>{floorOf(shape)}</small>}</button>
      {to&&<Button variant="icon" aria-label={to} title={to} onClick={()=>enter(shape)}><CornerDownRight size={14}/></Button>}
    </li>;
  };
  // What is looked for may stand on another floor.
  const found=wanted?all.filter(shape=>say(shape).toLowerCase().includes(wanted)||tools[shape.type].name.toLowerCase().includes(wanted)):shapes;
  const groups=order.map(([types,title])=>({title,list:found.filter(shape=>types.includes(shape.type)).sort((a,b)=>(numbers.get(a.id)??1e9)-(numbers.get(b.id)??1e9)||Number(!nameOf(a))-Number(!nameOf(b))||say(a).localeCompare(say(b),undefined,{numeric:true}))})).filter(group=>group.list.length);
  return <div className="dw-parts">
    {(!!floors.length)&&<Group id="drawing/floors" className="dw-group" title={floors.length>1?'Floors':'Plan'} action={addFloor}><ul aria-label="Floors">{floors.map(sheet=>row(sheet,<Layers size={14}/>,floors.length>1?levelOf(sheet,unit):undefined))}</ul></Group>}
    {(!!views.length||!!addView)&&<Group id="drawing/views" className="dw-group" title={floors.length?'Side views':'Views'} action={addView}>{views.length?<ul aria-label="Views">{views.map(sheet=>row(sheet,marks.has(sheet.id)?<b className="dw-letter">{marks.get(sheet.id)}</b>:floors.length?<Slice size={14}/>:<Square size={14}/>,floors.length&&sheet.name&&!sheet.name.startsWith(kindNames[sheet.kind])?kindNames[sheet.kind]:undefined))}</ul>:
      <p>Draw a line on the plan and see it from the side.</p>}</Group>}
    <Group id="drawing/shapes" className="dw-group" title={wanted?'Found':current.name??kindNames[current.kind]} label="Shapes" count={found.length}>
      <label className="lb-find"><Search size={14}/><input type="search" aria-label="Filter shapes" placeholder="Find on every sheet" value={text} onChange={event=>setText(event.target.value)}/></label>
      {groups.map(({title,list})=>{
        const limit=more[title]??step,near=list.slice(0,limit),rest=list.slice(limit),apart=rest.filter(shape=>selected.has(shape.id)).slice(0,step);
        return <Group key={title} id={'drawing/shapes/'+title} className="dw-kind" title={title} count={list.length} open={wanted||list.some(shape=>selected.has(shape.id))?true:undefined}><ul aria-label={title}>{near.map(leaf)}{apart.map(leaf)}</ul>
          {rest.length>0&&<Button onClick={()=>grow({...more,[title]:limit+step*4})}>Show more</Button>}</Group>})}
      {!groups.length&&<p role="status">{wanted?'Nothing matches.':'Nothing is drawn here yet.'}</p>}
    </Group>
  </div>;
}

// The floors stand one above the other, as they do in the building.
export function Floors({sheets,current,unit,open}:{sheets:Sheet[],current:string,unit:Unit,open:(id:string)=>void}){
  const list=floorsOf(sheets);
  if(list.length<2)return null;
  return <nav className="dw-floors" aria-label="Floor">{list.map(sheet=><button type="button" key={sheet.id} aria-current={sheet.id===current?'page':undefined} onClick={()=>open(sheet.id)}><span>{sheet.name??'Plan'}</span><small>{levelOf(sheet,unit)}</small></button>)}</nav>;
}
