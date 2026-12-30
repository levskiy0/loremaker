import {useState} from 'react';
import {ChevronDown,ChevronRight,Link2,Search} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Checkbox,Switch} from '../kit/Inputs';
import {useSchema} from '../schema/controls';
import {folderTree,inside,totalOf,type Folder} from '../schema/tree';
import {useKept,useRequest} from '../entities/data';
import {childrenOf,pathOf,within,type Place} from '../places/model';
import {everything,filtered,folderOf,show,showOnly,stateOf,type Branch,type Filter} from './visibility';
import type {Summary} from '../host';

// What is on the board, arranged by category. Unchecking a branch hides all of it.
export function CategoryFilter({items,names,filter,colorOf,change,onSelect}:{
  items:Summary[],names:Map<string,string>,filter:Filter,colorOf:(id:string)=>string,change:(filter:Filter)=>void,onSelect:(id:string)=>void
}){
  const {project}=useSchema();
  const [text,setText]=useState('');
  const [open,setOpen]=useState<Set<string>>(new Set());
  const found=useRequest({type:'definitions',kind:'category',limit:100});
  const definitions=useKept(found?.data,project,found?.error);
  const members=Map.groupBy(items,item=>item.category??'');
  // The whole project can be chosen from, also what is not on the board now.
  const read=useRequest({type:'folders'}),known=useKept(read?.data,project,read?.error);
  const totals=new Map([...names.keys()].map(id=>[id,members.get(id)?.length??0]));
  for(const {category,total} of known?.items??[])totals.set(category,total);
  const folders=folderTree(definitions?.items??[],totals,names);
  const wanted=text.trim().toLowerCase();
  const matches=(name?:string)=>!!name?.toLowerCase().includes(wanted);
  const places=known?.folders??[];
  function row({id,name,depth,expanded,total,color,group}:{id:string,name:string,depth:number,expanded?:boolean,total:number,color?:string,group:Branch}){
    const state=stateOf(filter,group);
    return <div className="lf-row" style={{paddingLeft:14*depth}}>
      {expanded===undefined?<b/>:<button type="button" aria-expanded={expanded} aria-label={(expanded?'Collapse ':'Expand ')+name}
        onClick={()=>setOpen(old=>{const next=new Set(old);if(!next.delete(id))next.add(id);return next})}>
        {expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</button>}
      <Checkbox label={name} checked={state==='all'} mixed={!state||state==='linked'} onChange={on=>change(show(filter,group,on?'all':'off'))}/>
      <button type="button" className="lf-only" onClick={()=>change(showOnly(group.own,filter.rest==='linked'))} aria-label={'Show only '+name}>Only</button>
      <button type="button" className="lf-link" aria-pressed={state==='linked'} aria-label={'Only linked records of '+name} title="Only records linked to what is shown"
        onClick={()=>change(show(filter,group,state==='linked'?'off':'linked'))}><Link2 size={14}/></button>
      {color&&<i style={{background:color}}/>}<small>{total}</small>
    </div>;
  }
  // A folder lies in its category and is chosen like one.
  function shelf(place:Place,depth:number,inherited:boolean):React.ReactNode{
    const named=inherited||matches(place.name),all=places.filter(other=>within(places,other.id,place.id));
    const children=childrenOf(places,place.id,'records').map(child=>shelf(child,depth+1,named)).filter(Boolean);
    if(!named&&!children.length)return null;
    const key=folderOf(place.id),expanded=children.length?open.has(key)||!!wanted&&!inherited:undefined;
    return <li key={key}>
      {row({id:key,name:place.name||'Untitled',depth,expanded,total:all.reduce((sum,other)=>sum+other.total,0),
        group:{own:[key],below:all.filter(other=>other!==place).map(other=>folderOf(other.id)),above:[...pathOf(places,place.parent).reverse().map(folderOf),place.of!]}})}
      {expanded&&<ul>{children}</ul>}
    </li>;
  }
  function branch(folder:Folder,depth:number,inherited=false):React.ReactNode{
    const named=inherited||!wanted||matches(folder.name);
    const records=(members.get(folder.id)??[]).filter(item=>named||matches(item.name));
    const children=folder.children.map(child=>branch(child,depth+1,!!wanted&&named)).filter(Boolean);
        const ids=inside(folder);
    const shelves=childrenOf(places,undefined,'records',folder.id).map(place=>shelf(place,depth+1,inherited||!wanted||matches(folder.name))).filter(Boolean);
    if(!named&&!records.length&&!children.length&&!shelves.length)return null;
    const expanded=open.has(folder.id)||!!wanted&&!matches(folder.name);
    return <li key={folder.id}>
      {row({id:folder.id,name:folder.name,depth,expanded,total:totalOf(folder),color:colorOf(folder.id),
        group:{own:ids,below:places.filter(place=>place.of&&ids.includes(place.of)).map(place=>folderOf(place.id)),above:[]}})}
      {expanded&&<ul>{children}{shelves}
        {records.slice(0,50).map(item=><li key={item.ref.id}><button type="button" className="lf-record" style={{paddingLeft:14*depth+44}}
          onClick={()=>onSelect(item.ref.id)}>{item.name??'Untitled'}</button></li>)}
        {records.length>50&&<li><small style={{paddingLeft:14*depth+44}}>{records.length-50} more. Search to narrow them down.</small></li>}
      </ul>}
    </li>;
  }
  const rows=folders.map(folder=>branch(folder,0)).filter(Boolean);
  return <div className="lf-box">
    <header><strong>Categories</strong>{filtered(filter)&&<Button onClick={()=>change(everything)}>Show all</Button>}</header>
    <label className="lf-find"><Search size={15}/><input type="search" aria-label="Search categories and records" placeholder="Search" value={text} onChange={event=>setText(event.target.value)}/></label>
    {rows.length?<ul className="lf-tree" aria-label="Categories on the board">{rows}</ul>:<p role="status">Nothing on the board matches “{text.trim()}”.</p>}
    {filter.rest!=='all'&&<Switch label="With linked records of other categories" checked={filter.rest==='linked'} onChange={on=>change({...filter,rest:on?'linked':'off'})}/>}
  </div>;
}
