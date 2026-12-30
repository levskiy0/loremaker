import {useState,type ReactNode} from 'react';
import {Check,ChevronDown,ListChecks,RotateCcw,Save,Trash2,Undo2} from 'lucide-react';
import {Button} from '../kit/Controls';
import {NumberInput} from '../kit/Inputs';
import {Menu,type Command} from '../kit/Patterns';
import {Confirmation,Dialog} from '../kit/Overlays';
import {TextField} from '../schema/controls';
import {SidePanel} from '../entities/SidePanel';
import {Glyph} from '../entities/Picture';
import type {Face} from '../host';
import type {Build,Progress,RankNode} from '../pages/types';
import {points} from './model';
import {gainText,totals,type Way} from './web';

export const faceOf=(node:RankNode)=>node.face as Face|undefined;
const spent=(progress?:Progress)=>progress?.history.reduce((sum,item)=>sum+item.cost,0)??0;

// Points and builds. Nothing here touches a character.
export function BuilderBar({progress,busy,builds,editable,who,setTotal,undo,reset,load,save,remove,summary,open}:{progress?:Progress,busy:boolean,builds:Build[],editable:boolean,who:ReactNode,open:boolean,
  setTotal:(total:number)=>void,undo:()=>void,reset:()=>void,load:(build:Build)=>void,save:(name:string)=>void,remove:(build:Build)=>void,summary:()=>void}){
  const [naming,name]=useState<string>(),[dropping,drop]=useState<Build>();
  const used=spent(progress),total=used+(progress?.points??0),empty=!progress?.history.length;
  const commands:Command[]=[...builds.map(build=>({name:build.name,hint:points(build.points),icon:<Check size={14}/>,run:()=>load(build)})),
    ...editable&&!empty?[{name:'Save this build…',icon:<Save size={14}/>,run:()=>name('')}]:[],
    ...editable&&builds.length?[{name:'Delete a build',icon:<Trash2 size={14}/>,items:builds.map(build=>({name:build.name,run:()=>drop(build)}))}]:[]];
  return <div className="lp-links lx-who" role="group" aria-label="Builder">
    <span><em aria-label="Points left"><b>{progress?.points??0}</b> left of</em><NumberInput label="Points to spend" mode="integer" min={String(used)} max="9999" value={String(total)} onChange={value=>{if(value!==''&&Number(value)>=used)setTotal(Number(value))}}/></span>
    <span><Button variant="icon" aria-label="Take back the last skill" title="Take back the last skill" disabled={busy||empty} onClick={undo}><Undo2 size={14}/></Button>
      <Button disabled={empty} onClick={reset}><RotateCcw size={14}/>Start over</Button></span>
    <span>{!!commands.length&&<Menu label="Builds" text="Builds" icon={<ChevronDown size={14}/>} commands={commands}/>}
      <Button aria-pressed={open} onClick={summary}><ListChecks size={15}/>Summary</Button></span>
    <span>{who}</span>
    {naming!==undefined&&<Dialog open title="Save this build" onOpenChange={()=>name(undefined)}><form onSubmit={event=>{event.preventDefault();if(naming.trim()){save(naming.trim());name(undefined)}}}>
      <TextField initial label="Name" value={naming} onChange={name} maxLength={80}/>
      <p className="lw-hint">Everybody who opens this tree can try it. The same name replaces the old one.</p>
      <div className="lk-actions"><Button type="submit" variant="primary" disabled={!naming.trim()}>Save build</Button></div></form></Dialog>}
    {dropping&&<Confirmation title="Delete this build?" action="Delete build" onCancel={()=>drop(undefined)} onConfirm={()=>{remove(dropping);drop(undefined)}}><p>{dropping.name} disappears from the list. The skills stay.</p></Confirmation>}
  </div>;
}
// What is under the hand: what it gives, and what the way to it costs.
export function SkillCard({skill,way,left,why,names,takeBack}:{skill:RankNode,way?:Way,left:number,why:string[],names:(id:string)=>string,takeBack?:()=>void}){
  const reach=way&&'path' in way?way:undefined,short=reach?reach.cost-left:0,between=reach?reach.path.length-1:0;
  return <section className="lx-card" aria-label={'About '+skill.name} aria-live="polite">
    <header><Glyph face={faceOf(skill)}/><strong>{skill.name}</strong><small>{skill.rank} / {skill.maxRank}</small></header>
    {skill.description&&<p>{skill.description}</p>}
    {!!skill.gives?.length&&<ul>{skill.gives.map(gain=><li key={gain.key}>{gainText(gain)}</li>)}</ul>}
    <footer>{reach?<span data-short={short>0||undefined}>{skill.rank?'Raise':'Take'} · {points(reach.cost)}{between>0&&', '+(between===1?'1 step':between+' steps')+' on the way'}{short>0&&'. '+points(short)+' short'}</span>:
      way?<span data-short>{'blocked' in way&&way.blocked!==skill.node?names(way.blocked)+' is in the way':why.join('. ')||'It cannot be reached'}</span>:<span>Complete</span>}
      {takeBack&&<Button onClick={takeBack}><Undo2 size={14}/>Take back</Button>}</footer>
  </section>;
}
export function BuildSummary({nodes,progress,select,close}:{nodes:RankNode[],progress?:Progress,select:(id:string)=>void,close:()=>void}){
  const learned=nodes.filter(node=>node.rank>0),sum=totals(nodes);
  return <SidePanel label="Summary of the build" kind="Summary" icon={<ListChecks size={18}/>} close={close}>
    {!learned.length?<p className="lw-hint">Nothing is learned yet. Point at a skill to see the way to it, then click to take the whole way.</p>:<>
      {!!sum.length&&<><h3>In total</h3><ul className="lx-gains" aria-label="In total">{sum.map(gain=><li key={gain.key}>{gainText(gain)}</li>)}</ul></>}
      <h3>{learned.length===1?'1 skill':learned.length+' skills'} for {points(spent(progress))}</h3>
      <ul className="lx-learned" aria-label="Learned skills">{learned.map(node=><li key={node.node}><button type="button" onClick={()=>select(node.node)}><Glyph face={faceOf(node)}/><span><strong>{node.name}{node.maxRank>1&&' '+node.rank+' / '+node.maxRank}</strong>
        {(node.description||node.gives)&&<small>{node.description??node.gives!.map(gainText).join(', ')}</small>}</span></button></li>)}</ul></>}
  </SidePanel>;
}
