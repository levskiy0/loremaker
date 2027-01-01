import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {ArrowRight,BookOpen,CircleAlert,CircleCheck,CirclePlay,CircleStop,CornerDownRight,FileOutput,FormInput,GitFork,ListPlus,MessageCircleQuestion,Plus,Settings2,Trash2,UserRound,Workflow,X,Zap} from 'lucide-react';
import {Button,Combobox,Field,MultiSelect} from '../kit/Controls';
import {Checkbox,NumberInput} from '../kit/Inputs';
import {Changes} from './Changes';
import {Menu} from '../kit/Patterns';
import {Diagram,type DiagramEdge,type DiagramNode} from '../kit/Diagram';
import {useKept,useRequest,useSteady,useWorkspace} from '../entities/data';
import {readDocument,type Operation} from '../host';
import {TextField,useSchema} from '../schema/controls';
import {Article} from '../entities/Article';
import {SidePanel} from '../entities/SidePanel';
import {Group} from '../kit/Group';
import {FeatureOff} from '../Features';
import {Missing} from '../pages/Board';
import {PageHead} from '../pages/PageHead';
import {RecordPicker} from '../pages/Pickers';
import {newId} from '../pages/data';
import type {ValueChange,Flow as Definition,FlowIssue,FlowStep,Run,Variable} from '../pages/types';
import {words} from '../planning/changes';
import {connect,disconnect,explainIssue,freeOutcome,isNumber,keyFrom,kindNames,outcomeName,plural,redrawFlow,redrawStep,summary,type Drawn,type FlowDoc,type Operand,type StepDoc,type StepEdge} from './model';
import {ConditionEditor,OperandPicker,SubjectCategory,ValueInput,shapeOf} from './ConditionEditor';
import {flowSources,useExpressionNames,type Lookup} from './names';
import {definitionFor} from './roles';
import {Runner} from './Runner';
import {useSpeakers} from './Feed';
import {Glyph} from '../entities/Picture';
import {Heading} from '../entities/Direct';
import {useComing} from '../entities/inline';
import './flow.css';

const icons:Record<string,ReactNode>={start:<CirclePlay size={17}/>,step:<ArrowRight size={17}/>,input:<FormInput size={17}/>,condition:<GitFork size={17}/>,choice:<MessageCircleQuestion size={17}/>,
  action:<Zap size={17}/>,subscenario:<Workflow size={17}/>,output:<FileOutput size={17}/>,end:<CircleStop size={17}/>};
const addable=['step','input','condition','choice','action','subscenario','output','end'];
const types=[{id:'text',name:'Text'},{id:'integer',name:'Whole number'},{id:'decimal',name:'Number'},{id:'boolean',name:'Yes / no'},{id:'date',name:'Date'},{id:'enum',name:'Choice'}];

export function Flow({id,play,focus}:{id:string,play?:boolean,focus?:string}){
  const {client,openPage,onSelect,update,write,notice}=useWorkspace(),{project,editable:now}=useSchema(),editable=useSteady(now);
  const ref={project,id};
  const read=useRequest({type:'scenarioValidate',flow:ref}),data=useKept(read?.data,project+'/'+id,read?.error);
  const header=useRequest({type:'get',ref}),got=useKept(header?.data,project+'/'+id,header?.error),doc=got?.header as FlowDoc|undefined;
  const [picked,pick]=useState<string>(),[panel,setPanel]=useState<'step'|'settings'|'run'|undefined>(play?'run':undefined);
  // Chosen in the structure: it is picked right here.
  useEffect(()=>{if(focus){pick(focus);setPanel('step')}},[focus]);
  const [run,setRun]=useState<Run>();
  // The process and whom it runs for come from two answers. They are shown together.
  const both=useMemo(():Drawn|undefined=>data?.flows[id]&&(!got||got.revision===data.revision)?{flow:data.flows[id],subject:(doc?.scenario as {subject?:string}|undefined)?.subject}:undefined,[data,got,id]);
  const answer=useKept(both,project+'/'+id,read?.error),[over,come]=useComing<Drawn>(answer,both&&data?.revision),drawn=useMemo(()=>answer&&over(answer),[answer,over]);
  const flow=drawn?.flow,subject=drawn?.subject;
  const variables=useMemo(()=>[...flow?.inputs??[],...flow?.variables??[]],[flow]);
  const names=useExpressionNames(flowSources(flow),variables,subject),speakerOf=useSpeakers(Object.values(flow?.steps??{}));
  if(/FEATURE_DISABLED/.test(read?.error??''))return <FeatureOff feature="scenarios"/>;
  if(/NOT_FOUND/.test(read?.error??''))return <Missing kind="process"/>;
  if(!data||!flow)return <div className="ls-empty" aria-busy={!read?.error||undefined}>{read?.error&&<><h1>The process cannot be shown</h1><p>Ask the owner of the project for access.</p></>}</div>;
  const steps=Object.values(flow.steps),step=picked?flow.steps[picked]:undefined;
  const issues=data.issues.filter(issue=>issue.flow===id),of=(step?:string)=>issues.filter(issue=>issue.step===step);
  const fail=(error:Error)=>notice('Not saved. '+error.message);
  const change=(target:string,next:(doc:StepDoc)=>StepDoc,type?:string)=>void come(now=>({...now,flow:{...now.flow,steps:{...now.flow.steps,[target]:redrawStep(now.flow.steps[target],next,type)}}}),
    ()=>update('flow/'+id,[{id:target,change:doc=>next(doc as StepDoc)}])).catch(fail);
  const configure=(next:(scenario:NonNullable<FlowDoc['scenario']>)=>Record<string,unknown>)=>void come(now=>redrawFlow(now,next),
    ()=>update('flow/'+id,[{id,change:doc=>({...doc,scenario:next((doc as FlowDoc).scenario??{})}) as never}])).catch(fail);
  const select=(next?:string)=>{pick(next);setPanel(next?panel==='run'?'run':'step':panel==='step'?undefined:panel)};
  const outcomes=(step:FlowStep)=>step.transitions.map(item=>item.outcome);
  async function link(from:string,to:string,outcome?:string,label?:string){
    const source=flow!.steps[from],way=outcome??freeOutcome(source.kind,outcomes(source));
    if(way===undefined){notice('The process is over at an end step.');return}
    const type=await definitionFor(client,'relation','transition');
    if(!type){notice('The project has no relation for arrows between steps.');return}
    const edge=newId('edge');
    change(from,doc=>connect(doc,type,{project,id:to},source.kind,way,edge,label??(source.kind==='choice'?'Answer '+(source.transitions.length+1):undefined)),type);
  }
  async function add(kind:string,after=picked){
    const created='ent-'+crypto.randomUUID();
    // A new step stands in the chain: after the selected one, or right before the end.
    const last=[...steps].reverse().find(item=>item.transitions.some(way=>flow!.steps[way.to]?.kind==='end'));
    const source=after?flow!.steps[after]:kind==='end'?undefined:last;
    const branches=source?.kind==='condition'||source?.kind==='choice';
    const cut=kind==='end'?undefined:!after?source?.transitions.find(way=>flow!.steps[way.to]?.kind==='end'):branches?undefined:source?.transitions[0];
    const way=!source||cut||kind==='end'&&source.transitions.length&&!branches?undefined:freeOutcome(source.kind,outcomes(source));
    try{
      const [category,type]=await Promise.all([definitionFor(client,'category','step'),definitionFor(client,'relation','transition')]);
      if(!category)throw Error('The project has no category for steps.');
      await write('flow/'+id,async base=>{
        const blank={lore:2 as const,kind:'entity',id:created,name:kindNames[kind],category,parent:id,order:Math.max(0,steps.length),step:{type:kind,...kind==='input'?{inputs:flow!.inputs.slice(0,1).map(item=>item.key)}:{}},body:''} as StepDoc;
        const made=cut&&type?connect(blank,type,{project,id:cut.to},kind,freeOutcome(kind,[])!,newId('edge'),kind==='choice'?'Answer 1':undefined):blank;
        const ops:Operation[]=[{op:'put',doc:made as never}],undo:Operation[]=[];
        if(source&&type&&(cut||way!==undefined)){
          const before=await readDocument(client,{project,id:source.id},base) as StepDoc;
          ops.push({op:'put',doc:cut?{...before,relations:((before.relations??[]) as StepEdge[]).map(edge=>edge.id===cut.id?{...edge,target:{project,id:created}}:edge)} as never:connect(before,type,{project,id:created},source.kind,way!,newId('edge'),source.kind==='choice'?'Answer '+(source.transitions.length+1):undefined) as never});
          undo.push({op:'put',doc:before as never});
        }
        return {ops,undo:[...undo,{op:'remove',id:created}]};
      });
      pick(created);setPanel('step');
    }catch(error){fail(error as Error)}
  }
  async function remove(target:string){
    pick(undefined);setPanel(undefined);
    const before=steps.filter(item=>item.id!==target&&item.transitions.some(way=>way.to===target)).map(item=>item.id);
    await write('flow/'+id,async base=>{
      const docs=await Promise.all([target,...before].map(async id=>await readDocument(client,{project,id},base) as StepDoc));
      return {ops:[...docs.slice(1).map((doc):Operation=>({op:'put',doc:disconnect(doc,edge=>edge.target?.id===target) as never})),{op:'remove',id:target}],undo:docs.map((doc):Operation=>({op:'put',doc:doc as never}))};
    },'Step deleted').catch(fail);
  }
  // Each click goes to the next step that needs something.
  function next(){
    const marked=[...new Set(issues.map(issue=>issue.step))],target=marked[(marked.indexOf(picked)+1)%marked.length];
    pick(target);setPanel(target?'step':'settings');
  }
  // A step of another process is shown at the step that called it.
  const at=run&&(run.current?.flow===id?run.step:[...run.trace].reverse().find(item=>item.flow===id&&item.kind==='subscenario')?.step);
  const been=new Set(run?.trace.filter(item=>item.flow===id).map(item=>item.step));
  const boxes=steps.map((item):DiagramNode=>{
    const bad=of(item.id).length>0,speaker=speakerOf(item),line=speaker?.name??summary(item,flow,names);
    return {id:item.id,width:226,height:64,label:(item.name??'Step')+', '+kindNames[item.kind]+(bad?', needs attention':''),tone:bad?'error':been.has(item.id)?'ready':undefined,shape:item.kind==='start'||item.kind==='end'?'pill':undefined,
      content:<span className="lw-box" data-kind={item.kind}>{speaker&&!bad?<Glyph face={speaker.face}/>:<i>{bad?<CircleAlert size={17}/>:icons[item.kind]}</i>}<span><strong>{item.name}</strong><small>{line||kindNames[item.kind]}</small></span></span>};
  });
  const lines=steps.flatMap(item=>item.transitions.filter(way=>flow.steps[way.to]).map((way):DiagramEdge=>({id:item.id+'/'+way.id,from:item.id,to:way.to,label:way.label??(item.kind==='condition'?outcomeName(item.kind,way.outcome):undefined),
    tone:at===way.to&&been.has(item.id)?'active':undefined})));
  return <div className="lp-canvas">
    <Diagram direction="auto" label={'Process '+flow.name} nodes={boxes} edges={lines} selected={picked} current={at} onSelect={select}
      onOpen={target=>{const call=flow.steps[target]?.call;if(call)openPage({kind:'flow',id:call.id});else if(target)onSelect(target,'Wiki')}} onConnect={editable?(from,to)=>{if(to)void link(from,to)}:undefined}/>
    <PageHead id={id} kind="flow" name={flow.name??'Process'} floating>
      {editable&&<Menu label="Add step" text="Step" icon={<Plus size={15}/>} commands={addable.map(kind=>({name:kindNames[kind],icon:icons[kind],run:()=>void add(kind)}))}/>}
      <Button aria-pressed={panel==='settings'} onClick={()=>setPanel(panel==='settings'?undefined:'settings')}><Settings2 size={15}/>Values</Button>
      <Button aria-pressed={panel==='run'} onClick={()=>setPanel(panel==='run'?undefined:'run')}><CirclePlay size={15}/>Try it</Button>
      <Button variant="icon" aria-label="Open the article" title="Open the article" onClick={()=>onSelect(id,'Wiki')}><BookOpen size={15}/></Button></PageHead>
    {!!issues.length&&<div className="lp-links lw-issues"><span><Button title="Show the next one" onClick={next}><CircleAlert size={15}/>{plural(issues.length,'thing')} to fix</Button></span></div>}
    {panel&&<SidePanel key={panel==='step'?picked:panel} label={panel==='run'?'Try the process':panel==='settings'?'Values of the process':'Step '+(step?.name??'')}
      kind={panel==='run'?'Try it':panel==='settings'?'Values':step?kindNames[step.kind]:'Step'} icon={panel==='run'?<CirclePlay size={18}/>:panel==='settings'?<Settings2 size={18}/>:icons[step?.kind??'step']}
      name={panel==='step'?step?.name??'':undefined} rename={step&&editable?name=>change(step.id,doc=>({...doc,name})):undefined}
      actions={panel==='step'&&step&&editable&&<Button variant="icon" aria-label="Delete step" title="Delete step" onClick={()=>void remove(step.id)}><Trash2 size={16}/></Button>}
      close={()=>{setPanel(undefined);if(panel==='step')pick(undefined)}}>
      {panel==='run'&&<Runner within={subject} id={id} flows={data.flows} names={names} ready={data.valid} auto={play} onRun={setRun} onStep={pick}/>}
      {panel==='settings'&&<Settings flow={flow} names={names} subject={subject} editable={editable} configure={configure} variables={variables}/>}
      {panel==='step'&&(step?<Step key={step.id} step={step} flow={flow} flows={data.flows} issues={of(step.id)} names={names} subject={subject} editable={editable} variables={variables}
        change={next=>change(step.id,next)} link={(to,outcome,label)=>void link(step.id,to,outcome,label)} openFlow={target=>openPage({kind:'flow',id:target})} configure={configure}/>:<p>Opening…</p>)}
    </SidePanel>}
  </div>;
}
type Configure=(next:(scenario:NonNullable<FlowDoc['scenario']>)=>Record<string,unknown>)=>void;

function Step({step,flow,flows,issues,names,subject,editable,variables,change,link,openFlow,configure}:{step:FlowStep,flow:Definition,flows:Record<string,Definition>,issues:FlowIssue[],names:Lookup,subject?:string,editable:boolean,variables:Variable[],
  change:(next:(doc:StepDoc)=>StepDoc)=>void,link:(to:string,outcome?:string,label?:string)=>void,openFlow:(id:string)=>void,configure:Configure}){
  const {project}=useSchema(),{update,notice}=useWorkspace();
  const [choosing,choose]=useState(false),[casting,cast]=useState(false),[fresh,setFresh]=useState<string>();
  const speaker=useSpeakers([step])(step);
  const set=(patch:Record<string,unknown>)=>change(doc=>{
    const next:Record<string,unknown>={...doc.step,...patch};
    for(const key of Object.keys(patch))if(patch[key]===undefined)delete next[key];
    return {...doc,step:next};
  });
  const others=Object.values(flow.steps).filter(item=>item.id!==step.id&&item.kind!=='start').map(item=>({id:item.id,name:item.name??'Step',detail:kindNames[item.kind]}));
  const edges=(edge:(old:StepEdge)=>StepEdge)=>change(doc=>({...doc,relations:((doc.relations??[]) as StepEdge[]).map(edge)}));
  const drop=(way:string)=>change(doc=>disconnect(doc,edge=>edge.id===way));
  const text=useRequest({type:'section',ref:{project,id:step.id}});
  const body=useKept(text?.data,step.id,text?.error)?.items.join('');
  const child=step.call?flows[(step.call as {id:string}).id]:undefined;
  const record=(value:unknown)=>(value&&typeof value==='object'?value:{}) as Record<string,unknown>;
  const mapped=(key:'inputs'|'outputs',entry:string,value:unknown)=>set({[key]:Object.fromEntries(Object.entries({...record(step[key]),[entry]:value}).filter(([,item])=>item!==undefined&&item!==''))});
  function addValue(){
    const title=fresh?.trim();
    setFresh(undefined);
    if(!title)return;
    const key=keyFrom(title,variables.map(item=>item.key));
    // The new value and its use belong to one change.
    void update('flow/value',[{id:flow.id,change:doc=>({...doc,scenario:{...(doc as FlowDoc).scenario,inputs:[...(doc as FlowDoc).scenario?.inputs??[],{key,name:title,type:'text'}]}}) as never},
      {id:step.id,change:doc=>({...doc,step:{...(doc as StepDoc).step,inputs:[...(step.inputs as string[]??[]),key]}}) as never}]);
  }
  // A number named right where it is changed: it starts at zero, and its first change is saved with it.
  const counted=(put:(doc:StepDoc,changes:ValueChange[])=>StepDoc)=>(title:string,changes:(key:string)=>ValueChange[])=>{
    const key=keyFrom(title,[...variables,...flow.outputs].map(item=>item.key));
    void update('flow/value',[{id:flow.id,change:doc=>({...doc,scenario:{...(doc as FlowDoc).scenario,variables:[...(doc as FlowDoc).scenario?.variables??[],{key,name:title,type:'integer',value:0}]}}) as never},
      {id:step.id,change:doc=>put(doc as StepDoc,changes(key)) as never}]).catch(error=>notice('Not saved. '+(error as Error).message));
  };
  const ways=step.kind==='condition'?['true','false','unknown']:step.kind==='choice'||step.kind==='end'?[]:['next'];
  return <fieldset className="la-form" disabled={!editable}>
    {!!issues.length&&<div className="lw-todo" role="note"><CircleAlert size={15}/><ul>{issues.map((issue,i)=><li key={i}>{explainIssue(issue,flow)}</li>)}</ul></div>}
    {step.kind!=='start'&&<Field label="Kind"><Combobox label="Kind" value={step.kind} options={addable.map(kind=>({id:kind,name:kindNames[kind]}))} onChange={type=>set({type})}/></Field>}
    <Field label="Who speaks"><div className="lw-speaker"><Button onClick={()=>cast(true)}>{speaker?<Glyph face={speaker.face}/>:<UserRound size={15}/>}{speaker?.name??'Nobody, it is told'}</Button>
      {step.speaker&&<Button variant="icon" aria-label="Nobody speaks" title="Nobody speaks" onClick={()=>set({speaker:undefined})}><X size={14}/></Button>}</div></Field>
    <div className="lw-said"><Heading optional label="Line" placeholder={speaker?'What '+speaker.name+' says…':'What is said or happens here…'} value={step.description??''}
      commit={async(_,next)=>change(doc=>{const {description:__,...rest}=doc;return (next?{...rest,description:next}:rest) as StepDoc})}/></div>
    <div className="lw-text">{body!==undefined&&<Article key={step.id} refId={step.id} text={body} label="Notes" placeholder="Add notes, a longer text or a table…" editable={editable} save={async next=>{change(doc=>next(doc) as StepDoc)}}/>}</div>
    {step.kind==='input'&&<Group id="step/ask for" title="Ask for" label="Ask for"><MultiSelect label="Values to ask for" placeholder="Choose values" value={(step.inputs as string[]|undefined)??[]} options={variables.map(item=>({id:item.key,name:item.name??words(item.key)}))} onChange={inputs=>set({inputs})}/>
      {fresh===undefined?<Button onClick={()=>setFresh('')}><Plus size={14}/>New value</Button>:<input autoFocus className="lk-input" aria-label="Name of the new value" placeholder="For example, Order number" value={fresh} onChange={event=>setFresh(event.target.value)} onBlur={addValue} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur();if(event.key==='Escape'){event.stopPropagation();setFresh(undefined)}}}/>}</Group>}
    {step.kind==='condition'&&<Group id="step/decides" title="Is it true that…" label="Decides"><ConditionEditor label="Decision" value={step.when} onChange={when=>set({when})} {...{variables,names,subject}}/></Group>}
    {step.kind==='action'&&<Group id="step/does" title="What it does" label="Does"><ActionName key={step.id} value={step.action?.name??''} save={next=>set({action:{...step.action,name:next||undefined}})}/>
      {!!variables.length&&<><h3>While trying it out, assume</h3>{Object.entries(record(step.action?.simulate)).map(([key,value])=>{const known=variables.find(item=>item.key===key);return <div className="lw-assume" key={key}><span>{known?.name??words(key)}</span>
          <ValueInput label={'Assumed '+(known?.name??words(key))} shape={shapeOf({input:key},names)} value={value} onChange={next=>set({action:{...step.action,simulate:Object.fromEntries(Object.entries({...record(step.action?.simulate),[key]:next}).filter(([,item])=>item!==undefined))}})}/></div>})}
        <Menu label="Assume a value" icon={<Plus size={14}/>} commands={variables.filter(item=>!(item.key in record(step.action?.simulate))).map(item=>({name:item.name??words(item.key),run:()=>set({action:{...step.action,simulate:{...record(step.action?.simulate),[item.key]:item.type==='boolean'?true:['integer','number'].includes(item.type)?0:item.type==='decimal'?'0':item.type==='date'?new Date().toISOString().slice(0,10):item.options?.length?typeof item.options[0]==='string'?item.options[0]:item.options[0].key:'Example'}}})}))}/></>}</Group>}
    {step.kind==='subscenario'&&<Group id="step/runs" title="Runs another process" label="Runs"><div className="lw-call">{step.call&&<Button variant="secondary" onClick={()=>openFlow((step.call as {id:string}).id)}><Workflow size={14}/>{child?.name??names.record((step.call as {id:string}).id)??'Open'}</Button>}
        <Button onClick={()=>choose(true)}>{step.call?'Change':'Choose a process'}</Button></div>
      {!!child?.inputs.length&&<><h3>Give it</h3>{child.inputs.map(input=><div className="lw-map" key={input.key}><span>{input.name??words(input.key)}{input.required&&<b title="Required"> *</b>}</span>
        <OperandPicker fixed label={input.name??words(input.key)} other={{type:input.type,unit:input.unit}} value={record(step.inputs)[input.key] as Operand|undefined} onChange={value=>mapped('inputs',input.key,value)} {...{variables,names,subject}}/></div>)}</>}
      {!!child?.outputs.length&&<><h3>Keep its result in</h3>{child.outputs.map(output=><div className="lw-map" key={output.key}><span>{output.name??words(output.key)}</span>
        <Combobox label={'Keep '+(output.name??words(output.key))} placeholder="Do not keep" value={String(record(step.outputs)[output.key]??'')} options={[{id:'',name:'Do not keep'},...variables.filter(item=>item.type===output.type).map(item=>({id:item.key,name:item.name??words(item.key)}))]} onChange={value=>mapped('outputs',output.key,value)}/></div>)}</>}</Group>}
    {step.kind==='output'&&<Group id="step/gives" title="Gives back" label="Gives">{flow.outputs.map(output=><div className="lw-map" key={output.key}><span>{output.name??words(output.key)}</span>
      <OperandPicker fixed label={output.name??words(output.key)} other={{type:output.type,unit:output.unit}} value={record(step.outputs)[output.key] as Operand|undefined} onChange={value=>mapped('outputs',output.key,value)} {...{variables,names,subject}}/></div>)}
      {!flow.outputs.length&&<Button onClick={()=>configure(old=>({...old,outputs:[...old.outputs??[],{key:'result',name:'Result',type:'text'}]}))}><Plus size={14}/>Add a result</Button>}</Group>}
    <Group id="step/changes" title="Changes values" label="Changes values"><Changes label="Changes of the step" value={step.changes} onChange={changes=>set({changes})} {...{variables,names,subject}}
      create={counted((doc,changes)=>({...doc,step:{...doc.step,changes}}))}/></Group>
    {ways.length>0&&<Group id="step/then" title="Then" label="Then">{ways.map(outcome=>{
      const way=step.transitions.find(item=>item.outcome===outcome),label=outcome==='next'?'Next step':outcomeName(step.kind,outcome);
      if(outcome==='unknown'&&!way)return <Combobox key={outcome} label="If it is not known" placeholder="If it is not known, ask for the value" value="" options={others} onChange={to=>link(to,'unknown')}/>;
      return <div className="lw-way" key={outcome}><span>{step.kind==='condition'?label:<CornerDownRight size={15}/>}</span><Combobox label={label} placeholder="Choose a step" value={way?.to??''} options={others} onChange={to=>link(to,outcome)}/>
        {way?<Button variant="icon" aria-label={'Remove '+label} title="Remove the arrow" onClick={()=>drop(way.id)}><X size={14}/></Button>:<i/>}</div>;
    })}</Group>}
    {step.kind==='choice'&&<Group id="step/answers" title="Answers" label="Answers">{step.transitions.map((way,i)=><Answer key={way.id} label={'Answer '+(i+1)} way={way} options={others} rename={label=>edges(edge=>edge.id===way.id?{...edge,label}:edge)}
        to={target=>edges(edge=>edge.id===way.id?{...edge,target:{project,id:target}}:edge)} remove={()=>drop(way.id)}
        condition={<ConditionEditor empty="Offer only when…" label={'Answer '+(i+1)+' condition'} value={way.when} onChange={when=>edges(edge=>{if(edge.id!==way.id)return edge;const {when:_,...rest}=edge;return when?{...rest,when}:rest})} {...{variables,names,subject}}/>}
        changes={<Changes label={'Answer '+(i+1)+' changes'} value={way.changes} onChange={changes=>edges(edge=>{if(edge.id!==way.id)return edge;const {changes:_,...rest}=edge;return changes?{...rest,changes}:rest})} {...{variables,names,subject}}
          create={counted((doc,changes)=>({...doc,relations:((doc.relations??[]) as StepEdge[]).map(edge=>edge.id===way.id?{...edge,changes}:edge)}) as StepDoc)}/>}/>)}
      {!!others.length&&<Button onClick={()=>link(others[0].id)}><ListPlus size={14}/>Add answer</Button>}</Group>}
    {step.kind==='end'&&<p><CircleCheck size={14}/> The process is over here.</p>}
    {casting&&<RecordPicker single title="Who speaks" close={()=>cast(false)} onPick={([id])=>set({speaker:{project,id}})}/>}
    {choosing&&<RecordPicker single role="scenario" title="Choose a process" present={[flow.id]} close={()=>choose(false)} onPick={([id])=>set({call:{project,id},inputs:undefined,outputs:undefined})}/>}
  </fieldset>;
}
function ActionName({value,save}:{value:string,save:(text:string)=>void}){
  const [text,setText]=useState(value);
  return <input className="lk-input" aria-label="What it does" placeholder="For example, Send the refund" value={text} onChange={event=>setText(event.target.value)} onBlur={()=>{if(text.trim()!==value)save(text.trim())}} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}}/>;
}
function Answer({label,way,options,rename,to,remove,condition,changes}:{label:string,way:FlowStep['transitions'][number],options:{id:string,name:string}[],rename:(text:string)=>void,to:(id:string)=>void,remove:()=>void,condition:ReactNode,changes:ReactNode}){
  const [text,setText]=useState(way.label??'');
  return <div className="lw-answer" role="group" aria-label={label}><div><input className="lk-input" aria-label={label+' text'} value={text} onChange={event=>setText(event.target.value)} onBlur={()=>{const next=text.trim();if(next&&next!==way.label)rename(next)}} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}}/>
    <Button variant="icon" aria-label={'Remove '+label.toLowerCase()} title="Remove" onClick={remove}><X size={14}/></Button></div>
    <div className="lw-way"><span><CornerDownRight size={15}/></span><Combobox label={label+' leads to'} value={way.to} options={options} onChange={to}/><i/></div>{!!way.when&&<p className="lw-hint">Offered only when</p>}{condition}{!!way.changes?.length&&<p className="lw-hint">What it changes</p>}{changes}</div>;
}

function Settings({flow,names,subject,editable,configure,variables}:{flow:Definition,names:Lookup,subject?:string,editable:boolean,configure:Configure,variables:Variable[]}){
  const list=(key:'inputs'|'variables'|'outputs',title:string,hint:string)=><Group id={"step/"+title} title={title}>{!flow[key].length&&<p className="lw-hint">{hint}</p>}
    {flow[key].map(item=><ValueRow key={item.key} item={item} required={key==='inputs'} begins={key==='variables'} save={next=>configure(old=>({...old,[key]:(old[key]??[]).map(value=>value.key===item.key?next(value):value)}))}
      remove={()=>configure(old=>({...old,[key]:(old[key]??[]).filter(value=>value.key!==item.key)}))}/>)}
    <Button onClick={()=>configure(old=>({...old,[key]:[...old[key]??[],{...key==='variables'?{value:0}:{},key:keyFrom('value',[...old.inputs??[],...old.variables??[],...old.outputs??[]].map(item=>item.key)),name:'New value',type:key==='variables'?'integer':'text'}]}))}><Plus size={14}/>Add</Button></Group>;
  return <fieldset className="la-form" disabled={!editable}>
    <SubjectCategory value={subject} onChange={subject=>configure(({...old})=>{const next=old as Record<string,unknown>;if(subject)next.subject=subject;else delete next.subject;return next})}/>
    <Group id="step/may start when" title="May start when" label="May start when"><ConditionEditor label="Start" value={flow.requires} empty="Any time. Add a condition" onChange={requires=>configure(({requires:_,...old})=>requires?{...old,requires}:old)} {...{variables,names,subject}}/></Group>
    {list('inputs','Values it asks for','Order number, amount, reason: what a person enters.')}
    {list('variables','Values it keeps','Score, life, charge of a weapon: steps and answers change them. Write {Score} in a line to show one.')}
    {list('outputs','Results','What another process or a person gets at the end.')}
  </fieldset>;
}
// Every edit changes only its own part of the newest value, so quick edits in a row all stay.
function ValueRow({item,required,begins,save,remove}:{item:Variable,required?:boolean,begins?:boolean,save:(next:(item:Variable)=>Variable)=>void,remove:()=>void}){
  const [name,setName]=useState(item.name??words(item.key)),[unit,setUnit]=useState(item.unit??'');
  const enter=(event:React.KeyboardEvent<HTMLInputElement>)=>{if(event.key==='Enter')event.currentTarget.blur()};
  const label=item.name??words(item.key),number=isNumber(item.type),mode=item.type==='integer'?'integer':'decimal';
  const limit=(text:string)=>text===''?undefined:item.type==='integer'?Number(text):text;
  const put=(patch:Partial<Variable>)=>save(old=>Object.fromEntries(Object.entries({...old,...patch}).filter(([,value])=>value!==undefined)) as Variable);
  const unitField=number&&<input className="lk-input" aria-label={'Unit of '+label} placeholder={begins?'None':'Unit'} value={unit} onChange={event=>setUnit(event.target.value)} onKeyDown={enter} onBlur={()=>{if(unit.trim()!==(item.unit??''))put({unit:unit.trim()||undefined})}}/>;
  return <div className="lw-value" role="group" aria-label={label}><input className="lk-input" aria-label="Name" value={name} onChange={event=>setName(event.target.value)} onKeyDown={enter} onBlur={()=>{const next=name.trim();if(next&&next!==item.name)put({name:next});else setName(label)}}/>
    <Combobox label={'Type of '+label} value={item.type} options={types} onChange={type=>put({type,unit:undefined,min:undefined,max:undefined,options:type==='enum'?['Yes','No']:undefined,value:begins&&isNumber(type)?type==='decimal'?'0':0:undefined})}/>
    <Button variant="icon" aria-label={'Remove '+label} title="Remove" onClick={remove}><X size={14}/></Button>
    {!begins&&unitField}
    {item.type==='enum'&&<input className="lk-input lw-options" aria-label={'Options of '+label} defaultValue={item.options?.map(option=>typeof option==='string'?option:option.name??option.key).join(', ')} onKeyDown={enter}
      onBlur={event=>{const next=event.target.value.split(',').map(text=>text.trim()).filter(Boolean);const known=item.options??[];if(next.length)put({options:next.map(text=>known.find(option=>typeof option!=='string'&&(option.name??option.key)===text)??text)})}}/>}
    {begins&&<div className="lw-begins"><label><span>Starts at</span><ValueInput label={label+' starts at'} shape={{type:item.type,options:item.options?.map(option=>typeof option==='string'?{id:option,name:option}:{id:option.key,name:option.name??option.key})}} value={item.value} onChange={value=>put({value})}/></label>
      {number&&<><label><span>Unit</span>{unitField}</label>
        <label><span>At least</span><NumberInput label={label+' at least'} mode={mode} step="1" placeholder="Any" value={String(item.min??'')} onChange={min=>put({min:limit(min)})}/></label>
        <label><span>At most</span><NumberInput label={label+' at most'} mode={mode} step="1" placeholder="Any" value={String(item.max??'')} onChange={max=>put({max:limit(max)})}/></label></>}</div>}
    {required&&<Checkbox label="Required" checked={!!item.required} onChange={required=>put({required:required||undefined})}/>}</div>;
}
