import {useState,type CSSProperties} from 'react';
import {ChevronLeft,Ellipsis,Star,Trash2} from 'lucide-react';
import * as Popover from '@radix-ui/react-popover';
import {Button} from '../kit/Controls';
import {IconPicker,SymbolIcon,iconName} from '../editor/IconPicker';
import type {Entity} from './Drafts';
import {isSymbol,symbolSets} from './Picture';
import {markColor,marks} from './marks';
import {useWorkspace} from './data';
import type {Save} from './inline';
import './mark.css';

// A small sign on the corner of a picture: the hero, the villain, the key place.
// It says something to people and nothing to the rules of the project.
export function Mark({id}:{id?:unknown}){
  return isSymbol(id)?<span className="li-mark" data-mark={id} role="img" aria-label={'Mark: '+iconName(id)} style={{'--mark':markColor(id)} as CSSProperties}><SymbolIcon id={id}/></span>:null;
}
export function MarkPicker({doc,save}:{doc:Entity,save:Save}){
  const {notice}=useWorkspace(),[open,show]=useState(false),[all,browse]=useState(false);
  const toggle=(next:boolean)=>{show(next);browse(false)};
  const pick=(mark?:string)=>{toggle(false);void save(old=>({...old,mark})).catch((e:Error)=>notice('Not saved. '+e.message))};
  return <Popover.Root open={open} onOpenChange={toggle}>
    <Popover.Trigger asChild><Button variant="icon" aria-label="Mark" title="Mark with a star, a key or another sign" data-marked={!!doc.mark||undefined}>
      {isSymbol(doc.mark)?<span className="li-marksign" style={{color:markColor(doc.mark)}}><SymbolIcon id={doc.mark}/></span>:<Star size={16}/>}</Button></Popover.Trigger>
    <Popover.Portal><Popover.Content side="bottom" align="end" sideOffset={8} collisionPadding={8} className="lk-kit lk-menu li-marks" data-all={all||undefined} aria-label="Mark">
      <header>{all&&<Button variant="icon" aria-label="Back to marks" onClick={()=>browse(false)}><ChevronLeft size={16}/></Button>}<strong>{all?'All icons':'Mark'}</strong>
        {doc.mark&&<Button onClick={()=>pick()}><Trash2 size={14}/>Remove</Button>}</header>
      {all?<IconPicker groups={symbolSets} value={doc.mark??''} onChange={pick}/>:<div role="group" aria-label="Marks">
        {marks.map(id=><button type="button" key={id} aria-label={iconName(id)} title={iconName(id)} aria-pressed={doc.mark===id} style={{color:markColor(id)}} onClick={()=>pick(doc.mark===id?undefined:id)}><SymbolIcon id={id}/></button>)}
        <button type="button" aria-label="More icons" title="More icons" onClick={()=>browse(true)}><Ellipsis size={18}/></button></div>}
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
