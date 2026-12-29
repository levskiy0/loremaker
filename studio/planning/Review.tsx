import {useEffect,useState,useRef} from 'react';
import {ArrowRight,Bot,Check,GitPullRequestArrow,Minus,Pencil,Plus,Quote,TriangleAlert,Undo2,X} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Feedback} from '../kit/Collection';
import {More,useKept,useLabels,useRequest,useWindow,useWorkspace} from '../entities/data';
import {useSchema} from '../schema/controls';
import {useTitles} from '../schema/SchemaReview';
import {PageHead} from '../pages/PageHead';
import type {Proposal,ProposalReview} from '../pages/types';
import {changesOf,labelFor,lineDiff,type Change} from './changes';
import './planning.css';

const states={pending:'Waits for you',approved:'Published',rejected:'Declined'};
const when=(text?:string)=>text?new Date(text).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
export function Proposals({id}:{id?:string}){
  const {project}=useSchema(),{openPage}=useWorkspace();
  const list=useWindow({type:'proposals',limit:50} as const);
  const data=useKept(list.data,project,list.error);
  if(/ACCESS_DENIED|FORBIDDEN/.test(list.error??''))return <div className="ls-empty"><h1>Suggestions are private</h1><p>Only the owner of the project can review them.</p></div>;
  const waiting=data?.items.filter(item=>item.state==='pending')??[],past=data?.items.filter(item=>item.state!=='pending')??[];
  const row=(item:Proposal)=><li key={item.ref.id}><button type="button" aria-current={id===item.ref.id||undefined} onClick={()=>openPage({kind:'proposals',id:item.ref.id})}>
    <strong>{item.name}</strong><small><Bot size={13}/>{item.principal} · {when(item.created)}</small>{item.state!=='pending'&&<em data-state={item.state}>{states[item.state]}</em>}</button></li>;
  return <div className="lp-page lt-reviews" data-open={!!id||undefined}>
    <div className="lt-queue"><PageHead kind="proposals" name="Suggestions"/>
      {data&&!data.items.length&&<div className="lp-empty"><GitPullRequestArrow size={30}/><h2>No suggestions</h2><p>When an agent proposes a change, it waits here. Nothing in the project changes until you approve it.</p></div>}
      {!!waiting.length&&<section aria-label="Waiting"><h3>Waiting for you</h3><ul>{waiting.map(row)}</ul></section>}
      {!!past.length&&<section aria-label="Decided"><h3>Decided</h3><ul>{past.map(row)}</ul></section>}
      <More previous={list.previous} next={list.next} label="suggestions"/></div>
    {id&&<Detail key={id} id={id}/>}
  </div>;
}

function Detail({id}:{id:string}){
  const {client,openPage,notice}=useWorkspace();
  const {editable,base}=useSchema();
  const [review,setReview]=useState<ProposalReview>(),[error,setError]=useState(''),[changed,setChanged]=useState(false);
  const [busy,setBusy]=useState(''),[attempt,again]=useState(0);
  // A newer project needs a fresh look before anybody can say yes. Reading a
  // suggestion makes the project check itself, which alone is nothing new.
  const seen=useRef(base);
  if(base)seen.current=base;
  const revision=seen.current;
  useEffect(()=>{
    let live=true;
    client.review(id).then(next=>{if(live){setReview(old=>{if(old&&old.digest!==next.digest&&old.state==='pending'&&next.state==='pending')setChanged(true);return next});setError('')}},
      problem=>{if(!live)return;if(/INDEX_PENDING|BUSY|STALE/.test(String(problem)))setTimeout(()=>{if(live)again(n=>n+1)},400);else setError(/NOT_FOUND/.test(String(problem))?'This suggestion was deleted.':'The suggestion could not be read.')});
    return ()=>{live=false};
  },[client,id,revision,attempt]);
  const title=useTitles([...review?.compare.map(item=>item.ref)??[],...review?.evidence.map(item=>item.ref)??[],...review?.blocking.flatMap(item=>item.ref??[])??[]],
    new Map(review?.compare.flatMap(({ref,proposed,current})=>{const name=(proposed??current)?.name;return typeof name==='string'?[[ref.id,name] as const]:[]})));
  if(error)return <article className="lt-review"><Feedback state="Error">{error}</Feedback></article>;
  if(!review)return <article className="lt-review" aria-busy="true"/>;
  async function act(label:string,run:()=>Promise<void>){
    setBusy(label);
    try{await run()}catch{notice('The decision was not saved. Look at the suggestion again.')}
    finally{setBusy('');again(n=>n+1)}
  }
  const decide=(decision:'approve'|'reject')=>act(decision,async()=>{
    const result=await client.decide(id,review.digest,decision);
    if(result.state==='conflict'){setChanged(true);return}
    setChanged(false);
    notice(decision==='approve'?'Published':'Declined');
  });
  const conflicts=review.compare.filter(item=>item.conflict).length,open=review.state==='pending';
  return <article className="lt-review" aria-label={review.name}>
    <header><Button variant="icon" className="lt-back" aria-label="Back to the list" onClick={()=>openPage({kind:'proposals'})}><X size={16}/></Button>
      <h2>{review.name}</h2><p><Bot size={14}/>{review.principal} · {when(review.created)}{!open&&<em data-state={review.state}>{states[review.state]}</em>}</p></header>
    {changed&&open&&<p role="alert" className="lt-warn"><TriangleAlert size={16}/>The project changed since you opened this. The comparison below is new, please check it again.</p>}
    {!!conflicts&&open&&<p className="lt-warn"><TriangleAlert size={16}/>Somebody edited {conflicts===1?'one of these records':conflicts+' of these records'} after the suggestion was made. Approving replaces that newer text.</p>}
    {!!review.blocking.length&&open&&<p role="alert" className="lk-error">This cannot be published: {review.blocking.slice(0,3).map(item=>item.code.replaceAll('_',' ').toLowerCase()+(item.ref?' in '+title(item.ref.id):'')).join('; ')}.</p>}
    {review.rationale&&<p className="lt-reason">{review.rationale}</p>}
    {!!review.assumptions.length&&<section><h3>Assumes that</h3><ul className="lt-plain">{review.assumptions.map((text,i)=><li key={i}>{text}</li>)}</ul></section>}
    {!!review.evidence.length&&<section><h3>Based on</h3><ul className="lt-plain">{review.evidence.map((item,i)=><li key={i}><Quote size={13}/>{title(item.ref.id)}{item.quote&&<q>{item.quote}</q>}</li>)}</ul></section>}
    <section aria-label="Changes"><h3>Changes</h3>{review.compare.map(item=><Compare key={item.ref.id} item={item} title={title(item.ref.id)} names={title}/>)}</section>
    <footer>{open?<><Button variant="secondary" disabled={!editable||!!busy} onClick={()=>void decide('reject')}><X size={15}/>{busy==='reject'?'Declining…':'Decline'}</Button>
      <Button variant="primary" disabled={!editable||!!busy||!review.valid||!!review.blocking.length} onClick={()=>void decide('approve')}><Check size={15}/>{busy==='approve'?'Publishing…':'Approve and publish'}</Button></>:
      review.state==='approved'&&<Button variant="secondary" disabled={!editable||!!busy} onClick={()=>void act('revert',async()=>{const next=await client.revert(id);openPage({kind:'proposals',id:next.id})})}><Undo2 size={15}/>Suggest the opposite</Button>}</footer>
  </article>;
}

function Compare({item,title,names}:{item:ProposalReview['compare'][number],title:string,names:(id:string)=>string}){
  const {proposed,current,base}=item,doc=(proposed??current??base) as Record<string,unknown>|null;
  const category=typeof doc?.category==='string'?doc.category:undefined;
  const fields=useRequest(category?{type:'definitionFields',parent:category}:undefined);
  const known=new Map(fields?.data?.items.map(field=>[field.key,field.name]));
  const changes=proposed?changesOf(base,current,proposed).filter(change=>!(change.before===undefined&&change.after==='')):[];
  const labels=useLabels(changes.flatMap(change=>[change.before,change.after]));
  const kind=!proposed?'Deleted':!current?'New':'Changed',Icon=!proposed?Minus:!current?Plus:Pencil;
  const show=(value:unknown,change:Change):string=>{
    if(value===undefined||value==='')return 'empty';
    if(change.path[0]==='category'||change.path[0]==='parent')return names(String(value))==='New record'?labels(value)??'another record':names(String(value));
    if(change.path[0]==='relations'){const edge=value as {type:string,target:{id:string}};return names(edge.type)+' → '+names(edge.target.id)}
    if(typeof value==='boolean')return value?'Yes':'No';
    const label=labels(value);
    if(label)return label;
    if(Array.isArray(value))return value.map(part=>typeof part==='object'?'…':String(part)).join(', ')||'empty';
    return typeof value==='object'?Object.entries(value as object).filter(([,part])=>typeof part!=='object').map(([key,part])=>key+': '+part).join(', ')||'details':String(value);
  };
  return <section className="lt-compare" aria-label={kind+' '+title} data-kind={kind}><h4><Icon size={14}/>{title}<small>{kind}</small></h4>
    {!proposed?<p>The record and its links are removed.</p>:!changes.length?<p>Nothing differs any more.</p>:<dl>{changes.map(change=><div key={change.path.join('/')} data-conflict={change.conflict||undefined}>
      <dt>{labelFor(change.path,known)}</dt>
      {change.path[0]==='body'?<dd className="lt-lines">{lineDiff(String(change.before??''),String(change.after??'')).map((line,i)=><span key={i} data-kind={line.kind}>{line.kind==='gap'?'…':line.text||'\u00a0'}</span>)}</dd>:
        <dd>{current&&<><del>{show(change.before,change)}</del><ArrowRight size={13}/></>}<ins>{show(change.after,change)}</ins>{change.conflict&&<small>was {show(change.proposedFrom,change)} when suggested</small>}</dd>}</div>)}</dl>}
  </section>;
}
