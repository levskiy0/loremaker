import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ArrowLeft, ChevronDown, ChevronRight, Folder, FolderOpen, X } from 'lucide-react';
import { Button, usePopoverContainer, type Option } from './Controls';

function destination(key:string,index:number,count:number,vertical=false) {
  if (key==='Home') return 0;
  if (key==='End') return count-1;
  if (key===(vertical?'ArrowDown':'ArrowRight')) return (index+1)%count;
  if (key===(vertical?'ArrowUp':'ArrowLeft')) return (index+count-1)%count;
}

export function Tabs({label,tabs,value,onChange,children}:{
  label:string, tabs:Option[], value:string, onChange:(id:string)=>void, children:ReactNode
}) {
  const id = useId();
  const active = tabs.findIndex(item=>item.id===value);
  return <>
    <div className="lk-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab,i)=><button type="button" role="tab" key={tab.id} id={id+'-'+i}
        aria-selected={i===active} aria-controls={id} tabIndex={i===active?0:-1}
        onClick={()=>onChange(tab.id)} onKeyDown={e=>{
          const next = destination(e.key,i,tabs.length);
          if (next===undefined) return;
          e.preventDefault();
          onChange(tabs[next].id);
          document.getElementById(id+'-'+next)?.focus();
        }}>{tab.name}</button>)}
    </div>
    <div role="tabpanel" id={id} aria-labelledby={id+'-'+active} tabIndex={0}>{children}</div>
  </>;
}

export function Breadcrumb({path,onChange}:{path:Option[], onChange:(id:string)=>void}) {
  const requested = useRef<string | null>(null);
  const current = useRef<HTMLSpanElement>(null);
  useLayoutEffect(()=>{
    if (requested.current===path.at(-1)?.id) current.current?.focus();
    requested.current = null;
  },[path]);
  return <nav className="lk-crumbs" aria-label="Breadcrumb">
    {path.map((item,i)=><span key={item.id}>
      {i>0 && <ChevronRight size={14}/>}
      {i===path.length-1?<span ref={current} tabIndex={-1} aria-current="page">{item.name}</span>:
        <Button onClick={()=>{requested.current=item.id;onChange(item.id)}}>{item.name}</Button>}
    </span>)}
  </nav>;
}

export type Branch = Option & {children?:Branch[]};
export function Tree({label,items,value,expanded,onExpand,onChange}:{
  label:string, items:Branch[], value:string, expanded:string[], onExpand:(ids:string[])=>void, onChange:(id:string)=>void
}) {
  const prefix = useId();
  const visible:{item:Branch,depth:number,parent?:string}[] = [];
  function visit(nodes:Branch[],depth=1,parent?:string) {
    for (const item of nodes) {
      visible.push({item,depth,parent});
      if (item.children && expanded.includes(item.id)) visit(item.children,depth+1,item.id);
    }
  }
  visit(items);
  const current = visible.some(row=>row.item.id===value)?value:visible[0]?.item.id;
  function focus(id?:string) {
    if (id) document.getElementById(prefix+id)?.focus();
  }
  return <div className="lk-tree" role="tree" aria-label={label}>
    {visible.map(({item,depth,parent},i)=>{
      const {id,name,children} = item;
      const branch = !!children?.length;
      const open = expanded.includes(id);
      const FolderIcon = open?FolderOpen:Folder;
      function toggle() {
        onExpand(open?expanded.filter(item=>item!==id):[...expanded,id]);
      }
      return <button key={id} type="button" role="treeitem" id={prefix+id} tabIndex={id===current?0:-1}
        aria-level={depth} aria-expanded={branch?open:undefined} aria-selected={id===value}
        style={{paddingLeft:6+10*(depth-1)}} onClick={()=>{onChange(id);if (branch) toggle()}}
        onKeyDown={e=>{
          if (e.key==='ArrowRight' && branch) {
            if (open) focus(children[0].id);
            else toggle();
          } else if (e.key==='ArrowLeft') {
            if (open) toggle();
            else focus(parent);
          } else if (e.key==='Enter' || e.key===' ') {
            onChange(id);
          } else {
            const next = destination(e.key,i,visible.length,true);
            if (next===undefined) return;
            focus(visible[next].item.id);
          }
          e.preventDefault();
        }}>
        {branch?<ChevronRight size={13}/>:<span/>}<FolderIcon size={15}/>{name}
      </button>;
    })}
  </div>;
}

export function TooltipButton({label,children,...props}:ComponentProps<typeof Button> & {label:string}) {
  const [open,setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const id = useId();
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Anchor asChild>
      <Button variant="icon" aria-label={label} aria-describedby={open?id:undefined} ref={ref}
        onPointerEnter={e=>{if (e.pointerType==='mouse') setOpen(true)}} onPointerLeave={()=>setOpen(false)}
        onFocus={()=>setOpen(true)} onBlur={()=>setOpen(false)} {...props}>{children}</Button>
    </Popover.Anchor>
    <Popover.Portal container={ref.current?.closest('dialog')}>
      <Popover.Content className="lk-kit lk-tooltip" id={id} role="tooltip" side="top" collisionPadding={8} sideOffset={5}
        onOpenAutoFocus={e=>e.preventDefault()} onCloseAutoFocus={e=>e.preventDefault()}>{label}</Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

export function InfoPopover({label,children}:{label:string, children:ReactNode}) {
  const ref = useRef<HTMLButtonElement>(null);
  return <Popover.Root>
    <Popover.Trigger asChild><Button variant="secondary" ref={ref}>{label}<ChevronDown size={14}/></Button></Popover.Trigger>
    <Popover.Portal container={ref.current?.closest('dialog')}>
      <Popover.Content aria-label={label} className="lk-kit lk-menu lk-info" sideOffset={6} collisionPadding={10}>
        <Popover.Close asChild><Button variant="icon" aria-label="Close"><X size={16}/></Button></Popover.Close>
        {children}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

export type Command = {name:string,icon?:ReactNode,hint?:string} & ({run:()=>void} | {items:Command[]});
export function SplitButton({label,action,onClick,commands,disabled}:{
  label:string, action:ReactNode, onClick:()=>void, commands:Command[], disabled?:boolean
}) {
  return <div className="lk-group" role="group" aria-label={label}>
    <Button variant="primary" disabled={disabled} onClick={onClick}>{action}</Button>
    <Menu label={label} commands={commands} disabled={disabled} split/>
  </div>;
}

// A right click on a row opens the commands behind its button.
const menus = new WeakMap<Element,Command[]>();
export const commandsOf = (button:Element)=>menus.get(button);

export function Menu({label,commands,disabled,split,icon,text,open:controlled,onOpenChange}:{
  label:string, commands:Command[], disabled?:boolean, split?:boolean, icon?:ReactNode, text?:string,
  open?:boolean, onOpenChange?:(value:boolean)=>void
}) {
  const [localOpen,setLocalOpen] = useState(false);
  const open = controlled ?? localOpen;
  const [trail,setTrail] = useState<number[]>([]);
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{if (ref.current) menus.set(ref.current,commands)});
  const container = usePopoverContainer(ref,open);
  const list = useRef<HTMLDivElement>(null);
  const cursor = useRef(0);
  let items = commands;
  for (const i of trail) {
    const command:Command = items[i];
    if (command && 'items' in command) items = command.items;
  }
  function move(index:number) {
    list.current?.querySelectorAll('button')[index]?.focus();
  }
  function toggle(value:boolean,last=false) {
    cursor.current = last?commands.length-1:0;
    setTrail([]);
    if (controlled===undefined) setLocalOpen(value);
    onOpenChange?.(value);
  }
  function back() {
    cursor.current = trail[trail.length-1];
    setTrail(trail.slice(0,-1));
  }
  function choose(command:Command,i:number) {
    if ('items' in command) {
      cursor.current = 0;
      setTrail([...trail,i]);
    } else {
      toggle(false);
      command.run();
    }
  }
  useLayoutEffect(()=>{
    if (open) move(cursor.current);
    else if (trail.length) {
      cursor.current = 0;
      setTrail([]);
    }
  },[open,trail]);
  return <Popover.Root open={open} onOpenChange={toggle}>
      <Popover.Trigger asChild>
        <Button ref={ref} variant={text?'ghost':icon?'icon':split?'primary':'secondary'} disabled={disabled} data-commands={disabled?undefined:''} aria-haspopup="menu" aria-label={label} onKeyDown={e=>{
          if (e.key==='ArrowDown' || e.key==='ArrowUp') {
            e.preventDefault();
            toggle(true,e.key==='ArrowUp');
          }
        }}>{icon ? <>{icon}{text}</> : <>{!split && label}<ChevronDown size={15}/></>}</Button>
      </Popover.Trigger>
      {open && container && <Popover.Portal container={container}>
        <Popover.Content ref={list} role="menu" aria-label={label} className="lk-kit lk-menu lk-commands"
          sideOffset={5} collisionPadding={10} align="end" onOpenAutoFocus={e=>{e.preventDefault();move(cursor.current)}}
          // A command that opened a field keeps it: the button does not take the focus back.
          onCloseAutoFocus={e=>{const now=document.activeElement;if (now && now!==document.body && now!==ref.current) e.preventDefault()}}
          onEscapeKeyDown={e=>{if (trail.length) {e.preventDefault();back()}}}
          onKeyDown={e=>{
            const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
            const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const next = destination(e.key,i,buttons.length,true);
            if (next!==undefined) move(next);
            else if (e.key==='ArrowLeft' && trail.length) back();
            else if (e.key==='ArrowRight' && items[i] && 'items' in items[i]) choose(items[i],i);
            else if (e.key==='Tab') {toggle(false);ref.current?.focus();return}
            else return;
            e.preventDefault();
          }}>
          {items.map((command,i)=><Button key={i+command.name} role="menuitem" tabIndex={-1}
            aria-haspopup={'items' in command?'menu':undefined} onClick={()=>choose(command,i)}>
            <span>{command.icon}{command.name}</span>{command.hint&&<small>{command.hint}</small>}{'items' in command && <ChevronRight size={15}/>}
          </Button>)}
          {!!trail.length && <Button role="menuitem" tabIndex={-1} onClick={back}><ArrowLeft size={15}/>Back</Button>}
        </Popover.Content>
      </Popover.Portal>}
    </Popover.Root>;
}

export function Toast({onDismiss,children}:{onDismiss:()=>void, children:ReactNode}) {
  return <div className="lk-toast">
    <span role="status">{children}</span>
    <Button variant="icon" aria-label="Dismiss toast" onClick={onDismiss}><X size={16}/></Button>
  </div>;
}
