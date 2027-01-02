import {useEffect,useRef,useState,type ClipboardEvent,type KeyboardEvent,type ReactNode} from 'react';
import {Check,Ellipsis,Minus,Plus} from 'lucide-react';
import {Button,Combobox,Pager,pageSize,type Option} from '../kit/Controls';
import {PlainText,usePlainText} from '../entities/PlainText';
import {Menu} from '../kit/Overlays';
import type {Row} from './model';
import './records.css';

export type RecordColumn={
  key:string,label:string,type?:'text'|'boolean'|'enum'|'integer'|'decimal'|'date',options?:Option[],width?:string,mono?:boolean,below?:boolean,
  required?:boolean,empty?:string,display?:(value:unknown,row:Row)=>ReactNode,computed?:boolean,align?:'end'
};
type Position={row:number,column:number};
type Editing=Position&{raw:string,error?:string};

export function parseCell(column:RecordColumn,raw:string):unknown{
  const text=raw.trim();
  if(!text){
    if(column.required)throw Error(column.label+' is required.');
    return undefined;
  }
  switch(column.type){
    case 'boolean':
      if(/^(yes|true|1|✓|required)$/i.test(text))return true;
      if(/^(no|false|0|optional)$/i.test(text))return false;
      throw Error('Enter Yes or No.');
    case 'integer':
      if(!/^-?\d+$/.test(text)||!Number.isSafeInteger(Number(text)))throw Error('Enter a whole number.');
      return Number(text);
    case 'decimal':
      if(!/^-?\d+(\.\d+)?$/.test(text.replace(',','.')))throw Error('Enter a number.');
      return text.replace(',','.');
    case 'date':
      if(!/^\d{4}-\d\d-\d\d$/.test(text)||Number.isNaN(Date.parse(text)))throw Error('Use YYYY-MM-DD.');
      return text;
    case 'enum':{
      const option=column.options?.find(o=>o.id===text||o.name.toLowerCase()===text.toLowerCase());
      if(!option)throw Error('Choose a listed option.');
      return option.id;
    }
  }
  return text;
}
export function withCell(rows:Row[],index:number,key:string,value:unknown){
  const next=rows.slice(),row={...next[index]};
  if(value===undefined)delete row[key];else row[key]=value;
  next[index]=row;
  return next;
}
export function pasteCells(rows:Row[],columns:RecordColumn[],at:Position,text:string){
  const next=rows.map(row=>({...row}));
  const lines=text.replace(/\r?\n$/,'').split(/\r?\n/);
  if(lines.length>200)throw Error('Paste up to 200 rows.');
  lines.forEach((line,i)=>{
    const index=at.row+i;
    next[index]??={};
    line.split('\t').forEach((raw,j)=>{
      const column=columns[at.column+j];
      if(!column||column.computed)return;
      let value;
      try{value=parseCell(column,raw)}catch(e){throw Error('Row '+(index+1)+' · '+column.label+'. '+(e as Error).message)}
      if(value===undefined)delete next[index][column.key];else next[index][column.key]=value;
    });
    const missing=columns.find(c=>c.required&&next[index][c.key]===undefined);
    if(missing)throw Error('Row '+(index+1)+' · '+missing.label+' is required.');
  });
  return next;
}

// An editable list of typed records. Every change replaces the list in one
// reviewed commit, so the caller decides where the records live.
export function RecordGrid({label,noun,columns,rows:source,onChange,editable=false,compact:dense=false,footer}:{
  label:string,noun:string,columns:RecordColumn[],rows:Row[],onChange?:(rows:Row[])=>Promise<unknown>,editable?:boolean,compact?:boolean,footer?:ReactNode
}){
  const [pending,stage]=useState<Row[]>();
  const [extra,add]=useState(false);
  const [active,activate]=useState<Position>({row:0,column:0});
  const [editing,edit]=useState<Editing>();
  const [error,warn]=useState('');
  const [offset,page]=useState(0);
  const [saving,setSaving]=useState(false);
  const grid=useRef<HTMLDivElement>(null);
  // Where the focus goes once that cell is the active one. A render that
  // still carries the previous cell must not take it there.
  const refocus=useRef<Position>(undefined);
  const frame=useRef<HTMLDivElement>(null);
  usePlainText(editable);
  const [narrow,fit]=useState(false);
  useEffect(()=>{
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(([entry])=>fit(entry.contentRect.width<500));
    if(!frame.current)return;
    observer.observe(frame.current);
    return ()=>observer.disconnect();
  },[!source.length&&!editable]);
  const compact=dense||narrow;
  const signature=JSON.stringify(source);
  useEffect(()=>stage(undefined),[signature]);
  const saved=pending??source;
  const rows=extra?[...saved,{}]:saved;
  const visible=rows.slice(offset,offset+pageSize);
  const writable=editable&&!!onChange;
  useEffect(()=>{
    const to=refocus.current;
    if(!to||to.row!==active.row||to.column!==active.column)return;
    refocus.current=undefined;
    grid.current?.querySelector<HTMLElement>('[data-cell="'+active.row+':'+active.column+'"]')?.focus();
  });
  function focus(next:Position){
    refocus.current=next;
    page(Math.floor(next.row/pageSize)*pageSize);
    activate(next);
  }
  async function save(next:Row[]){
    warn('');stage(next);setSaving(true);
    try{await onChange!(next);return true}
    catch(e){stage(undefined);warn((e as Error).message);return false}
    finally{setSaving(false)}
  }
  // A double click may arrive while the cell that was left is still being saved.
  const later=useRef<Position>(undefined);
  useEffect(()=>{
    const at=later.current;
    if(!at||saving)return;
    later.current=undefined;
    if(!editing&&at.row===active.row&&at.column===active.column)begin(at.row,at.column);
  });
  function begin(row:number,column:number,raw?:string){
    const field=columns[column];
    if(saving&&raw===undefined){later.current={row,column};return}
    if(!writable||saving||field.computed)return;
    activate({row,column});
    const value=rows[row]?.[field.key];
    if(field.type==='boolean'){
      if(rows[row]===undefined||extra&&row===saved.length)return;
      refocus.current={row,column};
      void save(withCell(saved,row,field.key,value!==true));
      return;
    }
    edit({row,column,raw:raw??(value===undefined?'':String(value))});
  }
  function next({row,column}:Position,by:number):Position{
    const at=row*columns.length+column+by,last=rows.length*columns.length-1;
    const bounded=Math.max(0,Math.min(last,at));
    return {row:Math.floor(bounded/columns.length),column:bounded%columns.length};
  }
  async function commit(current:Editing,target?:Position,raw=current.raw){
    const column=columns[current.column],fresh=extra&&current.row===saved.length;
    let value:unknown;
    if(fresh&&!raw.trim()){cancel();return}
    try{value=parseCell(column,raw)}catch(e){edit({...current,raw,error:(e as Error).message});return}
    edit(undefined);
    if(target)focus(target);
    if(!fresh&&value===saved[current.row]?.[column.key])return;
    add(false);
    const list=fresh?[...saved,{[column.key]:value}]:withCell(saved,current.row,column.key,value);
    const ok=await save(list);
    if(!ok){if(fresh)add(true);activate(current);edit({...current,raw})}
  }
  function cancel(){
    const at=editing??active;
    edit(undefined);
    if(extra){add(false);focus({row:Math.max(0,saved.length-1),column:0})}else focus(at);
  }
  function append(){
    add(true);
    const row=saved.length;
    page(Math.floor(row/pageSize)*pageSize);
    activate({row,column:0});
    edit({row,column:0,raw:''});
  }
  function move({row,column}:Position,by:number){
    const list=saved.slice(),to=row+by;
    if(to<0||to>=list.length)return;
    list.splice(to,0,...list.splice(row,1));
    focus({row:to,column});
    void save(list);
  }
  function erase(row:number){
    focus({row:Math.max(0,Math.min(row,saved.length-2)),column:0});
    void save(saved.filter((_,i)=>i!==row));
  }
  function keyDown(e:KeyboardEvent,at:Position){
    if(e.nativeEvent.isComposing||e.defaultPrevented||editing)return;
    const steps:Record<string,Position>={
      ArrowLeft:{...at,column:Math.max(0,at.column-1)},ArrowRight:{...at,column:Math.min(columns.length-1,at.column+1)},
      ArrowUp:{...at,row:Math.max(0,at.row-1)},ArrowDown:{...at,row:Math.min(rows.length-1,at.row+1)},
      Home:{...at,column:0},End:{...at,column:columns.length-1}};
    if(e.altKey&&(e.key==='ArrowUp'||e.key==='ArrowDown')&&writable){e.preventDefault();move(at,e.key==='ArrowUp'?-1:1);return}
    if(steps[e.key]&&!e.ctrlKey&&!e.metaKey){e.preventDefault();focus(steps[e.key]);return}
    if(!writable)return;
    if(e.key==='Enter'||e.key==='F2'||e.key===' '){e.preventDefault();begin(at.row,at.column)}
    else if(e.key==='Delete'||e.key==='Backspace'){
      e.preventDefault();
      const column=columns[at.column];
      if(column.required)warn(column.label+' is required.');
      else if(!column.computed)void save(withCell(saved,at.row,column.key,undefined));
    }else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!['boolean','enum'].includes(columns[at.column].type??'')){
      e.preventDefault();begin(at.row,at.column,e.key);
    }
  }
  function paste(e:ClipboardEvent){
    const text=e.clipboardData.getData('text/plain');
    if(!writable||editing||!text)return;
    e.preventDefault();
    try{void save(pasteCells(saved,columns,active,text))}catch(problem){warn((problem as Error).message)}
  }
  function control(current:Editing,column:RecordColumn){
    const at={row:current.row,column:current.column};
    if(column.type==='enum')return <Combobox label={column.label} open options={column.options??[]} value={current.raw}
      onOpenChange={open=>{if(!open)cancel()}} onChange={value=>void commit(current,at,value)}/>;
    if(!['integer','decimal','date'].includes(column.type??'text'))return <PlainText label={column.label} invalid={!!current.error} value={current.raw} placeholder=""
      onChange={raw=>edit({...current,raw,error:undefined})} onBlur={e=>{if(!frame.current?.contains(e?.relatedTarget as Node))void commit(current)}}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel()}
        if(e.key==='Enter'){e.preventDefault();e.stopPropagation();void commit(current,at)}
        if(e.key==='Tab'){e.preventDefault();e.stopPropagation();void commit(current,next(at,e.shiftKey?-1:1))}
      }}/>;
    return <input autoFocus aria-label={column.label} aria-invalid={!!current.error} value={current.raw}
      inputMode={column.type==='integer'||column.type==='decimal'?'decimal':undefined} placeholder={column.type==='date'?'YYYY-MM-DD':undefined}
      onChange={e=>edit({...current,raw:e.target.value,error:undefined})}
      onBlur={e=>{if(!e.currentTarget.closest('.lp-grid')?.contains(e.relatedTarget as Node))void commit(current)}}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel()}
        if(e.key==='Enter'){e.preventDefault();void commit(current,at)}
        if(e.key==='Tab'){e.preventDefault();void commit(current,next(at,e.shiftKey?-1:1))}
      }}/>;
  }
  function show(column:RecordColumn,row:Row){
    const value=row[column.key];
    if(column.display)return column.display(value,row);
    if(column.type==='boolean')return value===true?<Check size={15} aria-label="Yes"/>:<Minus size={13} aria-label="No"/>;
    if(value===undefined||value==='')return <span className="lp-blank">{column.empty??''}</span>;
    const text=column.options?.find(o=>o.id===value)?.name??String(value);
    return column.mono?<code>{text}</code>:text;
  }
  const template=columns.filter(c=>!compact||!c.below).map(c=>c.width??'minmax(0,1fr)').join(' ')+(writable?' 30px':'');
  if(!rows.length&&!writable)return null;
  return <div className="lp-grid" ref={frame} data-compact={compact||undefined} data-saving={saving||undefined} data-writable={writable||undefined}>
    {!!rows.length&&<div role="grid" aria-label={label} aria-rowcount={rows.length+1} ref={grid} style={{'--lp-columns':template} as React.CSSProperties} onPaste={paste}>
      <div role="row" className="lp-head">{columns.filter(c=>!compact||!c.below).map(c=><span role="columnheader" key={c.key} data-align={c.align}>{c.label}</span>)}{writable&&<span/>}</div>
      {visible.map((row,i)=>{
        const index=offset+i;
        return <div role="row" key={index} className="lp-row">
          {columns.map((column,j)=>{
            const current=editing?.row===index&&editing.column===j?editing:undefined;
            const selected=active.row===index&&active.column===j||!rows[active.row]&&!index&&!j;
            return <div role="gridcell" key={column.key} data-cell={index+':'+j} data-key={column.key} data-type={column.type} data-align={column.align}
              data-below={compact&&column.below||undefined} data-editing={!!current||undefined} data-empty={row[column.key]===undefined||undefined}
              aria-label={(String(row[columns[0].key]??'New '+noun))+' · '+column.label} tabIndex={current?-1:selected?0:-1}
              onFocus={e=>{if(e.target!==e.currentTarget)return;refocus.current=undefined;activate({row:index,column:j})}} onDoubleClick={()=>{if(!current)begin(index,j)}}
              onKeyDown={e=>keyDown(e,{row:index,column:j})}>
              {current?<><span className="lp-under" aria-hidden="true">{show(column,row)}{'\u200b'}</span>{control(current,column)}</>:show(column,row)}
              {current?.error&&<span role="alert" className="lk-error">{current.error}</span>}
            </div>;
          })}
          {writable&&<div role="gridcell" className="lp-actions">{index<saved.length&&<Menu icon={<Ellipsis size={15}/>} label={'Actions for '+(row[columns[0].key]??noun)} commands={[
            ...(index?[{name:'Move up',run:()=>move({row:index,column:0},-1)}]:[]),...(index<saved.length-1?[{name:'Move down',run:()=>move({row:index,column:0},1)}]:[]),
            {name:'Delete '+noun,run:()=>erase(index)}]}/>}</div>}
        </div>;
      })}
    </div>}
    <Pager offset={offset} total={rows.length} label={label.toLowerCase()} onChange={page}/>
    {footer}
    {writable&&<Button className="lp-add" disabled={saving||extra} onClick={append}><Plus size={14}/>Add {noun}</Button>}
    {error&&<p role="alert" className="lk-error">{error}</p>}
  </div>;
}
