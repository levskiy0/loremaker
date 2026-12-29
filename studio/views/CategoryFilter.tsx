import {useState} from 'react';
import {ChevronDown,ChevronRight,Search} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Checkbox} from '../kit/Inputs';
import {useSchema} from '../schema/controls';
import {folderTree,inside,totalOf,type Folder} from '../schema/tree';
import {useKept,useRequest} from '../entities/data';
import type {Summary} from '../host';

// What is on the board, arranged by category. Unchecking a branch hides all of it.
export function CategoryFilter({items,names,hidden,colorOf,change,onSelect}:{
  items:Summary[],names:Map<string,string>,hidden:string[],colorOf:(id:string)=>string,change:(hidden:string[])=>void,onSelect:(id:string)=>void
}){
  const {project}=useSchema();
  const [text,setText]=useState('');
  const [open,setOpen]=useState<Set<string>>(new Set());
  const found=useRequest({type:'definitions',kind:'category',limit:100});
  const definitions=useKept(found?.data,project,found?.error);
  const members=Map.groupBy(items,item=>item.category??'');
  const folders=folderTree(definitions?.items??[],new Map([...names.keys()].map(id=>[id,members.get(id)?.length??0])),names);
  const wanted=text.trim().toLowerCase();
  const matches=(name?:string)=>!!name?.toLowerCase().includes(wanted);
  const all=folders.flatMap(inside);
  const set=(ids:string[],visible:boolean)=>change(visible?hidden.filter(id=>!ids.includes(id)):[...new Set([...hidden,...ids])]);
  function branch(folder:Folder,depth:number,whole=false):React.ReactNode{
    const named=whole||!wanted||matches(folder.name);
    const records=(members.get(folder.id)??[]).filter(item=>named||matches(item.name));
    const children=folder.children.map(child=>branch(child,depth+1,!!wanted&&named)).filter(Boolean);
    if(!named&&!records.length&&!children.length)return null;
    const ids=inside(folder).filter(id=>names.has(id));
    const off=ids.filter(id=>hidden.includes(id)).length;
    const expanded=open.has(folder.id)||!!wanted&&!matches(folder.name);
    return <li key={folder.id}>
      <div className="lf-row" style={{paddingLeft:14*depth}}>
        <button type="button" aria-expanded={expanded} aria-label={(expanded?'Collapse ':'Expand ')+folder.name}
          onClick={()=>setOpen(old=>{const next=new Set(old);if(!next.delete(folder.id))next.add(folder.id);return next})}>
          {expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</button>
        <Checkbox label={folder.name} checked={off===0} mixed={off>0&&off<ids.length} onChange={visible=>set(ids,visible)}/>
        <button type="button" className="lf-only" onClick={()=>change(all.filter(id=>!ids.includes(id)))} aria-label={'Show only '+folder.name}>Only</button>
        <i style={{background:colorOf(folder.id)}}/><small>{totalOf(folder)}</small>
      </div>
      {expanded&&<ul>{children}
        {records.slice(0,50).map(item=><li key={item.ref.id}><button type="button" className="lf-record" style={{paddingLeft:14*depth+44}}
          onClick={()=>onSelect(item.ref.id)}>{item.name??'Untitled'}</button></li>)}
        {records.length>50&&<li><small style={{paddingLeft:14*depth+44}}>{records.length-50} more. Search to narrow them down.</small></li>}
      </ul>}
    </li>;
  }
  const rows=folders.map(folder=>branch(folder,0)).filter(Boolean);
  return <div className="lf-box">
    <header><strong>Categories</strong>{!!hidden.length&&<Button onClick={()=>change([])}>Show all</Button>}</header>
    <label className="lf-find"><Search size={15}/><input type="search" aria-label="Search categories and records" placeholder="Search" value={text} onChange={event=>setText(event.target.value)}/></label>
    {rows.length?<ul className="lf-tree" aria-label="Categories on the board">{rows}</ul>:<p role="status">Nothing on the board matches “{text.trim()}”.</p>}
  </div>;
}
