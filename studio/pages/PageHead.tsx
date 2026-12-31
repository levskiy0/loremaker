import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Pencil} from 'lucide-react';
import {Button} from '../kit/Controls';
import {useSteady} from '../entities/data';
import {useSchema} from '../schema/controls';
import {PageIcon,usePageActions} from './data';
import type {PageKind} from './types';

// The name of a page, edited where it is read, and what can be done here.
export function PageHead({id,name,mode,kind,floating,before,children}:{before?:ReactNode,id?:string,name:string,mode?:string,kind?:PageKind,floating?:boolean,children?:ReactNode}){
  const editable=useSteady(useSchema().editable)&&!!id;
  const {rename}=usePageActions();
  const [text,setText]=useState<string>();
  const [early,setEarly]=useState<string>();
  const input=useRef<HTMLInputElement>(null);
  useEffect(()=>{setEarly(undefined)},[name]);
  useEffect(()=>{if(text!==undefined)input.current?.select()},[text===undefined]);
  function save(){
    const next=text?.trim();
    setText(undefined);
    if(!next||next===name||!id)return;
    setEarly(next);
    void rename(id,next);
  }
  return <header className="lp-head" data-floating={floating||undefined}>
    <span className="lp-icon"><PageIcon mode={mode} kind={kind} size={16}/></span>{before}
    {text!==undefined?<input ref={input} className="lp-name" aria-label="Page name" value={text} onChange={event=>setText(event.target.value)} onBlur={save}
      onKeyDown={event=>{
        if(event.nativeEvent.isComposing)return;
        if(event.key==='Enter')event.currentTarget.blur();
        if(event.key==='Escape'){event.stopPropagation();setText(undefined)}
      }}/>:<h1>{editable?<button type="button" className="lp-name" title="Rename page" onClick={()=>setText(early??name)}>{early??name}</button>:<span className="lp-name">{name}</span>}</h1>}
    {editable&&text===undefined&&<Button variant="icon" aria-label="Rename page" title="Rename page" onClick={()=>setText(early??name)}><Pencil size={13}/></Button>}
    {children&&<div className="lp-tools">{children}</div>}
  </header>;
}
