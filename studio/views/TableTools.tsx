import {useEffect,useRef,type ReactNode,type RefObject} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {Columns3,ListFilter,Plus,X} from 'lucide-react';
import {Button,Combobox} from '../kit/Controls';
import {Checkbox,RadioGroup} from '../kit/Inputs';
import {TextField} from '../schema/controls';
import {keyOf,type Binding} from './rowModel';
import {clampWidth,clauseOf,filterable,limits,optionsOf,type Rule} from './tableConfig';

function Panel({label,icon,count,children}:{label:string,icon:ReactNode,count?:number,children:ReactNode}){
  return <Popover.Root><Popover.Trigger asChild><Button aria-label={label} aria-pressed={!!count||undefined}>{icon}<span>{label}</span>{!!count&&<sub>{count}</sub>}</Button></Popover.Trigger>
    <Popover.Portal><Popover.Content align="end" sideOffset={6} collisionPadding={10} aria-label={label} className="lk-kit lk-menu lr-panel">{children}</Popover.Content></Popover.Portal>
  </Popover.Root>;
}

export type ColumnGroup={scope:string,name?:string,columns:Binding[],shown:(column:Binding)=>boolean};
export function ColumnPicker({groups,show}:{groups:ColumnGroup[],show:(scope:string,key:string,value:boolean)=>void}){
  return <Panel label="Columns" icon={<Columns3 size={15}/>}>
    <strong>Columns</strong>
    {groups.map(({scope,name,columns,shown})=><section key={scope} aria-label={name??'Columns'}>{name&&<h4>{name}</h4>}
      {columns.map(column=><Checkbox key={keyOf(column)} label={column.label} checked={shown(column)} onChange={value=>show(scope,keyOf(column),value)}/>)}</section>)}
    {!groups.some(group=>group.columns.length)&&<p>These records have no properties yet.</p>}
  </Panel>;
}

export function Filters({fields,rules,change}:{fields:Binding[],rules:Rule[],change:(rules:Rule[])=>void}){
  const patch=(id:string,next:Partial<Rule>)=>change(rules.map(rule=>rule.id===id?{...rule,...next}:rule));
  const usable=fields.filter(filterable);
  const active=rules.filter(clauseOf).length;
  return <><Panel label="Filter" icon={<ListFilter size={15}/>} count={active}>
    <strong>Filter</strong>
    {rules.map(rule=>{
      const {field}=rule,options=field&&optionsOf(field);
      return <section key={rule.id} className="lr-rule">
        <header><Combobox label="Filter field" value={field?keyOf(field):''} placeholder="Choose a property"
          options={usable.map(item=>({id:keyOf(item),name:item.label}))}
          onChange={key=>patch(rule.id,{field:usable.find(item=>keyOf(item)===key),values:undefined,text:undefined,min:undefined,max:undefined})}/>
          <Button variant="icon" aria-label={'Remove filter'+(field?' '+field.label:'')} title="Remove filter" onClick={()=>change(rules.filter(other=>other!==rule))}><X size={14}/></Button></header>
        {options?options.map(option=><Checkbox key={option.id} label={option.name} checked={!!rule.values?.includes(option.id)}
          onChange={on=>patch(rule.id,{values:on?[...rule.values??[],option.id]:rule.values?.filter(value=>value!==option.id)})}/>):
        field&&(field.type==='boolean'||field.type==='key')?<RadioGroup segmented label={field.label} value={rule.values?.length?String(rule.values[0]):'any'}
          options={[{id:'any',name:'Any'},{id:'true',name:'Yes'},{id:'false',name:'No'}]} onChange={value=>patch(rule.id,{values:value==='any'?undefined:[value==='true']})}/>:
        field&&(field.type==='integer'||field.type==='number')?<div className="lr-range"><TextField label="From" inputMode="decimal" value={rule.min??''} onChange={min=>patch(rule.id,{min})}/>
          <TextField label="To" inputMode="decimal" value={rule.max??''} onChange={max=>patch(rule.id,{max})}/></div>:
        field&&<TextField label="Contains" value={rule.text??''} onChange={text=>patch(rule.id,{text})}/>}
      </section>;
    })}
    {!rules.length&&<p>Show only the records that match every condition.</p>}
    <Button disabled={!usable.length||rules.length>=8} onClick={()=>change([...rules,{id:crypto.randomUUID()}])}><Plus size={14}/>Add filter</Button>
  </Panel>
  {!!active&&<Button variant="icon" aria-label="Clear filters" title="Clear filters" onClick={()=>change([])}><X size={14}/></Button>}</>;
}

// The edge of a column. While it moves only the column changes, not the page.
export function Grip({table,index,label,width,focusable=true,keep}:{table:RefObject<HTMLTableElement|null>,index:number,label:string,width:number,focusable?:boolean,keep:(value?:number)=>void}){
  const drag=useRef<{x:number,now:number}>(undefined);
  function show(value:number){
    const columns=[...table.current?.querySelectorAll('col')??[]];
    if(!columns[index])return;
    columns[index].style.width=value+'px';
    table.current!.style.minWidth=columns.reduce((sum,column)=>sum+(parseFloat(column.style.width)||0),actionsWidth)+'px';
  }
  function finish(){
    const state=drag.current;
    drag.current=undefined;
    delete document.body.dataset.resizing;
    if(state&&state.now!==width)keep(state.now);
  }
  // As in a spreadsheet, a double click fits the column to its longest text.
  function fit(){
    let widest=0;
    for(const row of table.current?.rows??[]){
      const text=row.cells[index]?.colSpan===1?row.cells[index].querySelector<HTMLElement>('.lr-value,.lr-label'):undefined;
      if(!text)continue;
      const range=document.createRange();range.selectNodeContents(text);
      widest=Math.max(widest,range.getBoundingClientRect().width+text.getBoundingClientRect().left-row.cells[index].getBoundingClientRect().left);
    }
    keep(widest?Math.min(520,widest+22):undefined);
  }
  return <span role="separator" tabIndex={focusable?0:-1} aria-orientation="vertical" aria-label={'Resize '+label} title="Drag to resize. Double-click to fit."
    aria-valuenow={width} aria-valuemin={limits.min} aria-valuemax={limits.max} className="lr-grip"
    onPointerDown={event=>{
      if(event.button)return;
      event.preventDefault();event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current={x:event.clientX-width,now:width};
      document.body.dataset.resizing='';
    }}
    onPointerMove={event=>{if(drag.current)show(drag.current.now=clampWidth(event.clientX-drag.current.x))}}
    onPointerUp={finish} onPointerCancel={finish} onClick={event=>event.stopPropagation()}
    onDoubleClick={event=>{event.stopPropagation();fit()}}
    onKeyDown={event=>{
      const step={ArrowLeft:-16,ArrowRight:16}[event.key];
      if(!step&&event.key!=='Enter')return;
      event.preventDefault();event.stopPropagation();
      if(step)keep(width+step);else fit();
    }}/>;
}
export const actionsWidth=84;

const typing=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('input,textarea,[contenteditable]:not([contenteditable=false])');
// A list inside the sheet that scrolls down by itself, such as a column of cards.
function column(target:Element,sheet:HTMLElement){
  for(let node:Element|null=target;node&&node!==sheet;node=node.parentElement)
    if(node.scrollHeight>node.clientHeight+1&&/auto|scroll/.test(getComputedStyle(node).overflowY))return node;
  return sheet;
}
// The right or the middle button moves the sheet, like on the board. Without
// movement the right button opens the menu of the row under it, or the common
// one where the sheet has no menu of its own.
export function useSheetDrag(area:RefObject<HTMLElement|null>,menu?:(target:Element,at:{x:number,y:number})=>void){
  const open=useRef(menu);open.current=menu;
  useEffect(()=>{
    const node=area.current;
    if(!node)return;
    let state:{id:number,button:number,x:number,y:number,left:number,top:number,moved:boolean,target:Element,down:Element}|undefined;
    let ended=0,asking=false;
    function ask(target:Element,at:{x:number,y:number}){
      if(open.current)return open.current(target,at);
      asking=true;
      target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:at.x,clientY:at.y}));
      asking=false;
    }
    function down(event:PointerEvent){
      if(event.pointerType==='touch'||event.button!==2&&event.button!==1||typing(event.target))return;
      if(event.button===1)event.preventDefault();
      const target=event.target as Element,down=column(target,node!);
      state={id:event.pointerId,button:event.button,x:event.clientX,y:event.clientY,left:node!.scrollLeft,top:down.scrollTop,moved:false,target,down};
      window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',stop);
    }
    function move(event:PointerEvent){
      if(!state||event.pointerId!==state.id)return;
      const x=event.clientX-state.x,y=event.clientY-state.y;
      if(!state.moved&&Math.hypot(x,y)<5)return;
      state.moved=true;node!.dataset.dragging='';
      node!.scrollLeft=state.left-x;state.down.scrollTop=state.top-y;
    }
    function stop(){
      state=undefined;ended=performance.now();delete node!.dataset.dragging;
      window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',stop);
    }
    function up(event:PointerEvent){
      if(!state||event.pointerId!==state.id)return;
      const {moved,button,target}=state;
      stop();
      if(!moved&&button===2)ask(target,{x:event.clientX,y:event.clientY});
    }
    // Systems send this event before, after or without the pointer events.
    function context(event:MouseEvent){
      if(asking||typing(event.target))return;
      event.preventDefault();
      if(state||performance.now()-ended<400)return;
      const target=event.target as Element,box=target.getBoundingClientRect();
      ask(target,event.clientX||event.clientY?{x:event.clientX,y:event.clientY}:{x:box.left+20,y:box.bottom});
    }
    node.addEventListener('pointerdown',down);node.addEventListener('contextmenu',context);
    return ()=>{stop();node.removeEventListener('pointerdown',down);node.removeEventListener('contextmenu',context)};
  },[area]);
}

export type MenuItem={label:string,run:()=>void};
export function ContextMenu({at,label,items,close}:{at:{x:number,y:number},label:string,items:MenuItem[],close:()=>void}){
  const before=useRef(document.activeElement);
  const chosen=useRef(false);
  return <Popover.Root open onOpenChange={open=>{if(!open)close()}}>
    <Popover.Anchor style={{position:'fixed',left:at.x,top:at.y}}/>
    <Popover.Portal><Popover.Content role="menu" aria-label={label} align="start" sideOffset={2} className="lk-kit lk-menu lk-commands" collisionPadding={10}
      onCloseAutoFocus={event=>{event.preventDefault();if(!chosen.current&&before.current instanceof HTMLElement&&!document.querySelector('.lk-commands'))before.current.focus({preventScroll:true})}}
      onContextMenu={event=>event.preventDefault()} onKeyDown={event=>{
        if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
        const buttons=[...event.currentTarget.querySelectorAll('button')],i=buttons.indexOf(document.activeElement as HTMLButtonElement);
        event.preventDefault();buttons[(buttons.length+i+(event.key==='ArrowUp'?-1:1))%buttons.length].focus();
      }}>
      {items.map(item=><Button role="menuitem" key={item.label} onClick={()=>{chosen.current=true;close();item.run()}}>{item.label}</Button>)}
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
