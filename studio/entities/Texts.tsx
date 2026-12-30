import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowDown,ArrowUp,BookOpen,Ellipsis,FileText,Pencil,Plus,Trash2} from 'lucide-react';
import {Button} from '../kit/Controls';
import {fold} from '../kit/Group';
import {Menu} from '../kit/Overlays';
import {readDocument} from '../host';
import {useSchema} from '../schema/controls';
import {Article} from './Article';
import {add,cleanName,free,move,remove,rename,split} from './documents';
import type {Entity} from './Drafts';
import {useWorkspace} from './data';
import type {Save} from './inline';

// After the short description: one article, if there is something to tell,
// and any number of further documents. Nothing empty takes up space.
export function Texts({refId,body,partial,editable,full,save,more}:{
  refId:string,body:string,partial:boolean,editable:boolean,full:boolean,save:Save,more?:ReactNode
}){
  const {client,base,project}=useSchema(),{notice}=useWorkspace();
  const [whole,load]=useState<string>(),[writing,write]=useState(false),[naming,setNaming]=useState<string>(),[fresh,setFresh]=useState<string>();
  // Documents stand after the article, so a long one hides them from the first part.
  useEffect(()=>{
    if(!partial||!client)return;
    let live=true;
    readDocument(client,{project,id:refId},base).then(doc=>{if(live)load((doc as Entity).body)},()=>{});
    return ()=>{live=false};
  },[partial,client,project,refId,base]);
  const all=partial?whole??body:body,{article,documents}=split(all),cut=partial&&!split(body).documents.length;
  const failed=(error:Error)=>notice('Not saved. '+error.message);
  const change=(run:(body:string)=>string)=>save(doc=>({...doc,body:run(doc.body)}));
  const group=(name:string)=>'document/'+refId+'/'+name;
  // In the side panel documents start folded, on the page they start open.
  const show=(name:string,open:boolean)=>fold(group(name)+(full?'':':open'),full?!open:open);
  const adding=useRef(false);
  function create(){
    // A second quick press is the same wish, not a second document.
    if(adding.current)return;
    adding.current=true;
    let name='';
    change(text=>{name=free(split(text).documents.map(item=>item.name),'Document');return add(text,name)})
      .then(()=>{show(name,true);setFresh(name+'#0');setNaming(name+'#0')},failed).finally(()=>{adding.current=false});
  }
  function named(id:string,name:string){
    setNaming(undefined);
    const old=documents.find(item=>item.id===id),next=cleanName(name);
    if(!old||!next||next===old.name)return;
    const wanted=free(documents.filter(item=>item.id!==id).map(item=>item.name),next);
    show(wanted,true);
    if(fresh===id)setFresh(wanted+'#0');
    change(text=>rename(text,id,wanted)).catch(failed);
  }
  const visible=writing||!!article.trim();
  return <>
    {visible&&<Article refId={refId} text={body} partial={partial} editable={editable} full={full} start={writing&&!article.trim()} save={save}
      group={{id:'article',title:'Article',icon:<BookOpen size={15}/>}}/>}
    {cut&&more}
    {documents.map(({id,name},at)=><Article key={id+(fresh===id&&naming===undefined?'!':'')} part={id} refId={refId} text={all} label={name} placeholder="Write here…" editable={editable} full={full} start={fresh===id&&naming===undefined} save={save}
      group={{id:group(name),title:name,closed:!full,icon:<FileText size={15}/>,
        heading:naming===id?<NameInput value={name} done={next=>named(id,next)}/>:undefined,
        action:editable&&<Menu label={'Actions for '+name} icon={<Ellipsis size={16}/>} commands={[
          {name:'Rename',icon:<Pencil size={15}/>,run:()=>setNaming(id)},
          ...at?[{name:'Move up',icon:<ArrowUp size={15}/>,run:()=>{change(text=>move(text,id,-1)).catch(failed)}}]:[],
          ...at<documents.length-1?[{name:'Move down',icon:<ArrowDown size={15}/>,run:()=>{change(text=>move(text,id,1)).catch(failed)}}]:[],
          {name:'Delete',icon:<Trash2 size={15}/>,run:()=>{change(text=>remove(text,id)).then(()=>notice('“'+name+'” deleted. Undo brings it back.'),failed)}}]}/>}}/>)}
    {editable&&<div className="la-texts">
      {!visible&&<Button onClick={()=>{fold('article',false);write(true)}}><Plus size={14}/>Article</Button>}
      <Button onClick={create}><Plus size={14}/>Document</Button>
    </div>}
  </>;
}
function NameInput({value,done}:{value:string,done:(name:string)=>void}){
  const input=useRef<HTMLInputElement>(null),over=useRef(false);
  const finish=(name:string)=>{if(over.current)return;over.current=true;done(name)};
  useEffect(()=>{input.current?.focus();input.current?.select()},[]);
  return <input ref={input} className="la-textname" aria-label="Document name" defaultValue={value} maxLength={120} onBlur={event=>finish(event.target.value)}
    onKeyDown={event=>{
      if(event.nativeEvent.isComposing)return;
      if(event.key==='Enter'){event.preventDefault();finish(event.currentTarget.value)}
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(value)}
    }}/>;
}
