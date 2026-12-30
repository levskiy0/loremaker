import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowDown,ArrowUp,BookOpen,Ellipsis,Pencil,Plus,Trash2} from 'lucide-react';
import {Button} from '../kit/Controls';
import {fold} from '../kit/Group';
import {Menu} from '../kit/Overlays';
import {readDocument} from '../host';
import {useSchema} from '../schema/controls';
import {Article} from './Article';
import {add,articles,cleanName,free,move,remove,rename,split} from './documents';
import type {Entity} from './Drafts';
import {useWorkspace} from './data';
import type {Save} from './inline';

// After the short description: any number of articles, each with a name the
// person gives it. Nothing empty takes up space.
export function Texts({refId,body,partial,editable,full,save,more}:{
  refId:string,body:string,partial:boolean,editable:boolean,full:boolean,save:Save,more?:ReactNode
}){
  const {client,base,project}=useSchema(),{notice}=useWorkspace();
  const [whole,load]=useState<string>(),[writing,write]=useState(false),[naming,setNaming]=useState<string>(),[fresh,setFresh]=useState<string>();
  // The other articles stand after the first, so a long one hides them.
  useEffect(()=>{
    if(!partial||!client)return;
    let live=true;
    readDocument(client,{project,id:refId},base).then(doc=>{if(live)load((doc as Entity).body)},()=>{});
    return ()=>{live=false};
  },[partial,client,project,refId,base]);
  const all=partial?whole??body:body,{article}=split(all),list=articles(all),cut=partial&&!split(body).documents.length;
  const failed=(error:Error)=>notice('Not saved. '+error.message);
  const change=(run:(body:string)=>string)=>save(doc=>({...doc,body:run(doc.body)}));
  const group=(name:string)=>'document/'+refId+'/'+name;
  // In the side panel named articles start folded, on the page they start open.
  const show=(name:string,open:boolean)=>fold(group(name)+(full?'':':open'),full?!open:open);
  const adding=useRef(false);
  function create(){
    // A second quick press is the same wish, not a second article.
    if(adding.current)return;
    adding.current=true;
    let name='';
    change(text=>{name=free(articles(text).map(item=>item.name),'Article');return add(text,name)})
      .then(()=>{show(name,true);setFresh(name+'#0');setNaming(name+'#0')},failed).finally(()=>{adding.current=false});
  }
  function named(id:string,name:string){
    setNaming(undefined);
    const old=list.find(item=>item.id===id),next=cleanName(name);
    if(!old||!next||next===old.name)return;
    const wanted=free(list.filter(item=>item.id!==id).map(item=>item.name),next);
    show(wanted,true);
    if(fresh===id)setFresh(wanted+'#0');
    change(text=>rename(text,id,wanted)).catch(failed);
  }
  // An article that was just asked for is shown before it has a word.
  const shown=!article.trim()&&writing?[{id:'',name:'Article',text:''},...list]:list;
  const actions=(id:string,name:string,at:number)=>editable&&<Menu label={'Actions for '+name} icon={<Ellipsis size={16}/>} commands={[
    {name:'Rename',icon:<Pencil size={15}/>,run:()=>setNaming(id)},
    ...at>0?[{name:'Move up',icon:<ArrowUp size={15}/>,run:()=>{change(text=>move(text,id,-1)).catch(failed)}}]:[],
    ...at<list.length-1?[{name:'Move down',icon:<ArrowDown size={15}/>,run:()=>{change(text=>move(text,id,1)).catch(failed)}}]:[],
    {name:'Delete',icon:<Trash2 size={15}/>,run:()=>{change(text=>remove(text,id)).then(()=>{if(!id)write(false);notice('“'+name+'” deleted. Undo brings it back.')},failed)}}]}/>;
  return <>
    {shown.map(({id,name})=>{
      const at=list.findIndex(item=>item.id===id),opening=fresh===id&&naming===undefined;
      const heading=naming===id?<NameInput value={name} done={next=>named(id,next)}/>:undefined,action=at>=0&&actions(id,name,at);
      if(!id)return <Article key="first" refId={refId} text={body} partial={partial} editable={editable} full={full} start={writing&&!article.trim()} save={save}
        group={{id:'article',title:name,icon:<BookOpen size={15}/>,heading,action}}/>;
      return <Article key={id+(opening?'!':'')} part={id} refId={refId} text={all} label={name} placeholder="Write here…" editable={editable} full={full} start={opening} save={save}
        group={{id:group(name),title:name,closed:!full,icon:<BookOpen size={15}/>,heading,action}}/>;
    })}
    {cut&&more}
    {editable&&<div className="la-texts">
      <Button onClick={()=>{if(shown.length||cut)create();else{fold('article',false);write(true)}}}><Plus size={14}/>Article</Button>
    </div>}
  </>;
}
function NameInput({value,done}:{value:string,done:(name:string)=>void}){
  const input=useRef<HTMLInputElement>(null),over=useRef(false);
  const finish=(name:string)=>{if(over.current)return;over.current=true;done(name)};
  useEffect(()=>{input.current?.focus();input.current?.select()},[]);
  return <input ref={input} className="la-textname" aria-label="Article name" defaultValue={value} maxLength={120} onBlur={event=>finish(event.target.value)}
    onKeyDown={event=>{
      if(event.nativeEvent.isComposing)return;
      if(event.key==='Enter'){event.preventDefault();finish(event.currentTarget.value)}
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(value)}
    }}/>;
}
