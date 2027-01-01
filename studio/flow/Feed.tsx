import {CircleHelp,CornerDownRight} from 'lucide-react';
import {useFaces,useKept,useRequest} from '../entities/data';
import {Glyph} from '../entities/Picture';
import {Reading} from '../entities/Reading';
import {useSchema} from '../schema/controls';
import type {Flow,FlowStep,Run,Variable} from '../pages/types';
import {fill,kindNames,outcomeName} from './model';
import {Happened} from './Changes';

// Who speaks in the steps of a process, with a name and a portrait.
export function useSpeakers(steps:(FlowStep|undefined)[]){
  const ids=[...new Set(steps.flatMap(step=>step?.speaker?[step.speaker.id]:[]))].sort().slice(0,100);
  const {faces}=useFaces(ids),read=useRequest(ids.length?{type:'page',ids}:undefined),page=useKept(read?.data,ids.join(),read?.error);
  return (step?:FlowStep)=>{
    const id=step?.speaker?.id,name=page?.items.find(item=>item.ref.id===id)?.name;
    return id&&name?{id,name,face:faces.get(id)}:undefined;
  };
}
type Speaker=ReturnType<ReturnType<typeof useSpeakers>>;
// What a step says. A longer text of the step stands in for a missing line.
export function Line({step,variables=[],values,speaker,title,open}:{step:FlowStep,variables?:Variable[],values?:Record<string,unknown>,speaker?:Speaker,title?:boolean,open?:()=>void}){
  const {project}=useSchema();
  const read=useRequest(step.description?undefined:{type:'section',ref:{project,id:step.id}}),body=useKept(read?.data,step.id,read?.error)?.items.join('').trim();
  // The line with the values of that moment in it.
  const source=step.description??body,text=source&&fill(source,variables,values),name=step.name??kindNames[step.kind];
  const heading=title?<h3>{name}</h3>:open?<button type="button" className="lw-link" title="Show this step" onClick={open}>{name}</button>:<strong>{name}</strong>;
  if(!speaker)return <div className="lw-line">{heading}{text&&<div className="lw-story"><Reading source={text}/></div>}</div>;
  return <div className="lw-line" data-speaker><Glyph face={speaker.face}/><div className="lw-bubble"><b>{speaker.name}</b>
    {text?<div className="lw-story"><Reading source={text}/></div>:<p className="lw-story">{name}</p>}{title?<h3 className={text?'lw-quiet':'lk-hidden'}>{name}</h3>:null}</div></div>;
}
// The run as a conversation: what was said, and what was answered.
export function Feed({run,flows,id,said,onStep}:{run:Run,flows:Record<string,Flow>,id:string,said:Record<number,string>,onStep:(id:string)=>void}){
  const speaker=useSpeakers(run.trace.map(item=>flows[item.flow]?.steps[item.step]));
  return <ol className="lw-feed" aria-label="Steps so far">{run.trace.map(item=>{
    const flow=flows[item.flow],step=flow?.steps[item.step],open=item.flow===id?()=>onStep(item.step):undefined;
    if(!step)return <li key={item.seq}>{kindNames[item.kind]}</li>;
    const variables=[...flow.inputs,...flow.variables],happened=!!item.changes?.length&&<Happened changes={item.changes} variables={variables}/>;
    if(item.kind==='condition'||item.kind==='output'||item.kind==='subscenario')return <li key={item.seq} className="lw-aside">{item.kind==='condition'?<CircleHelp size={13}/>:<CornerDownRight size={13}/>}
      {open?<button type="button" className="lw-link" title="Show this step" onClick={open}>{step.name}</button>:<span>{step.name}</span>}{item.result&&<span>{outcomeName(item.kind,item.result)}</span>}{happened}</li>;
    return <li key={item.seq}><Line step={step} variables={variables} values={item.values} speaker={speaker(step)} open={open}/>{said[item.seq]&&<p className="lw-own">{said[item.seq]}</p>}{happened}</li>;
  })}</ol>;
}
