import {lazy,Suspense,useState,type ReactNode} from 'react';
import {Pencil} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Group} from '../kit/Group';
import {readDocument} from '../host';
import {useSchema} from '../schema/controls';
import type {Entity} from './Drafts';
import {SourceText} from './Direct';
import {Reading} from './Reading';
import {edit,split} from './documents';
import type {Save} from './inline';
import {useWorkspace} from './data';

const RichText=lazy(()=>import('./RichText'));
// One text, read and written in the same place. The page may hold only a
// part of a long one, so the rest is loaded before it can be changed.
// The article, or the added document named by `part`. With `group` it gets a
// heading of its own that folds.
export function Article({refId,text:all,part,partial:some,label='Article',placeholder='Write an article…',editable,full,start,group,save}:{
  part?:string,start?:boolean,group?:Omit<Parameters<typeof Group>[0],'children'>,refId:string,text:string,partial?:boolean,label?:string,placeholder?:string,editable:boolean,full?:boolean,save:Save
}){
  const {client,base,project}=useSchema(),{notice}=useWorkspace();
  const pieces=split(all),text=part===undefined?pieces.article:pieces.documents.find(item=>item.id===part)?.text??'';
  // A document that follows proves that the article before it is all here.
  const partial=some&&!pieces.documents.length;
  const [loaded,load]=useState<string>(),[source,setSource]=useState(false),[eager,wait]=useState(false);
  const body=partial?loaded:text;
  const store=(before:string,next:string)=>save(doc=>({...doc,body:edit(doc.body,part,before,next)}));
  async function whole(then?:()=>void){
    if(body===undefined)try{
      if(!client)return;
      load(split(((await readDocument(client,{project,id:refId},base)) as Entity).body??'').article);
    }catch{notice('The article is not available right now. Try again in a moment.');return}
    then?.();
  }
  const reading=(go?:()=>void)=><Reading source={body??text} contents={full} compact={!full} edit={editable?go:undefined} placeholder={placeholder}/>;
  const content:ReactNode=source&&body!==undefined?editable?<SourceText label={label} rows={full?14:4} body={body} save={store} close={full?undefined:()=>setSource(false)}/>:<pre>{body}</pre>:
    body===undefined?reading(()=>void whole()):
    <Suspense fallback={reading(()=>wait(true))}><RichText text={body} label={label} placeholder={placeholder} editable={editable} full={full} start={start||loaded!==undefined||eager} openSource={()=>setSource(true)} save={store}
      fallback={reading(()=>setSource(true))}/></Suspense>;
  return group?<Group className="li-section la-prose" {...group} action={<span className="la-acts">
    {editable&&body===undefined&&<Button aria-label="Edit article" onClick={()=>void whole()}><Pencil size={14}/>Edit text</Button>}
    {(editable||!!text)&&<Button aria-pressed={source} title="The text as it is kept in the file" onClick={()=>void whole(()=>setSource(!source))}>Source</Button>}{group.action}</span>}>{content}</Group>:<>{content}</>;
}
