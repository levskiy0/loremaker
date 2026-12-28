import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown, Plus, Search, X, type LucideIcon } from 'lucide-react';
import './tokens.css';

type ButtonProps = ComponentProps<'button'> & { variant?:'primary'|'secondary'|'ghost'|'icon' };
export function Button({ variant='ghost', className='', ...props }:ButtonProps) {
  return <button type="button" className={'lk-button lk-'+variant+' '+className} {...props}/>;
}

export const pageSize = 50;
export const pageStart = (index:number)=>Math.floor(Math.max(index,0)/pageSize)*pageSize;
type PagerProps = { offset:number, total:number, onChange:(offset:number)=>void, label?:string };
export function Pager({ offset, total, onChange, label }:PagerProps) {
  if (total<=pageSize) return null;
  return <div className="lk-pages">
    <Button disabled={!offset} aria-label={label && 'Previous '+label} onClick={()=>onChange(offset-pageSize)}>Previous</Button>
    <span aria-live="polite">{offset+1}–{Math.min(offset+pageSize,total)} of {total}</span>
    <Button disabled={offset+pageSize>=total} aria-label={label && 'Next '+label} onClick={()=>onChange(offset+pageSize)}>Next</Button>
  </div>;
}

type FieldProps = { htmlFor?:string, label:string, icon?:LucideIcon, error?:string, children:ReactNode };
export function Field({ label, htmlFor, icon:Icon, error, children }:FieldProps) {
  return <div className="lk-field">
    <label className="lk-label" htmlFor={htmlFor}>{Icon && <Icon size={16}/>}{label}</label>
    <div className="lk-control">
      {children}
      {error && <div role="alert" id={htmlFor && htmlFor+"-error"} className="lk-error">{error}</div>}
    </div>
  </div>;
}

export type Option = { id:string, name:string, color?:string };
type ComboProps = {
  label:string, value:string, options:Option[], onChange:(value:string)=>void,
  placeholder?:string, disabled?:boolean, id?:string, initialFocus?:boolean
};

function Swatch({color}:{color?:string}) {
  return color ? <span className="lk-swatch" style={{backgroundColor:color}}/> : null;
}

export function Combobox({ id, label, value, options, onChange, placeholder='Choose…', disabled, initialFocus }:ComboProps) {
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open,setOpen] = useState(false);
  const [search,setSearch] = useState('');
  const [cursor,setCursor] = useState(0);
  const selected = options.find(item=>item.id===value);
  const query = search.trim().toLowerCase();
  const results = open ? options.filter(item=>item.name.toLowerCase().includes(query)) : [];
  const offset = pageStart(cursor);
  const active = results[cursor] ? listId+'-'+cursor : undefined;
  useLayoutEffect(()=>{
    if (active) document.getElementById(active)?.scrollIntoView({block:'nearest'});
  },[active,search]);
  function toggle(next:boolean, text='') {
    setOpen(next);
    setSearch(text);
    setCursor(text || !selected ? 0 : options.indexOf(selected));
  }
  function choose(item:Option) {
    onChange(item.id);
    setOpen(false);
  }
  return <Popover.Root open={open} onOpenChange={toggle}>
    <Popover.Trigger asChild>
      <button id={id} ref={trigger} data-initial-focus={initialFocus} type="button" className="lk-combo" role="combobox" disabled={disabled}
        aria-label={label} aria-expanded={open} aria-haspopup="listbox" aria-controls={open?listId:undefined}
        onKeyDown={event=>{
          const key = event.key;
          const typing = key.length===1 && key!==' ' && !event.altKey && !event.metaKey && !event.ctrlKey;
          if (typing || key==='ArrowDown' || key==='ArrowUp') {
            event.preventDefault();
            toggle(true,typing ? key : '');
          }
        }}>
        <Swatch color={selected?.color}/>
        <span className="lk-current" data-empty={!value}>{selected?.name ?? placeholder}</span>
        <ChevronDown size={14}/>
      </button>
    </Popover.Trigger>
    {open && <Popover.Portal container={trigger.current?.closest('dialog')}>
      <Popover.Content role="presentation" className="lk-kit lk-menu" sideOffset={5} align="end" collisionPadding={10}>
        <div className="lk-search">
          <Search size={16}/>
          <input type="search" autoComplete="off" spellCheck={false}
            aria-label={'Search '+label} placeholder={'Search '+label.toLowerCase()+'…'}
            aria-controls={listId} aria-activedescendant={active} value={search}
            onChange={e=>{setSearch(e.target.value);setCursor(0)}}
            onKeyDown={e=>{
              if (e.nativeEvent.isComposing) return;
              if (e.key==='Enter') {
                e.preventDefault();
                if (results[cursor]) choose(results[cursor]);
              } else if (e.key==='ArrowDown' || e.key==='ArrowUp') {
                e.preventDefault();
                if (results.length) setCursor((cursor+(e.key==='ArrowDown'?1:-1)+results.length)%results.length);
              } else if (e.key==='Tab') {
                setOpen(false);
                trigger.current?.focus();
              }
            }}/>
        </div>
        <div id={listId} role="listbox" aria-label={label} className="lk-options">
          {results.slice(offset,offset+pageSize).map((item,i)=>
            <div role="option" key={item.id} id={listId+'-'+(offset+i)}
              aria-selected={value===item.id} aria-posinset={offset+i+1} aria-setsize={results.length}
              data-active={offset+i===cursor} onPointerMove={()=>setCursor(offset+i)}
              onMouseDown={event=>event.preventDefault()} onClick={()=>choose(item)}>
              <Swatch color={item.color}/><span>{item.name}</span>
              {value===item.id && <Check size={16}/>}
            </div>)}
        </div>
        {!results.length && <div className="lk-empty" role="status">No matches</div>}
        <Pager offset={offset} total={results.length} onChange={setCursor}/>
      </Popover.Content>
    </Popover.Portal>}
  </Popover.Root>;
}

type TagsProps = { value:string[], onChange:(value:string[])=>void, label?:string, id?:string, item?:'tag'|'option' };
export function TagInput({ id, value, onChange, label='Tags', item='tag' }:TagsProps) {
  const [draft,setDraft] = useState('');
  const input = useRef<HTMLInputElement>(null);
  function commit(text:string) {
    const added = text.split(',').map(s=>item==='tag'?s.trim().replace(/^#+/,''):s.trim()).filter(Boolean);
    if (added.length) onChange(Array.from(new Set([...value,...added])));
    setDraft('');
  }
  return <div className="lk-tags">
    {value.map(tag=><span key={tag} className="lk-tag">
      <span>{tag}</span>
      <button type="button" aria-label={'Remove '+item+' '+tag} onClick={()=>{
        onChange(value.filter(t=>t!==tag)); input.current?.focus();
      }}><X size={13}/></button>
    </span>)}
    <label className="lk-add-tag">
      {!draft && <Plus size={14}/>}
      <input id={id} ref={input} aria-label={label} value={draft} placeholder={'Add '+item} autoComplete="off"
        onChange={e=>{
          const text = e.target.value;
          const last = text.lastIndexOf(',');
          if (last!==-1) commit(text.slice(0,last));
          setDraft(text.slice(last+1));
        }} onBlur={e=>commit(e.target.value)}
        onKeyDown={e=>{
          if (!e.nativeEvent.isComposing && (e.key===',' || e.key==='Enter')) {
            e.preventDefault();
            commit(draft);
          }
        }}/>
    </label>
  </div>;
}

type WeightProps = { value:string, onChange:(value:string)=>void };
export function Weight({ value, onChange }:WeightProps) {
  const id = useId();
  return <div className="lk-weight" role="radiogroup" aria-label="Weight">
    {['1','2','3','4','5'].map(n=>
      <label key={n}>
        <input type="radio" name={id} value={n} checked={value===n} onChange={()=>onChange(n)}/>
        <span>{n}</span>
      </label>)}
  </div>;
}

export function numberError(value:string, min:string, max:string, integer:boolean) {
  if (!value) return;
  if (min && +value<+min) return 'Minimum is '+min+'.';
  if (max && +value>+max) return 'Maximum is '+max+'.';
  if (integer && !Number.isInteger(+value)) return 'Enter a whole number.';
}

const palette = [
  ['Blue','#84c1f3'], ['Indigo','#96aaff'], ['Violet','#bea6f7'], ['Rose','#ed9dbb'],
  ['Coral','#ef9489'], ['Amber','#efb467'], ['Green','#98ce93'], ['Teal','#70cabb']
];
export function ColorPicker({id,value,onChange}:{id:string,value:string,onChange:(value:string)=>void}) {
  const name = useId();
  const hex = value.toLowerCase();
  const valid = /^#[0-9a-f]{6}$/.test(hex);
  return <div className="lk-colors">
    <div className="lk-palette" role="radiogroup" aria-label="Color presets">
      {palette.map(([label,color])=><label key={color} title={label}>
        <input type="radio" name={name} aria-label={label} value={color} checked={hex===color}
          onChange={()=>onChange(color)}/>
        <span style={{backgroundColor:color}}>{hex===color && <Check size={15}/>}</span>
      </label>)}
    </div>
    <div className="lk-hex">
      <span className="lk-swatch" style={{backgroundColor:valid?hex:undefined}}/>
      <input id={id} className="lk-input" aria-label="Color" placeholder="#84c1f3" name="color" value={value}
        spellCheck={false} autoComplete="off" aria-invalid={!valid} aria-describedby={!valid?id+'-error':undefined}
        onChange={event=>onChange(event.target.value)}/>
    </div>
  </div>;
}
