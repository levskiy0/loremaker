import {useState} from 'react';
import {Check,Search} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Dialog} from '../kit/Overlays';
import {Glyph} from '../entities/Picture';
import {useFaces,useKept,useRequest} from '../entities/data';
import {useSchema} from '../schema/controls';
import {PageIcon,usePages,type Entry} from './data';
import '../quick.css';

// Several records at once. Nothing is written before the last button.
export function RecordPicker({title='Add records',present=[],single,onPick,close}:{title?:string,present?:string[],single?:boolean,
  onPick:(ids:string[])=>void,close:()=>void}){
  const {project}=useSchema();
  const [text,setText]=useState(''),[limit,grow]=useState(30);
  const [chosen,choose]=useState<string[]>([]);
  const wanted=text.trim();
  const found=useRequest(wanted?{type:'search',text:wanted,limit}:{type:'page',limit});
  const kept=useKept(found?.data,project,found?.error);
  const items=kept?.items??[];
  const {faces}=useFaces(items.map(item=>item.ref.id));
  function pick(id:string){
    if(single){onPick([id]);close();return}
    choose(chosen.includes(id)?chosen.filter(other=>other!==id):[...chosen,id]);
  }
  return <Dialog open title={title} onOpenChange={close}>
    <div className="lq-box">
      <div className="lq-input"><Search size={17}/><input data-initial-focus type="search" aria-label="Search records" placeholder="Search records" value={text}
        onChange={event=>{setText(event.target.value);grow(30)}} onKeyDown={event=>{
          if(event.key!=='Enter'||event.nativeEvent.isComposing)return;
          event.preventDefault();
          const first=items.find(item=>!present.includes(item.ref.id));
          if(first)pick(first.ref.id);
        }}/></div>
      <div role="listbox" aria-label="Records" aria-multiselectable={!single} className="lq-list lp-picks" aria-busy={!found?.data}>
        {items.map(item=>{
          const id=item.ref.id,here=present.includes(id),face=faces.get(id);
          return <button type="button" role="option" key={id} aria-label={item.name??'Untitled'} aria-selected={chosen.includes(id)} disabled={here} onClick={()=>pick(id)}>
            <i><Glyph face={face}/></i><span><b>{item.name??'Untitled'}</b><small>{here?'Already here':face?.categoryName}</small></span>{chosen.includes(id)&&<Check size={15}/>}</button>;
        })}
        {!items.length&&!!found?.data&&<p role="status">{wanted?<>Nothing matches “{wanted}”.</>:'There are no records yet.'}</p>}
        {!!kept?.next&&limit<100&&<Button onClick={()=>grow(limit+30)}>Show more</Button>}
      </div>
      {!single&&<div className="lp-pickfoot"><Button onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={!chosen.length} onClick={()=>{onPick(chosen);close()}}>Add{chosen.length?' '+chosen.length:''}</Button></div>}
    </div>
  </Dialog>;
}

export function PagePicker({title='Link to a page',exclude,onPick,close}:{title?:string,exclude?:string,onPick:(entry:Entry)=>void,close:()=>void}){
  const {items}=usePages();
  const [text,setText]=useState('');
  const shown=items.filter(item=>item.mode!=='plan'&&item.ref.id!==exclude&&item.name.toLowerCase().includes(text.trim().toLowerCase()));
  return <Dialog open title={title} onOpenChange={close}>
    <div className="lq-box">
      <div className="lq-input"><Search size={17}/><input data-initial-focus type="search" aria-label="Search pages" placeholder="Search pages" value={text} onChange={event=>setText(event.target.value)}/></div>
      <div role="listbox" aria-label="Pages" className="lq-list lp-picks">
        {shown.map(entry=><button type="button" role="option" aria-selected={false} key={entry.ref.id} aria-label={entry.name} onClick={()=>{onPick(entry);close()}}>
          <i><PageIcon mode={entry.mode}/></i><span><b>{entry.name}</b></span></button>)}
        {!shown.length&&<p role="status">{text?'No pages match.':'Create another page first.'}</p>}
      </div>
    </div>
  </Dialog>;
}
