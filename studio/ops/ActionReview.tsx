import {useEffect,useState} from 'react';
import {Check,CircleHelp,Send,TriangleAlert,X} from 'lucide-react';
import {Button,Field} from '../kit/Controls';
import {SidePanel} from '../entities/SidePanel';
import {settled,useRequest,useWorkspace} from '../entities/data';
import {useSchema} from '../schema/controls';
import type {ActionRecord} from '../pages/types';
import {actionStates} from './WidgetBody';

type Record_=ActionRecord & {audit?:{at:number,actor:string,event:string}[],lookup?:boolean};
const events:Record<string,string>={staged:'Prepared',revised:'Changed',confirmed:'Approved and sent',rejected:'Declined',succeeded:'Done',failed:'Not done',unknown:'No answer came back',interrupted:'Interrupted while sending',reconciled:'Checked with the receiver',resolved:'Settled by hand'};
const when=(at:number)=>new Date(at).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const failures:Record<string,string>={STALE_VERSION:'The record changed after this was prepared. Prepare it again.',REVIEW_REQUIRED:'It changed while you were reading. Look at it once more.',CONFLICT:'Somebody has already decided this.',FORBIDDEN:'You are not allowed to decide this.',INVALID_ACTION:'The receiver does not accept these values.',NOT_FOUND:'It is no longer here.'};

// Exactly what will leave this computer, and one decision about exactly that.
export function ActionReview({id,close,changed}:{id:string,close:()=>void,changed:number}){
  const {client}=useSchema(),{onSelect}=useWorkspace(),[turn,again]=useState(0);
  const read=useRequest({type:'actions'},changed+turn),[kept,keep]=useState<Record_>();
  const [seen,setSeen]=useState<string>(),[error,setError]=useState(''),[busy,setBusy]=useState(false),[edit,setEdit]=useState<{target:string,args:Record<string,string>}>();
  const found=read?.data?.items.find(item=>item.id===id) as Record_|undefined;
  useEffect(()=>{if(found){keep(found);setSeen(old=>old??found.digest)}},[found]);
  const item=found??kept;
  if(!item)return <SidePanel label="Action" kind="External action" icon={<Send size={16}/>} close={close}>{read?.data&&<p className="lw-none">This action is no longer here.</p>}</SidePanel>;
  const {action,state}=item,newer=!!seen&&seen!==item.digest&&state==='pending';
  async function step(input:Record<string,unknown>){
    setBusy(true);setError('');
    try{const next=await settled(()=>client!.action(input)) as Record_;keep(next);setSeen(next.digest);setEdit(undefined);
      if(input.type==='reconcile'&&next.state==='unknown')setError(next.lookup===false?'The receiver cannot tell. Check there yourself and settle it below.':'The receiver does not know yet.')}
    catch(problem){setError(Object.entries(failures).find(([code])=>String(problem).includes(code))?.[1]??'This did not work. Nothing was sent again.')}
    finally{setBusy(false);again(n=>n+1)}
  }
  const args=Object.entries(action.args),plain=(value:unknown)=>typeof value==='string'?value:JSON.stringify(value,null,2);
  function save(){
    const next:Record<string,unknown>={};
    for(const [key,old] of args){
      const text=edit!.args[key];
      if(typeof old==='string'){next[key]=text;continue}
      try{next[key]=JSON.parse(text)}catch{setError('“'+key+'” is not written correctly.');return}
    }
    void step({type:'revise',id,action:{...action,target:edit!.target,args:next}});
  }
  return <SidePanel label="Action" kind="External action" icon={<Send size={16}/>} name={action.actionId.replaceAll('-',' ')} close={close}>
    <div className="lw-form lw-review">
      <p className="lw-state" data-state={state}>{state==='succeeded'?<Check size={15}/>:state==='unknown'?<CircleHelp size={15}/>:state==='failed'?<TriangleAlert size={15}/>:null}{actionStates[state]}</p>
      {item.effect&&<p>{item.effect}.</p>}
      <Field label="Goes to">{edit?<input className="lk-input" aria-label="Goes to" value={edit.target} onChange={event=>setEdit({...edit,target:event.target.value})}/>:<strong className="lw-target">{action.target}</strong>}</Field>
      {args.map(([key,value])=><Field key={key} label={key}>{edit?<textarea className="lk-input" aria-label={key} rows={Math.min(8,plain(value).split('\n').length+1)} value={edit.args[key]} onChange={event=>setEdit({...edit,args:{...edit.args,[key]:event.target.value}})}/>:<pre>{plain(value)}</pre>}</Field>)}
      <Field label="Through"><span>{action.provider}</span></Field>
      {action.subject&&<Button onClick={()=>onSelect(action.subject!.id)}>Open the record it is about</Button>}
      {newer&&<p role="alert" className="lw-note"><TriangleAlert size={15}/><span>It changed while you were reading. Read it again before you decide.</span></p>}
      {error&&<p role="alert" className="lk-error">{error}</p>}
      {state==='pending'&&(edit?<div className="lk-actions"><Button variant="primary" disabled={busy||!edit.target.trim()} onClick={save}>Save changes</Button><Button disabled={busy} onClick={()=>{setEdit(undefined);setError('')}}>Cancel</Button></div>:
        newer?<Button variant="secondary" onClick={()=>setSeen(item.digest)}>I have read the new version</Button>:
        <div className="lk-actions"><Button variant="primary" disabled={busy} onClick={()=>void step({type:'confirm',id,digest:seen})}><Send size={15}/>Approve and send</Button>
          <Button disabled={busy} onClick={()=>setEdit({target:action.target,args:Object.fromEntries(args.map(([key,value])=>[key,plain(value)]))})}>Edit</Button>
          <Button disabled={busy} onClick={()=>void step({type:'reject',id})}><X size={15}/>Decline</Button></div>)}
      {state==='unknown'&&<><p>It was sent, but no answer came back. It will not be sent again by itself.</p><div className="lk-actions"><Button variant="secondary" disabled={busy} onClick={()=>void step({type:'reconcile',id})}>Ask the receiver</Button>
        <Button disabled={busy} onClick={()=>void step({type:'resolve',id,outcome:'succeeded'})}>It was delivered</Button><Button disabled={busy} onClick={()=>void step({type:'resolve',id,outcome:'failed'})}>It was not</Button></div></>}
      {!!item.audit?.length&&<ol className="lw-audit" aria-label="History">{item.audit.map((entry,at)=><li key={at}><span>{events[entry.event]??entry.event}</span><small>{when(entry.at)}</small></li>)}</ol>}
    </div>
  </SidePanel>;
}
