import {useLayoutEffect,useRef,useState,type ComponentProps,type CSSProperties,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ChevronLeft,ChevronRight,X} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Resizer,useWidth} from '../kit/Resizer';
import {Heading} from './Direct';
import {usePanel} from './panels';
import './side.css';

// The way back to the panel this one was opened from.
export const PanelBack=({back}:{back?:{name:string,go:()=>void}})=>back?<Button className="la-back" title={'Back to '+back.name} onClick={back.go}><ChevronLeft size={15}/><span>{back.name}</span></Button>:null;
// Everything picked on a page opens in the same panel as a record: the same
// place, the same saved width, the same heading that is typed in directly.
export function SidePanel({label,kind,icon,color='var(--lk-accent)',name,noun='Name',rename,actions,close,events,children}:{
  events?:Pick<ComponentProps<'div'>,'onInputCapture'|'onBlur'|'onKeyDown'>,  label:string,kind:string,icon:ReactNode,color?:string,name?:string,noun?:string,rename?:(name:string)=>Promise<unknown>|void,actions?:ReactNode,close:()=>void,children?:ReactNode
}){
  const frame=useRef<HTMLElement>(null),size=useWidth('inspector');
  const [shell,setShell]=useState<Element|null>(),{hidden,back,closeAll}=usePanel(frame,close,true,shell!==undefined);
  useLayoutEffect(()=>setShell(document.querySelector('.ls-shell')),[]);
  if(shell===undefined)return null;
  const panel=<aside aria-label={label} className="lk-kit lk-drawer li-inspector la-inspector la-side" ref={frame} style={size.style} hidden={hidden}>
    <Resizer target={frame} {...size}/><PanelBack back={back}/>
    <header><span className="la-kind" style={{color}}>{icon}</span><strong>{kind}</strong>{actions}
      <Button variant="icon" data-close aria-label="Close panel" title="Close panel" onClick={closeAll}><X size={18}/></Button></header>
    <div className="lk-body" {...events}>
      {name!==undefined&&<div className="le-intro"><div className="li-identity"><span className="li-glyph" style={{'--li-color':color} as CSSProperties}>{icon}</span>
        {rename?<Heading value={name} label={noun} commit={async(_,next)=>rename(next)}/>:<h2>{name}</h2>}</div></div>}
      {children}
    </div>
  </aside>;
  return shell?createPortal(panel,shell):panel;
}
// One neighbour, drawn like the related records of a record.
export function SideLink({name,detail,icon,open,children}:{name:string,detail?:ReactNode,icon:ReactNode,open:()=>void,children?:ReactNode}){
  return <div className="ld-relation" role="listitem"><Button className="li-row" aria-label={name} onClick={open}>{icon}
    <span className="li-target">{name}{detail&&<span>{detail}</span>}</span><ChevronRight size={14}/></Button>{children}</div>;
}
