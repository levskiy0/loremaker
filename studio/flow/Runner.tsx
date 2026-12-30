import {useEffect,useRef,useState} from 'react';
import {Check,CircleAlert,Play,RotateCcw,UserRound,X} from 'lucide-react';
import {Button} from '../kit/Controls';
import {RecordPicker} from '../pages/Pickers';
import {useRequest,useWorkspace} from '../entities/data';
import {useSchema} from '../schema/controls';
import type {Flow,Run} from '../pages/types';
import {words} from '../planning/changes';
import {explainReason,kindNames,outcomeName,stops,tell} from './model';
import {ValueInput} from './ConditionEditor';
import type {Lookup} from './names';

// A rehearsal. Values live in this run only, no record and no service is touched.
export function Runner({within,id,flows,names,ready,onRun,onStep}:{within?:string,id:string,flows:Record<string,Flow>,names:Lookup,ready:boolean,onRun:(run?:Run)=>void,onStep:(id:string)=>void}){
  const {client,notice}=useWorkspace(),{project}=useSchema();
  const [run,setRun]=useState<Run>(),[subject,setSubject]=useState<string>(),[choosing,choose]=useState(false);
  const [values,setValues]=useState<Record<string,unknown>>({}),[busy,setBusy]=useState(false);
  const alive=useRef(true),current=useRef<string>(undefined);
  current.current=run?.id;
  // Leaving the page forgets the run.
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;if(current.current)void client.query({type:'scenarioReset',run:current.current}).catch(()=>{})}},[client]);
  const who=useRequest(subject?{type:'page',ids:[subject]}:undefined)?.data?.items[0]?.name;
  function keep(next?:Run){setRun(next);setValues({});onRun(next)}
  async function ask(load:()=>Promise<{run:Run}>){
    setBusy(true);
    try{const {run}=await load();if(alive.current)keep(run)}
    catch(error){if(alive.current)notice(/NOT_FOUND/.test(String(error))?'This run is over. Start again.':/INVALID_INPUT/.test(String(error))?'A value does not fit. Check what you entered.':'The run did not go on. Start again.')}
    finally{if(alive.current)setBusy(false)}
  }
  const start=()=>ask(async()=>{
    if(run)await client.query({type:'scenarioReset',run:run.id}).catch(()=>{});
    return client.query({type:'scenarioStart',flow:{project,id},mode:'simulation',...subject&&{subject:{project,id:subject}}});
  });
  const event=()=>'event-'+crypto.randomUUID();
  const reset=()=>{if(run)void client.query({type:'scenarioReset',run:run.id}).catch(()=>{});keep()};
  const flow=flows[run?.current?.flow??id],step=run&&flow?.steps[run.step];
  const named=(key:string)=>[...flow?.inputs??[],...flow?.variables??[],...flow?.outputs??[]].find(item=>item.key===key);
  const shown=(value:unknown,unit?:string):string=>typeof value==='boolean'?value?'Yes':'No':value&&typeof value==='object'?tell({value:(value as {value?:unknown}).value,unit:(value as {unit?:string}).unit},names):String(value)+(unit?' '+unit:'');
  // What the step tells is the story of a text quest.
  const story=step?.description&&<p className="lw-story">{step.description}</p>;
  const inputs=run?.status==='waiting_input'?run.waiting?.inputs??[]:[];
  const finished=run&&!['waiting_input','waiting_choice'].includes(run.status);
  return <section className="lw-run" aria-label="Try it">
    <div className="lw-who"><UserRound size={15}/><span>{subject?'Runs for '+(who??'…'):'Runs for nobody in particular'}</span>
      <Button onClick={()=>choose(true)}>{subject?'Change':'Choose'}</Button>{subject&&<Button variant="icon" aria-label="Run for nobody" title="Clear" onClick={()=>{setSubject(undefined);reset()}}><X size={14}/></Button>}</div>
    {!run&&<><p>Walk through the process with made-up values. Nothing is saved or sent.</p>
      <Button variant="primary" disabled={!ready||busy} onClick={()=>void start()}><Play size={15}/>Start</Button>{!ready&&<p className="lw-hint">Fix the marked steps first.</p>}</>}
    {run&&<div className="lw-now" aria-live="polite" data-status={run.status} data-result={run.status==='completed'?step?.result:undefined}>
      {run.status==='waiting_input'&&<form onSubmit={event_=>{event_.preventDefault();void ask(()=>client.query({type:'scenarioStep',run:run.id,eventId:event(),step:run.step,inputs:values}))}}>
        <h3>{step?.name}</h3>{story}
        {inputs.map(input=><label key={input.key} className="lw-ask"><span>{input.name??words(input.key)}</span><ValueInput label={input.name??words(input.key)} value={values[input.key]}
          shape={{type:input.type,unit:input.unit,options:input.options?.map(option=>typeof option==='string'?{id:option,name:option}:{id:option.key,name:option.name??option.key})}}
          onChange={value=>setValues(old=>({...old,[input.key]:value}))}/></label>)}
        {!inputs.length&&run.waiting?.reasons.map((reason,i)=><p key={i} className="lw-hint">{explainReason(reason,names)}.</p>)}
        {!!inputs.length&&<Button variant="primary" type="submit" disabled={busy||inputs.some(input=>values[input.key]===undefined)}>Continue</Button>}</form>}
      {run.status==='waiting_choice'&&<><h3>{step?.name}</h3>{story}<div className="lw-answers">{run.choices?.map(choice=><Button key={choice.key} variant="secondary" disabled={busy}
        onClick={()=>void ask(()=>client.query({type:'scenarioChoose',run:run.id,eventId:event(),step:run.step,choice:choice.key}))}>{choice.label??words(choice.key)}</Button>)}</div></>}
      {run.status==='completed'&&<><h3>{step?.result==='failed'?<CircleAlert size={16}/>:<Check size={16}/>}Finished: {step?.name??'Done'}</h3>{story}
        {!!Object.keys(run.output??{}).length&&<dl aria-label="Results">{Object.entries(run.output!).map(([key,value])=><div key={key}><dt>{flows[id]?.outputs.find(item=>item.key===key)?.name??words(key)}</dt><dd>{shown(value,flows[id]?.outputs.find(item=>item.key===key)?.unit)}</dd></div>)}</dl>}</>}
      {run.status==='failed'&&<p className="lk-error" role="alert"><CircleAlert size={15}/>{stops[run.stop??'']??'The run stopped.'}</p>}
      {run.status==='blocked'&&<><h3>It may not start yet</h3><p>{flow?.requires?'What it needs first is not true'+(subject?'.':'. Choose who it runs for.'):'Something is missing.'}</p>{flow?.requires&&!subject&&<Button variant="primary" onClick={()=>choose(true)}><UserRound size={15}/>Choose who</Button>}</>}
      {run.status==='review_required'&&<p role="alert">The process changed while you were trying it. Start again.</p>}
      {run.status==='stopped'&&<p role="alert">{stops[run.stop??'']??'The run stopped.'}</p>}
    </div>}
    {run&&<div className="lw-again"><Button variant={finished&&run.status!=='blocked'?'primary':'secondary'} disabled={busy||!ready} onClick={()=>void start()}><RotateCcw size={14}/>Start again</Button><Button onClick={reset}>Stop</Button></div>}
    {!!Object.keys(run?.variables??{}).length&&<><h3>Values now</h3><dl aria-label="Values now">{Object.entries(run!.variables).map(([key,value])=><div key={key}><dt>{named(key)?.name??words(key)}</dt><dd>{shown(value,named(key)?.unit)}</dd></div>)}</dl></>}
    {!!run?.trace.length&&<><h3>Steps so far</h3><ol className="lw-trace" aria-label="Steps so far">{run.trace.map(item=>{
      const own=flows[item.flow]?.steps[item.step];
      const answer=item.kind==='choice'?own?.transitions.find(way=>way.outcome===item.result)?.label:item.result&&item.kind==='condition'?outcomeName(item.kind,item.result):undefined;
      return <li key={item.seq}><button type="button" disabled={item.flow!==id} onClick={()=>onStep(item.step)}>{own?.name??kindNames[item.kind]}</button><small>{answer??(item.flow!==id?flows[item.flow]?.name:kindNames[item.kind])}</small></li>;
    })}</ol></>}
    {choosing&&<RecordPicker single within={within} title="Run it for" close={()=>choose(false)} onPick={([next])=>{setSubject(next);reset()}}/>}
  </section>;
}
