import {useState,type ReactNode} from 'react';
import {FolderPlus,Search} from 'lucide-react';
import {Dialog} from '../kit/Overlays';
import type {Target} from './model';
import '../quick.css';

export type Destination={key:string,name:string,depth:number,icon:ReactNode,target?:Target,here?:boolean};
// The way to move without a mouse, and the shorter way in a long tree.
export function MoveDialog({title,destinations,onMove,onCreate,close}:{title:string,destinations:Destination[],
  onMove:(target:Target)=>void,onCreate:(name:string)=>void,close:()=>void}){
  const [text,setText]=useState(''),wanted=text.trim();
  const found=wanted?destinations.filter(item=>item.target&&item.name.toLowerCase().includes(wanted.toLowerCase())):destinations;
  const [at,point]=useState(-1);
  const usable=found.filter(item=>item.target&&!item.here);
  const make=!!wanted&&!found.some(item=>item.name.toLowerCase()===wanted.toLowerCase());
  const total=usable.length+Number(make),chosen=at<0&&wanted?0:at;
  const pick=(index:number)=>{
    if(index<usable.length&&index>=0)onMove(usable[index].target!);
    else if(make&&index===usable.length)onCreate(wanted);
    else return;
    close();
  };
  return <Dialog open title={title} onOpenChange={close}>
    <div className="lq-box">
      <div className="lq-input"><Search size={17}/><input data-initial-focus type="search" role="combobox" aria-expanded aria-controls="move-places" aria-label="Find a folder"
        aria-activedescendant={chosen>=0?'move-'+chosen:undefined} placeholder="Find a folder, or name a new one" value={text}
        onChange={event=>{setText(event.target.value);point(-1)}} onKeyDown={event=>{
          if(event.nativeEvent.isComposing)return;
          if(event.key==='ArrowDown'||event.key==='ArrowUp'){
            event.preventDefault();
            if(total){const next=(chosen+(event.key==='ArrowDown'?1:chosen<0?0:-1)+total)%total;point(next);document.getElementById('move-'+next)?.scrollIntoView({block:'nearest'})}
          }
          if(event.key==='Enter'){event.preventDefault();pick(chosen)}
        }}/></div>
      <div role="listbox" id="move-places" aria-label={title} className="lq-list lq-places">
        {found.map(item=>{
          const index=usable.indexOf(item);
          if(!item.target)return <p key={item.key} className="lq-place" style={{paddingLeft:10+18*item.depth}}><i>{item.icon}</i><span>{item.name}</span></p>;
          return <button type="button" role="option" key={item.key} id={index<0?undefined:'move-'+index} aria-label={item.name} aria-selected={index>=0&&index===chosen} disabled={item.here}
            style={{paddingLeft:10+18*(wanted?0:item.depth)}} onClick={()=>pick(index)}><i>{item.icon}</i><span>{item.name}{item.here&&<small>Already here</small>}</span></button>;
        })}
        {make&&<button type="button" role="option" id={'move-'+usable.length} aria-selected={chosen===usable.length} onClick={()=>pick(usable.length)}>
          <i><FolderPlus size={15}/></i><span>New folder “{wanted}”</span></button>}
        {!found.length&&!make&&<p role="status">There is no folder yet. Type a name to make one.</p>}
      </div>
    </div>
  </Dialog>;
}
