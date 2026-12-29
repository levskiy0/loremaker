import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown, Plus, Search, X, type LucideIcon } from 'lucide-react';
import './tokens.css';
import './patterns.css';

type ButtonProps = ComponentProps<'button'> & { variant?:'primary'|'secondary'|'ghost'|'icon' };
export function Button({ variant='ghost', className='', ...props }:ButtonProps) {
  return <button type="button" className={'lk-button lk-'+variant+' '+className} {...props}/>;
}

export const pageSize = 50;
export const pageStart = (index:number)=>Math.floor(Math.max(index,0)/pageSize)*pageSize;
type PagerProps = { offset:number, total:number, onChange:(offset:number)=>void, label?:string, size?:number };
export function Pager({ offset, total, onChange, label, size=pageSize }:PagerProps) {
  const step = Math.min(100,Math.max(1,Math.trunc(size)));
  if (total<=step) return null;
  return <div className="lk-pages">
    <Button disabled={!offset} aria-label={label && 'Previous '+label} onClick={()=>onChange(Math.max(0,offset-step))}>Previous</Button>
    <span aria-live="polite">{offset+1}–{Math.min(offset+step,total)} of {total}</span>
    <Button disabled={offset+step>=total} aria-label={label && 'Next '+label} onClick={()=>onChange(offset+step)}>Next</Button>
  </div>;
}

type FieldProps = { hint?:string, htmlFor?:string, label:string, icon?:LucideIcon, error?:string, children:ReactNode };
export function Field({ label, hint, htmlFor, icon:Icon, error, children }:FieldProps) {
  return <div className="lk-field">
    <label className="lk-label" htmlFor={htmlFor} title={hint}>{Icon && <Icon size={16}/>}{label}</label>
    <div className="lk-control">
      {children}
      {error && <div role="alert" id={htmlFor && htmlFor+"-error"} className="lk-error">{error}</div>}
    </div>
  </div>;
}

export function DateInput({label,value,onChange,error,disabled,required,min,max}:{
  label:string, value:string, onChange:(value:string)=>void, error?:string,
  disabled?:boolean, required?:boolean, min?:string, max?:string
}) {
  const id = useId();
  return <Field label={label} htmlFor={id} error={error}>
    <input id={id} type="date" className="lk-input" value={value} required={required} disabled={disabled}
      min={min} max={max} aria-invalid={!!error} aria-describedby={error?id+'-error':undefined}
      onChange={event=>onChange(event.target.value)}/>
  </Field>;
}

export type Option<T extends string = string> = { id:T, name:string, color?:string, detail?:string, disabled?:boolean };
type PickerProps<T extends string> = {
  label:string, options:readonly Option<T>[],
  open?:boolean, onOpenChange?:(open:boolean)=>void,
  placeholder?:string, disabled?:boolean, id?:string, initialFocus?:boolean,
  // What can be done with a text that is not in the list.
  own?:{use?:(text:string)=>void,add?:(text:string)=>void,edit?:()=>void},
  remote?:{search:(text:string)=>void,previous?:()=>void,next?:()=>void,status?:string,display?:string}
};
type Multiple<T extends string> = { value:readonly T[], onChange:(value:T[])=>void };
type ComboProps<T extends string> = PickerProps<T> & (
  | { multiple?:false, value:T, onChange:(value:T)=>void }
  | { multiple:true } & Multiple<T>
);

export function MultiSelect<T extends string>(props:PickerProps<T> & Multiple<T>) {
  return <Combobox {...props} multiple/>;
}

function Swatch({color}:{color?:string}) {
  return color ? <span className="lk-swatch" style={{backgroundColor:color}}/> : null;
}

// A trigger mounted already open has no DOM node until commit. Portalling to
// the body before then would leave the popup outside a native modal's top layer.
export function usePopoverContainer(trigger:RefObject<HTMLElement|null>, open:boolean) {
  const [container,setContainer] = useState<HTMLElement>();
  useLayoutEffect(()=>{
    const node = trigger.current;
    setContainer(open && node ? node.closest('dialog') ?? node.ownerDocument.body : undefined);
  },[trigger,open]);
  return container;
}

export function Combobox<T extends string = string>(props:ComboProps<T>) {
  const {id,label,options,placeholder='Choose…',disabled,initialFocus} = props;
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [localOpen,setLocalOpen] = useState(false);
  const open = props.open ?? localOpen;
  const container = usePopoverContainer(trigger,open);
  const [search,setSearch] = useState('');
  const [requested,setCursor] = useState<number>();
  const isSelected = (id:T)=>props.multiple?props.value.includes(id):id===props.value;
  const selected = options.find(item=>isSelected(item.id));
  const display = props.multiple?options.filter(item=>isSelected(item.id)).map(item=>item.name).join(', '):selected?.name??(props.own?.use&&props.value||undefined);
  const query = search.trim().toLowerCase();
  const found = open ? props.remote ? options : options.filter(item=>item.name.toLowerCase().includes(query)) : [];
  const typed = search.trim(), extra:Option<T>[] = [];
  if (open && typed && !found.some(item=>item.name.toLowerCase()===query)) {
    if (props.own?.use) extra.push({id:':use' as T,name:'Use “'+typed+'”'});
    if (props.own?.add) extra.push({id:':add' as T,name:'Add “'+typed+'” to the list'});
  }
  if (open && !typed && props.own?.edit) extra.push({id:':edit' as T,name:'Set up this list…'});
  const results = extra.length ? [...found,...extra] : found;
  const start = selected ? options.indexOf(selected) : 0;
  const cursor = Math.min(requested ?? start,Math.max(0,results.length-1));
  const offset = pageStart(cursor);
  const active = results[cursor] ? listId+'-'+cursor : undefined;
  useLayoutEffect(()=>{
    // A controlled caller can reject a typed open request without changing open.
    if (!open && (search || requested!==undefined)) {
      setSearch('');
      setCursor(undefined);
    }
  },[open,search,requested]);
  useLayoutEffect(()=>{
    if (active && container) container.ownerDocument.getElementById(active)?.scrollIntoView({block:'nearest'});
  },[active,search,container]);
  function toggle(next:boolean, text='') {
    if (props.open===undefined) setLocalOpen(next);
    props.onOpenChange?.(next);
    props.remote?.search(next?text:'');
    if (next) {
      setSearch(text);
      setCursor(text ? 0 : start);
    }
  }
  function choose(item:Option<T>) {
    if (item.disabled) return;
    if (extra.includes(item)) {
      toggle(false);
      if (item.id===':use') props.own!.use!(typed); else if (item.id===':add') props.own!.add!(typed); else props.own!.edit!();
      return;
    }
    if (props.multiple) {
      props.onChange(isSelected(item.id)?props.value.filter(id=>id!==item.id):[...props.value,item.id]);
      return;
    }
    props.onChange(item.id);
    toggle(false);
  }
  const picker = <Popover.Root open={open} onOpenChange={toggle}>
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
        <span className="lk-current" data-empty={!props.value.length}>{props.remote?.display || display || placeholder}</span>
        <ChevronDown size={14}/>
      </button>
    </Popover.Trigger>
    {open && container && <Popover.Portal container={container}>
      <Popover.Content role="presentation" className="lk-kit lk-menu" sideOffset={5} align="end" collisionPadding={10}
        onCloseAutoFocus={event=>{
          // Restoration runs after unmount. Keep focus if the user has
          // already started editing another field in the meantime.
          const doc=container.ownerDocument;
          if(doc.activeElement&&doc.activeElement!==doc.body&&doc.activeElement!==trigger.current)event.preventDefault();
        }}>
        <div className="lk-search">
          <Search size={16}/>
          <input type="search" autoComplete="off" spellCheck={false}
            aria-label={'Search '+label} placeholder={'Search '+label.toLowerCase()+'…'}
            aria-controls={listId} aria-activedescendant={active} value={search}
            onChange={e=>{setSearch(e.target.value);props.remote?.search(e.target.value);setCursor(0)}}
            onKeyDown={e=>{
              if (e.nativeEvent.isComposing) return;
              if (e.key==='Enter') {
                e.preventDefault();
                if (results[cursor]) choose(results[cursor]);
              } else if (e.key==='ArrowDown' || e.key==='ArrowUp') {
                e.preventDefault();
                if (results.length) setCursor((cursor+(e.key==='ArrowDown'?1:-1)+results.length)%results.length);
              } else if (e.key==='Tab') {
                if(props.remote && (props.remote.next||props.remote.previous))return;
                toggle(false);
                trigger.current?.focus();
              }
            }}/>
        </div>
        <div id={listId} role="listbox" aria-multiselectable={props.multiple} aria-label={label} className="lk-options">
          {results.slice(offset,offset+pageSize).map((item,i)=>
            <div role="option" key={item.id} id={listId+'-'+(offset+i)}
              aria-label={item.detail?item.name:undefined} aria-description={item.detail}
              aria-disabled={item.disabled} aria-selected={isSelected(item.id)} aria-posinset={offset+i+1} aria-setsize={results.length}
              data-active={offset+i===cursor} data-extra={extra.includes(item)||undefined} onPointerMove={()=>setCursor(offset+i)}
              onMouseDown={event=>event.preventDefault()} onClick={()=>choose(item)}>
              <Swatch color={item.color}/><span>{item.name}{item.detail&&<small className="lk-option-detail">{item.detail}</small>}</span>
              {isSelected(item.id) && <Check size={16}/>}
            </div>)}
        </div>
        {(props.remote?.status||!results.length) && <div className="lk-empty" role="status">{props.remote?.status||(props.remote?.next?'Continue to the next page.':'No matches')}</div>}
        {props.remote && (props.remote.previous||props.remote.next) && <div className="lk-pages">
          <Button disabled={!props.remote.previous} onClick={()=>{props.remote?.previous?.();setCursor(0)}}>Previous</Button>
          <Button disabled={!props.remote.next} onClick={()=>{props.remote?.next?.();setCursor(0)}}>Next</Button>
        </div>}
        <Pager offset={offset} total={results.length} onChange={setCursor}/>
      </Popover.Content>
    </Popover.Portal>}
  </Popover.Root>;
  if (!props.multiple) return picker;
  return <div className="lk-multiple">
    {picker}
    <Button variant="icon" aria-label={'Clear '+label} disabled={disabled || !props.value.length}
      onClick={()=>{props.onChange([]);trigger.current?.focus()}}><X size={15}/></Button>
  </div>;
}

type TagsProps = { value:string[], onChange:(value:string[])=>void, label?:string, id?:string, item?:'tag'|'option', pending?:string, onDraft?:(text:string)=>void };
export function TagInput({ id, value, onChange, label='Tags', item='tag', pending, onDraft }:TagsProps) {
  const [local,setText] = useState('');
  const draft=pending??local;
  function setDraft(text:string){setText(text);onDraft?.(text)}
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

type WeightProps = { label?:string, value:string, onChange:(value:string)=>void };
export function Weight({ label="Weight", value, onChange }:WeightProps) {
  const id = useId();
  return <div className="lk-weight" role="radiogroup" aria-label={label}>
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
