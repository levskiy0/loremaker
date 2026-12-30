import { useId, useLayoutEffect, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Binary, Braces, CalendarDays, Check, ChevronDown, Fingerprint, Hash, Plus, ToggleLeft, Type } from 'lucide-react';

const groups = [
  {icon:Hash, types:['BIGINT','INTEGER','SMALLINT','INT','SERIAL','BIGSERIAL','TINYINT']},
  {icon:Type, types:['VARCHAR','TEXT','CHAR','NVARCHAR']},
  {icon:Hash, types:['NUMERIC','DECIMAL','REAL','FLOAT','DOUBLE PRECISION']},
  {icon:ToggleLeft, types:['BOOLEAN']},
  {icon:Fingerprint, types:['UUID']},
  {icon:CalendarDays, types:['DATE','TIME','TIMESTAMP','TIMESTAMPTZ','DATETIME','INTERVAL']},
  {icon:Braces, types:['JSON','JSONB','XML']},
  {icon:Binary, types:['BINARY','VARBINARY','BLOB','BYTEA']}
];
const icons = new Map(groups.flatMap(({icon,types})=>types.map(name=>[name,icon] as const)));
const common = ['BIGINT','INTEGER','VARCHAR','TEXT','BOOLEAN','UUID','TIMESTAMP','DECIMAL'];
export const sqlIcon = (type:string)=>icons.get(type.toUpperCase().split('(')[0]) ?? Type;
const presets = [...new Set([...common,...icons.keys()])].map(name=>({name,icon:sqlIcon(name)}));

type Props = {column:string,value:string,commit:(next:string)=>string|void,
  // Mounted by a cell that shows plain text until it is edited.
  initialOpen?:boolean,onClose?:(refocus:boolean)=>void};

// Keyboard entry is lossless. Only an explicit option selection substitutes a preset.
export function SqlTypeCell({column,value,commit,initialOpen,onClose}:Props) {
  const id=useId();
  const input=useRef<HTMLInputElement>(null);
  const [list,setList]=useState<HTMLDivElement|null>(null);
  const [draft,setDraft]=useState<string>();
  const [error,setError]=useState<string>();
  const [open,setOpen]=useState(false);
  const [cursor,setCursor]=useState(-1);
  const text=draft??value;
  const query=draft?.trim().toUpperCase()??'';
  const matches=presets.filter(o=>o.name.includes(query));
  const own=!!text.trim()&&!icons.has(text.trim());
  const options=own?[{name:text,icon:sqlIcon(text)},...matches]:matches;
  const active=cursor>=0?cursor:options.findIndex(item=>item.name===text);
  const optionId=(n:number)=>id+'-option-'+n;
  useLayoutEffect(()=>{
    if(!list||active<0)return;
    // Radix measures the portal and applies the available height after mount.
    const reveal=()=>list.children[active]?.scrollIntoView({block:'nearest'});
    const observer=new ResizeObserver(reveal);
    observer.observe(list);
    reveal();
    return ()=>observer.disconnect();
  },[list,active,query]);
  useLayoutEffect(()=>{
    if(!initialOpen)return;
    input.current?.focus();input.current?.select();setOpen(true);
  },[]);
  function close(){
    setOpen(false);
    setCursor(-1);
  }
  function reset(){
    close();
    setDraft(undefined);
    setError(undefined);
  }
  function save(next:string,left=false) {
    close();
    const message=next!==value && commit(next);
    if(message){setDraft(next);setError(message)}
    else{reset();onClose?.(!left&&next===value)}
  }
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Anchor asChild>
      <div className="lk-sql-cell">
        <input ref={input} type="text" role="combobox" aria-expanded={open} aria-autocomplete="list"
          aria-controls={open?id:undefined} aria-activedescendant={open&&active>=0?optionId(active):undefined}
          spellCheck={false} autoComplete="off" aria-label={'Type for '+column} aria-invalid={!!error}
          aria-describedby={error?id+'-error':undefined} title={text} value={text} placeholder="—"
          data-draft={draft!==undefined&&draft!==value||undefined}
          onClick={e=>{if(!open){e.currentTarget.select();setOpen(true)}}}
          onChange={e=>{setDraft(e.target.value);setCursor(-1);setError(undefined);setOpen(true)}}
          onBlur={()=>save(text,true)}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing)return;
            if(e.key==='Escape'&&(open||draft!==undefined||initialOpen)){
              e.preventDefault();e.stopPropagation();reset();onClose?.(true);
            }else if(e.key==='Enter'){
              e.preventDefault();save(options[cursor]?.name??text);
            }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
              e.preventDefault();
              const down=e.key==='ArrowDown';
              const start=cursor<0?active:cursor;
              setOpen(true);
              setCursor(start<0?(down?0:options.length-1):(start+(down?1:-1)+options.length)%options.length);
            }
          }}/>
        <button type="button" tabIndex={-1} aria-label={'SQL types for '+column}
          aria-haspopup="listbox" aria-expanded={open} aria-controls={open?id:undefined}
          onMouseDown={e=>e.preventDefault()}
          onClick={()=>{
            input.current?.focus();
            if(open)close();
            else {input.current?.select();setOpen(true)}
          }}>
          <ChevronDown aria-hidden="true" size={14}/>
        </button>
      </div>
    </Popover.Anchor>
    {error&&<div className="lk-error" role="alert" id={id+'-error'}>{error}</div>}
    {open&&<Popover.Portal container={input.current?.closest('dialog')}>
      <Popover.Content className="lk-kit lk-menu lk-sql-menu" role="presentation" align="end" sideOffset={5}
        collisionPadding={10} onOpenAutoFocus={e=>e.preventDefault()} onCloseAutoFocus={e=>e.preventDefault()}
        onInteractOutside={e=>{if(e.target instanceof Node&&input.current?.parentElement?.contains(e.target))e.preventDefault()}}
        onEscapeKeyDown={e=>e.preventDefault()} onMouseDown={e=>e.preventDefault()}>
        <div className="lk-sql-hint">Filter types or enter your own</div>
        <div ref={setList} id={id} className="lk-options" role="listbox" aria-label="SQL types">
          {options.map(({name,icon:Icon},n)=>{
            const custom=own&&draft!==undefined&&name===text;
            return <div role="option" key={name} id={optionId(n)} aria-selected={value===name} title={name}
              aria-label={custom?'Use '+name:name} data-active={active===n} onClick={()=>save(name)}>
              {custom?<Plus size={15}/>:<Icon size={15}/>}
              <span>{custom&&'Use '}<code>{name}</code></span>
              {name===value&&<Check size={15}/>}
            </div>;
          })}
        </div>
      </Popover.Content>
    </Popover.Portal>}
  </Popover.Root>;
}
