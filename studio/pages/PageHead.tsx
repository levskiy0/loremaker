import {useEffect,useState,type ReactNode} from 'react';
import {Pencil} from 'lucide-react';
import {Button} from '../kit/Controls';
import {NameText} from '../kit/NameText';
import {useSteady} from '../entities/data';
import {useSchema} from '../schema/controls';
import {PageIcon,usePageActions} from './data';
import type {PageKind} from './types';

// The name of a page, edited where it is read, and what can be done here.
// `onName` leads to a panel where the name stands with the other settings.
export function PageHead({id,name,mode,kind,icon,floating,before,onName,children}:{onName?:()=>void,icon?:ReactNode,before?:ReactNode,id?:string,name:string,mode?:string,kind?:PageKind,floating?:boolean,children?:ReactNode}){
  const editable=useSteady(useSchema().editable)&&!!id;
  const {rename}=usePageActions();
  const [typing,type]=useState(false);
  const [early,setEarly]=useState<string>();
  useEffect(()=>{setEarly(undefined)},[name]);
  function save(next?:string){
    type(false);
    if(!next||!id)return;
    setEarly(next);
    void rename(id,next);
  }
  return <header className="lp-head" data-floating={floating||undefined}>
    <span className="lp-icon">{icon??<PageIcon mode={mode} kind={kind} size={16}/>}</span>{before}
    <h1>{typing?<NameText label="Page name" className="lp-name" value={early??name} done={save}/>:
      editable?<button type="button" className="lp-name" title={onName?'Name and settings':'Rename page'} onClick={onName??(()=>type(true))}>{early??name}</button>:<span className="lp-name">{name}</span>}</h1>
    {/* A bar over a canvas is too tight for a pencil: there the name itself is the button. */}
    {editable&&!floating&&<Button variant="icon" aria-label="Rename page" title="Rename page" disabled={typing} onClick={()=>type(true)}><Pencil size={13}/></Button>}
    {children&&<div className="lp-tools">{children}</div>}
  </header>;
}
