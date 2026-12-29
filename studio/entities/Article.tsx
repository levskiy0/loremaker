import {lazy,Suspense,useState,type ReactNode} from 'react';
import {BookOpen,Pencil} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Group} from '../kit/Group';
import {readDocument} from '../host';
import {useSchema} from '../schema/controls';
import type {Entity} from './Drafts';
import {SourceText} from './Direct';
import {Reading} from './Reading';
import {replaced,type Save} from './inline';
import {useWorkspace} from './data';

const RichText=lazy(()=>import('./RichText'));
// One text, read and written in the same place. The page may hold only a
// part of a long one, so the rest is loaded before it can be changed.
export function Article({refId,text,partial,label='Article',placeholder='Write an article…',editable,full,save}:{
  refId:string,text:string,partial?:boolean,label?:string,placeholder?:string,editable:boolean,full?:boolean,save:Save
}){
  const {client,base,project}=useSchema(),{notice}=useWorkspace();
  const [loaded,load]=useState<string>(),[source,setSource]=useState(false),[eager,wait]=useState(false),[bar,setBar]=useState<HTMLElement|null>(null);
  const body=partial?loaded:text;
  const store=(before:string,next:string)=>save(doc=>replaced(doc,'body',before,next));
  async function whole(then?:()=>void){
    if(body===undefined)try{
      if(!client)return;
      load(((await readDocument(client,{project,id:refId},base)) as Entity).body??'');
    }catch{notice('The article is not available right now. Try again in a moment.');return}
    then?.();
  }
  const reading=(go?:()=>void)=><Reading source={body??text} contents={full} compact={!full} edit={editable?go:undefined} placeholder={placeholder}/>;
  const content:ReactNode=source&&body!==undefined?editable?<SourceText label={label} rows={full?14:4} body={body} save={store} close={full?undefined:()=>setSource(false)}/>:<pre>{body}</pre>:
    body===undefined?reading(()=>void whole()):
    <Suspense fallback={reading(()=>wait(true))}><RichText text={body} label={label} placeholder={placeholder} editable={editable} full={full} start={loaded!==undefined||eager} openSource={()=>setSource(true)} bar={bar} save={store}
      fallback={reading(()=>setSource(true))}/></Suspense>;
  return full?<Group id="article" title="Article" className="li-section la-prose" icon={<BookOpen size={15}/>} action={<><span className="lrt-bar" ref={setBar}/>
    {editable&&body===undefined&&<Button aria-label="Edit article" onClick={()=>void whole()}><Pencil size={14}/>Edit text</Button>}
    {(editable||!!text)&&<Button aria-pressed={source} title="The text as it is kept in the file" onClick={()=>void whole(()=>setSource(!source))}>Source</Button>}</>}>{content}</Group>:<>{content}</>;
}
