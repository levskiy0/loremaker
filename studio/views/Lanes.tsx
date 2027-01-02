import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import {ArrowRightLeft,Plus} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Menu} from '../kit/Patterns';
import type {Lane} from './scheduleModel';
import {useSheetDrag} from './TableTools';
import {PlainText,usePlainText} from '../entities/PlainText';
import './schedule.css';

export type Card={id:string,lane:string,name:string,icon?:ReactNode,facts?:string[],note?:ReactNode,tone?:string};
type Props={lanes:Lane[],cards:Card[],editable:boolean,selected?:string,noun?:string,onOpen:(id:string)=>void,onMove:(id:string,lane:Lane)=>void,onAdd?:(lane:Lane,name:string)=>void};

// Cards in columns. Moving one changes a single value of its record.
export function Lanes({lanes,cards,editable,selected,noun='record',onOpen,onMove,onAdd}:Props){
  const board=useRef<HTMLDivElement>(null),ghost=useRef<HTMLDivElement>(null);
  const drag=useRef<{id:string,pointer:number,x:number,y:number,dx:number,dy:number,moved:boolean,frame?:number,at:{x:number,y:number}}>(undefined);
  const [held,hold]=useState<{id:string,over?:string,width:number}>();
  const [adding,setAdding]=useState<string>(),[fresh,write]=useState('');
  usePlainText(editable&&!!onAdd);
  useSheetDrag(board);
  const refocus=useRef<string>(undefined),dropped=useRef(false);
  // A card that changed its column is a new element. The focus goes with it.
  useLayoutEffect(()=>{
    if(!refocus.current)return;
    const node=board.current?.querySelector<HTMLElement>('[data-card="'+CSS.escape(refocus.current)+'"]');
    if(node&&document.activeElement!==node){node.focus({preventScroll:true});node.scrollIntoView({block:'nearest',inline:'nearest'})}
  });
  useEffect(()=>{
    if(!held)return;
    const cancel=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dropped.current=true;stop()}};
    window.addEventListener('keydown',cancel,true);
    return ()=>window.removeEventListener('keydown',cancel,true);
  },[!!held]);
  useEffect(()=>()=>cancelAnimationFrame(drag.current?.frame??0),[]);
  const laneAt=(x:number,y:number)=>document.elementsFromPoint(x,y).map(node=>(node as HTMLElement).closest?.<HTMLElement>('[data-lane]')).find(node=>node&&board.current?.contains(node))?.dataset.lane;
  function stop(){cancelAnimationFrame(drag.current?.frame??0);drag.current=undefined;hold(undefined)}
  // Near an edge the board follows the card.
  function follow(){
    const state=drag.current,area=board.current;
    if(!state||!area)return;
    const box=area.getBoundingClientRect(),edge=56,pull=state.at.x<box.left+edge?-1:state.at.x>box.right-edge?1:0;
    if(pull)area.scrollLeft+=pull*10;
    state.frame=requestAnimationFrame(follow);
  }
  function down(event:PointerEvent<HTMLElement>,id:string){
    dropped.current=false;refocus.current=undefined;
    if(!editable||event.button||event.pointerType==='touch')return;
    const box=event.currentTarget.getBoundingClientRect();
    drag.current={id,pointer:event.pointerId,x:event.clientX,y:event.clientY,dx:event.clientX-box.left,dy:event.clientY-box.top,moved:false,at:{x:event.clientX,y:event.clientY}};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event:PointerEvent<HTMLElement>){
    const state=drag.current;
    if(!state||state.pointer!==event.pointerId)return;
    if(!state.moved&&Math.hypot(event.clientX-state.x,event.clientY-state.y)<5)return;
    state.at={x:event.clientX,y:event.clientY};
    const width=event.currentTarget.offsetWidth,over=laneAt(event.clientX,event.clientY);
    if(!state.moved){state.moved=true;state.frame=requestAnimationFrame(follow)}
    if(held?.id!==state.id||held.over!==over)hold({id:state.id,over,width});
    const place='translate('+(event.clientX-state.dx)+'px,'+(event.clientY-state.dy)+'px) rotate(1.5deg)';
    if(ghost.current)ghost.current.style.transform=place;else requestAnimationFrame(()=>{if(ghost.current)ghost.current.style.transform=place});
  }
  function up(event:PointerEvent<HTMLElement>){
    const state=drag.current;
    if(!state||state.pointer!==event.pointerId)return;
    const over=state.moved?laneAt(event.clientX,event.clientY):undefined,card=cards.find(item=>item.id===state.id);
    dropped.current=state.moved;
    stop();
    const lane=lanes.find(item=>item.id===over);
    if(lane&&card&&card.lane!==lane.id)onMove(card.id,lane);
  }
  const lifted=held&&cards.find(card=>card.id===held.id);
  const face=(card:Card)=><><span className="ly-title">{card.icon}<strong>{card.name}</strong></span>
    {!!card.facts?.length&&<span className="ly-facts">{card.facts.map((fact,i)=><small key={i}>{fact}</small>)}</span>}{card.note&&<span className="ly-note">{card.note}</span>}</>;
  return <div ref={board} className="ly-board" data-dragging={!!held||undefined}>
    {lanes.map((lane,at)=>{
      const own=cards.filter(card=>card.lane===lane.id);
      return <section key={lane.id} aria-label={'Column '+lane.name} data-lane={lane.id} data-over={held&&held.over===lane.id&&lifted?.lane!==lane.id?'':undefined}>
        <header><h2>{lane.name}</h2><small>{own.length}</small></header>
        <ul>{own.map(card=><li key={card.id} data-tone={card.tone} data-held={held?.id===card.id||undefined} aria-current={selected===card.id||undefined}>
          <button type="button" data-card={card.id} aria-label={card.name} aria-describedby={'ly-'+card.id} aria-keyshortcuts={editable?'Shift+ArrowLeft Shift+ArrowRight':undefined} className="ly-card"
            onPointerDown={event=>down(event,card.id)} onPointerMove={move} onPointerUp={up} onPointerCancel={stop} onBlur={()=>{if(document.hasFocus())setTimeout(()=>{if(document.activeElement!==document.body)refocus.current=undefined})}}
            onClick={()=>{if(dropped.current){dropped.current=false;return}onOpen(card.id)}}
            onKeyDown={event=>{
              const step=event.shiftKey?{ArrowLeft:-1,ArrowRight:1}[event.key]:undefined,next=step&&lanes[at+step];
              if(!step||!editable)return;
              event.preventDefault();
              if(next){refocus.current=card.id;onMove(card.id,next)}
            }}>{face(card)}</button><span id={'ly-'+card.id} hidden>{[...card.facts??[],lane.name].join(', ')}</span>
          {editable&&<span className="ly-more"><Menu label={'Move '+card.name} icon={<ArrowRightLeft size={14}/>} commands={lanes.filter(other=>other.id!==lane.id).map(other=>({name:other.name,run:()=>onMove(card.id,other)}))}/></span>}</li>)}
          {editable&&onAdd&&<li className="ly-new">{adding===lane.id?<PlainText label={'New '+noun+' in '+lane.name} placeholder="Name" value={fresh} onChange={write} onBlur={()=>setAdding(undefined)}
            onKeyDown={event=>{
              if(event.nativeEvent.isComposing)return;
              const text=fresh.trim();
              if(event.key==='Escape'){event.stopPropagation();setAdding(undefined)}
              if(event.key==='Enter'&&text){event.preventDefault();write('');onAdd(lane,text)}
            }}/>:<Button onClick={()=>{refocus.current=undefined;write('');setAdding(lane.id)}}><Plus size={14}/>Add</Button>}</li>}
        </ul></section>;
    })}
    {held&&lifted&&<div ref={ghost} className="ly-ghost ly-card" style={{width:held.width}} aria-hidden="true">{face(lifted)}</div>}
  </div>;
}
