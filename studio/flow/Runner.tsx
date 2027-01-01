import {useEffect,useRef,useState} from 'react';
import {Check,CircleAlert,Lock,Play,RotateCcw,Undo2,UserRound,X} from 'lucide-react';
import {Button} from '../kit/Controls';
import {RecordPicker} from '../pages/Pickers';
import {settled,useRequest,useWorkspace} from '../entities/data';
import {useSchema} from '../schema/controls';
import type {Flow,Run} from '../pages/types';
import {words} from '../planning/changes';
import {describe,explainReason,stops,tell} from './model';
import {Feed,Line,useSpeakers} from './Feed';
import {ValueInput} from './ConditionEditor';
import type {Lookup} from './names';

// A rehearsal. Values live in this run only, no record and no service is touched.
type Answer={type:'choice'|'input',step:string,payload:unknown,text:string};
export function Runner({within,id,flows,names,ready,auto,onRun,onStep}:{within?:string,auto?:boolean,id:string,flows:Record<string,Flow>,names:Lookup,ready:boolean,onRun:(run?:Run)=>void,onStep:(id:string)=>void}){
  const {client,notice,written}=useWorkspace(),{project}=useSchema();
  const [run,setRun]=useState<Run>(),[subject,setSubject]=useState<string>(),[choosing,choose]=useState(false);
  const [values,setValues]=useState<Record<string,unknown>>({}),[busy,setBusy]=useState(false);
  // The answers so far. They are repeated to go one of them back.
  const [said,say]=useState<Record<number,string>>({}),log=useRef<Answer[]>([]),end=useRef<HTMLDivElement>(null);
  const forced=useRef(false),alive=useRef(true),current=useRef<string>(undefined);
  current.current=run?.id;
  // Leaving the page forgets the run.
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;if(current.current)void client.query({type:'scenarioReset',run:current.current}).catch(()=>{})}},[client]);
  const who=useRequest(subject?{type:'page',ids:[subject]}:undefined)?.data?.items[0]?.name;
  function keep(next?:Run){setRun(next);setValues({});onRun(next)}
  async function ask(load:()=>Promise<{run:Run}>){
    setBusy(true);
    try{await written();const {run}=await load();if(alive.current)keep(run)}
    catch(error){if(alive.current)notice(/NOT_FOUND/.test(String(error))?'This run is over. Start again.':/INVALID_INPUT/.test(String(error))?'A value does not fit. Check what you entered.':'The run did not go on. Start again.')}
    finally{if(alive.current)setBusy(false)}
  }
  const send=(run:string,{type,step,payload}:Answer)=>{
    const command={run,eventId:'event-'+crypto.randomUUID(),step};
    // The same event is sent again, so an answer never counts twice.
    return settled(()=>client.query(type==='choice'?{type:'scenarioChoose',...command,choice:payload as string}:{type:'scenarioStep',...command,inputs:payload as Record<string,unknown>}));
  };
  const start=(answers:Answer[]=[],who=subject)=>ask(async()=>{
    if(current.current)await client.query({type:'scenarioReset',run:current.current}).catch(()=>{});
    let next:{run:Run}=await settled(()=>client.query({type:'scenarioStart',flow:{project,id},mode:'simulation',...forced.current&&{force:true},...who&&{subject:{project,id:who}}}));
    const told:Record<number,string>={};
    log.current=[];
    for(const answer of answers){
      if(next.run.step!==answer.step)break;
      told[next.run.trace.length+1]=answer.text;
      next=await send(next.run.id,answer);
      log.current.push(answer);
    }
    say(told);
    return next;
  });
  const reply=(answer:Omit<Answer,'step'>)=>run&&void ask(async()=>{
    const own={...answer,step:run.step},next=await send(run.id,own);
    log.current.push(own);
    say(old=>({...old,[run.trace.length+1]:own.text}));
    return next;
  });
  const reset=()=>{if(run)void client.query({type:'scenarioReset',run:run.id}).catch(()=>{});log.current=[];say({});keep()};
  // Opened with Play it does not wait for another click.
  const begun=useRef(false);
  useEffect(()=>{if(auto&&ready&&!begun.current){begun.current=true;void start()}},[auto,ready]);
  // The conversation goes on at the bottom, like in a messenger.
  const length=run?.trace.length??0;
  useEffect(()=>{if(length)end.current?.scrollIntoView?.({block:'nearest',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})},[run]);
  const flow=flows[run?.current?.flow??id],step=run&&flow?.steps[run.step];
  const named=(key:string)=>[...flow?.inputs??[],...flow?.variables??[],...flow?.outputs??[]].find(item=>item.key===key);
  const shown=(value:unknown,unit?:string):string=>typeof value==='boolean'?value?'Yes':'No':value&&typeof value==='object'?tell({value:(value as {value?:unknown}).value,unit:(value as {unit?:string}).unit},names):String(value)+(unit?' '+unit:'');
  const speaker=useSpeakers([step])(step),line=step&&<Line title key={step.id} step={step} speaker={speaker}/>;
  const closed=run?.status==='waiting_choice'?step?.transitions.filter(way=>way.when&&!run.choices?.some(choice=>choice.key===way.outcome))??[]:[];
  const inputs=run?.status==='waiting_input'?run.waiting?.inputs??[]:[];
  const finished=run&&!['waiting_input','waiting_choice'].includes(run.status);
  return <section className="lw-run" aria-label="Try it">
    <div className="lw-who"><UserRound size={15}/><span>{subject?'Runs for '+(who??'…'):'Runs for nobody in particular'}</span>
      <Button onClick={()=>choose(true)}>{subject?'Change':'Choose'}</Button>{subject&&<Button variant="icon" aria-label="Run for nobody" title="Clear" onClick={()=>{setSubject(undefined);reset()}}><X size={14}/></Button>}</div>
    {!run&&<><p>Walk through the process with made-up values. Nothing is saved or sent.</p>
      <Button variant="primary" disabled={!ready||busy} onClick={()=>void start()}><Play size={15}/>Start</Button>{!ready&&<p className="lw-hint">Fix the marked steps first.</p>}</>}
    {!!run?.trace.length&&<Feed run={run} flows={flows} id={id} said={said} onStep={onStep}/>}
    {run&&<div className="lw-now" aria-live="polite" data-status={run.status} data-result={run.status==='completed'?step?.result:undefined}>
      {run.status==='waiting_input'&&<form onSubmit={event=>{event.preventDefault();reply({type:'input',payload:values,text:inputs.map(input=>(input.name??words(input.key))+': '+shown(values[input.key],input.unit)).join(', ')||'Continue'})}}>
        {line}
        {inputs.map(input=><label key={input.key} className="lw-ask"><span>{input.name??words(input.key)}</span><ValueInput label={input.name??words(input.key)} value={values[input.key]}
          shape={{type:input.type,unit:input.unit,options:input.options?.map(option=>typeof option==='string'?{id:option,name:option}:{id:option.key,name:option.name??option.key})}}
          onChange={value=>setValues(old=>({...old,[input.key]:value}))}/></label>)}
        {!inputs.length&&run.waiting?.reasons.map((reason,i)=><p key={i} className="lw-hint">{explainReason(reason,names)}.</p>)}
        {!!inputs.length&&<Button variant="primary" type="submit" disabled={busy||inputs.some(input=>values[input.key]===undefined)}>Continue</Button>}</form>}
      {run.status==='waiting_choice'&&<>{line}<div className="lw-answers">{run.choices?.map(choice=><Button key={choice.key} variant="secondary" disabled={busy}
        onClick={()=>reply({type:'choice',payload:choice.key,text:choice.label??words(choice.key)})}>{choice.label??words(choice.key)}</Button>)}
        {closed.map(way=><p key={way.id} className="lw-closed"><Lock size={13}/><span>{way.label??words(way.outcome)}<small>Only when {describe(way.when,names)}</small></span></p>)}</div></>}
      {run.status==='completed'&&<><h3>{step?.result==='failed'?<CircleAlert size={16}/>:<Check size={16}/>}Finished: {step?.name??'Done'}</h3>
        {!!Object.keys(run.output??{}).length&&<dl aria-label="Results">{Object.entries(run.output!).map(([key,value])=><div key={key}><dt>{flows[id]?.outputs.find(item=>item.key===key)?.name??words(key)}</dt><dd>{shown(value,flows[id]?.outputs.find(item=>item.key===key)?.unit)}</dd></div>)}</dl>}</>}
      {run.status==='failed'&&<p className="lk-error" role="alert"><CircleAlert size={15}/>{stops[run.stop??'']??'The run stopped.'}</p>}
      {run.status==='blocked'&&<><h3>It may not start yet</h3><p>{flow?.requires?'It needs: '+describe(flow.requires,names)+'.':'Something is missing.'}</p>
        {flow?.requires&&<div className="lw-again">{!subject&&<Button variant="primary" onClick={()=>choose(true)}><UserRound size={15}/>Choose who</Button>}
          <Button variant={subject?'primary':'secondary'} disabled={busy} onClick={()=>{forced.current=true;void start()}}><Play size={15}/>Play anyway</Button></div>}</>}
      {run.status==='review_required'&&<p role="alert">The process changed while you were trying it. Start again.</p>}
      {run.status==='stopped'&&<p role="alert">{stops[run.stop??'']??'The run stopped.'}</p>}
    </div>}
    {run&&<div className="lw-again"><Button variant={finished&&run.status!=='blocked'?'primary':'secondary'} disabled={busy||!ready} onClick={()=>void start()}><RotateCcw size={14}/>Start again</Button>
      {!!log.current.length&&<Button disabled={busy||!ready} onClick={()=>void start(log.current.slice(0,-1))}><Undo2 size={14}/>One answer back</Button>}<Button onClick={reset}>Stop</Button></div>}
    <div ref={end}/>
    {!!Object.keys(run?.variables??{}).length&&<><h3>Values now</h3><dl aria-label="Values now">{Object.entries(run!.variables).map(([key,value])=><div key={key}><dt>{named(key)?.name??words(key)}</dt><dd>{shown(value,named(key)?.unit)}</dd></div>)}</dl></>}
    {choosing&&<RecordPicker single within={within} title="Run it for" close={()=>choose(false)} onPick={([next])=>{setSubject(next);if(auto&&run)void start([],next);else reset()}}/>}
  </section>;
}
