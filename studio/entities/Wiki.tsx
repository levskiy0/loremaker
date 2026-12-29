import {useState,type KeyboardEvent} from 'react';
import {ChevronDown,ChevronRight,FileText,FolderOpen} from 'lucide-react';
import {Button} from '../kit/Controls';
import {useSchema} from '../schema/controls';
import {Inspector} from './Inspector';
import {More,useWindow,useWorkspace} from './data';

function Branch({parent,level=1}:{parent?:string,level?:number}){
  const {selection,onSelect}=useWorkspace();
  const [open,set]=useState<string>();
  const rows=useWindow({type:'page',parent:parent??null});
  return <div role="group">
    {rows.data?.items.map(({ref:{id},name})=>{
      const expanded=open===id,Icon=expanded?ChevronDown:ChevronRight;
      return <div key={id}>
        <div className="la-line" style={{paddingLeft:10*Math.min(level-1,10)}}>
          <Button variant="icon" aria-expanded={expanded} aria-label={(expanded?'Collapse ':'Expand ')+(name??id)}
            onClick={()=>set(expanded?undefined:id)}><Icon size={14}/></Button>
          <Button role="treeitem" data-parent={parent} data-entity={id} aria-level={level}
            aria-selected={selection===id} aria-expanded={expanded} onClick={()=>onSelect(id)}
            onKeyDown={e=>{
              if(e.key==='ArrowRight'&&!expanded){e.preventDefault();set(id)}
              if(e.key==='ArrowLeft'&&expanded){e.preventDefault();set(undefined)}
            }}><FileText size={14}/>{name??id}</Button>
        </div>
        {expanded&&<Branch parent={id} level={level+1}/>}
      </div>;
    })}
    {parent&&rows.data&&!rows.data.items.length&&<small>No children</small>}
    <More {...rows} label="articles"/>
  </div>;
}
export function Wiki(){
  const {selection,client}=useWorkspace();
  const {project}=useSchema();
  const [tree,setTree]=useState(false);
  function navigate(event:KeyboardEvent<HTMLDivElement>){
    if(event.defaultPrevented)return;
    const items=[...event.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]')];
    const index=items.indexOf(event.target as HTMLElement);
    if(index<0)return;
    const next=event.key==='ArrowDown'?items[index+1]:event.key==='ArrowUp'?items[index-1]:
      event.key==='Home'?items[0]:event.key==='End'?items.at(-1):
      event.key==='ArrowLeft'?items.find(item=>item.dataset.entity===items[index].dataset.parent):
      event.key==='ArrowRight'?items.find(item=>item.dataset.parent===items[index].dataset.entity):null;
    if(next){event.preventDefault();next.focus()}
  }
  return <section className="la-library" key={project} aria-label="Wiki">
    <Button className="la-show-tree" aria-expanded={tree} onClick={()=>setTree(!tree)}><FolderOpen size={15}/>Articles</Button>
    <div role="tree" aria-label="Articles" className="la-tree" data-open={tree||!selection} onKeyDown={navigate}
      onClick={e=>{if((e.target as Element).closest('[role=treeitem]'))setTree(false)}}>
      <h3>Articles</h3><Branch/>
    </div>
    {selection?<Inspector full client={client} refId={selection}/>:<div className="ls-empty">Choose an article to read.</div>}
  </section>;
}
