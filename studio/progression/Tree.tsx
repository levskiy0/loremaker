import {useEffect,useRef,useState} from 'react';
import {BookOpen,Check,Coins,Lock,Plus,RotateCcw,Settings2,Sparkles,Trash2,Undo2,UserRound,X} from 'lucide-react';
import {Button,Combobox,Field} from '../kit/Controls';
import {NumberInput,RadioGroup} from '../kit/Inputs';
import {Diagram,type DiagramEdge,type DiagramNode} from '../kit/Diagram';
import {useFaces,useKept,useRequest,useWorkspace} from '../entities/data';
import {Glyph} from '../entities/Picture';
import {Article} from '../entities/Article';
import {readDocument,type Operation} from '../host';
import {TextField,useSchema} from '../schema/controls';
import {FeatureOff} from '../Features';
import {ConditionEditor,SubjectCategory} from '../flow/ConditionEditor';
import {describe} from '../flow/model';
import {useExpressionNames,type Lookup} from '../flow/names';
import {definitionFor} from '../flow/roles';
import {Missing} from '../pages/Board';
import {newId} from '../pages/data';
import {PageHead} from '../pages/PageHead';
import {RecordPicker} from '../pages/Pickers';
import type {Progress,Progression,RankNode} from '../pages/types';
import {codeOf,connectNeed,countNeeds,explainLock,faults,points,refusals,waitsFor,type NeedEdge,type SkillDoc} from './model';
import '../flow/flow.css';
import './tree.css';

export function Tree({id}:{id:string}){
  const {client,update,write,notice,onSelect}=useWorkspace(),{project,editable}=useSchema();
  const ref={project,id};
  const [who,setWho]=useState<string>(),[real,setReal]=useState(false),[trial,setTrial]=useState<Progression>();
  const [picked,pick]=useState<string>(),[panel,setPanel]=useState<'skill'|'settings'>(),[choosing,choose]=useState(false),[busy,setBusy]=useState(false);
  const subject=who?{project,id:who}:undefined;
  const drawn=useRequest({type:'progression',tree:ref,subject}),kept=useKept(drawn?.data,project+'/'+id+'/'+(who??''),drawn?.error);
  // A rehearsal lives here only. Changing the tree itself starts it over.
  const stamp=JSON.stringify([who,kept?.tree,kept?.nodes.map(({node,maxRank,cost,prerequisites,requires})=>[node,maxRank,cost,prerequisites,requires])]);
  const known=useRef(stamp);
  useEffect(()=>{if(known.current!==stamp){known.current=stamp;setTrial(undefined)}},[stamp]);
  const data=!real&&trial?trial:kept;
  const face=useFaces(who?[who]:[]).faces.get(who??''),person=useRequest(who?{type:'page',ids:[who]}:undefined)?.data?.items[0]?.name;
  const names=useExpressionNames(data?.nodes.map(node=>node.requires),[],data?.tree.subjectCategory);
  if(/FEATURE_DISABLED/.test(drawn?.error??''))return <FeatureOff feature="progression"/>;
  if(/NOT_FOUND/.test(drawn?.error??'')&&!who)return <Missing kind="skill tree"/>;
  const fault=drawn?.error&&codeOf(drawn.error,faults);
  if(fault)return <div className="ls-empty"><h1>The skill tree cannot be drawn</h1><p>{faults[fault]} Undo the last change, or correct the skill in the table.</p><Button variant="secondary" onClick={()=>onSelect(id,'Wiki')}><BookOpen size={15}/>Open the article</Button></div>;
  if(!data)return <div className="ls-empty" aria-busy={!drawn?.error||undefined}>{drawn?.error&&<><h1>The skill tree cannot be shown</h1><p>{refusals[codeOf(drawn.error,refusals)??'']??'Choose another record.'}</p>{who&&<Button variant="secondary" onClick={()=>setWho(undefined)}>Show the tree only</Button>}</>}</div>;
  const {nodes,tree,progress}=data,skill=nodes.find(node=>node.node===picked);
  const fail=(error:Error)=>notice('Not saved. '+error.message);
  const change=(target:string,next:(doc:SkillDoc)=>SkillDoc)=>void update('tree/'+id,[{id:target,change:doc=>next(doc as SkillDoc) as never}]).catch(fail);
  const select=(next?:string)=>{pick(next);setPanel(next?'skill':panel==='skill'?undefined:panel)};
  async function move(type:'progressionUpgrade'|'progressionUndo'|'progressionAward',extra:Record<string,unknown>){
    if(!subject)return;
    setBusy(true);
    try{
      const ask=(trial?:Progress)=>client.query({type,tree:ref,subject,...trial&&{trial},...extra} as never) as Promise<Progression>;
      if(real)await write('progress/'+who,async base=>{
        const before=await readDocument(client,subject,base),{ops}=await ask();
        return {ops,undo:ops.length?[{op:'put',doc:before}]:[]};
      });else setTrial(await ask(progress));
    }catch(error){notice(refusals[codeOf(error,refusals)??'']??'Not changed. Try again.')}
    finally{setBusy(false)}
  }
  async function add(){
    const created='ent-'+crypto.randomUUID(),after=skill?.node;
    try{
      const [category,type]=await Promise.all([definitionFor(client,'category','rank'),definitionFor(client,'relation','prerequisite')]);
      if(!category)throw Error('The project has no category for skills.');
      await write('tree/'+id,()=>{
        const doc={lore:2 as const,kind:'entity',id:created,name:'New skill',category,parent:id,order:nodes.length,progression:{maxRank:1,cost:1},body:''} as unknown as SkillDoc;
        return {ops:[{op:'put',doc:(after&&type?connectNeed(doc,type,{project,id:after},newId('edge')):doc) as never}],undo:[{op:'remove',id:created}]};
      });
      select(created);
    }catch(error){fail(error as Error)}
  }
  async function connect(from:string,to?:string){
    if(!to)return;
    if(waitsFor(nodes,from,to)){notice('That would make a circle: the first skill already waits for the second.');return}
    const type=await definitionFor(client,'relation','prerequisite');
    if(type)change(to,doc=>connectNeed(doc,type,{project,id:from},newId('edge')));
    else notice('The project has no relation for what has to be learned first.');
  }
  async function remove(target:string){
    select();
    const waiting=nodes.filter(node=>node.node!==target&&node.prerequisites.some(need=>need.node===target)).map(node=>node.node);
    await write('tree/'+id,async base=>{
      const docs=await Promise.all([target,...waiting].map(async id=>await readDocument(client,{project,id},base) as SkillDoc));
      return {ops:[...docs.slice(1).map((doc):Operation=>({op:'put',doc:{...doc,relations:(doc.relations??[]).filter(edge=>edge.target?.id!==target)} as never})),{op:'remove',id:target}],undo:docs.map((doc):Operation=>({op:'put',doc:doc as never}))};
    },'Skill deleted').catch(fail);
  }
  const condition=(value:unknown)=>describe(value,names);
  const boxes=nodes.map((node):DiagramNode=>({id:node.node,width:196,height:72,tone:node.state==='ready'?'ready':node.state==='locked'?'quiet':undefined,
    label:(node.name??'Skill')+(subject?', '+{ready:'can be learned',learned:'learned',locked:'locked',maximum:'complete',plain:''}[node.state]+', rank '+node.rank+' of '+node.maxRank:', '+node.maxRank+(node.maxRank===1?' rank':' ranks')),
    content:<span className="lx-box" data-state={node.state}><strong>{node.state==='maximum'?<Check size={14}/>:node.state==='locked'?<Lock size={13}/>:node.state==='ready'?<Sparkles size={14}/>:null}<span>{node.name}</span></strong>
      <span className="lx-line"><Pips rank={node.rank} max={node.maxRank}/><small>{points(node.cost)}</small></span></span>}));
  const lines=nodes.flatMap(node=>node.prerequisites.map((need):DiagramEdge=>({id:node.node+'/'+need.node,from:need.node,to:node.node,dashed:!!need.group,label:need.rank>1?'rank '+need.rank:undefined,
    tone:subject&&(nodes.find(item=>item.node===need.node)?.rank??0)>=need.rank?'active':undefined})));
  return <div className="lp-canvas">
    <Diagram label={'Skill tree '+tree.name} direction="down" nodes={boxes} edges={lines} selected={picked} aside={panel?366:0} onSelect={select}
      onOpen={target=>onSelect(target,'Wiki')} onConnect={editable?(from,to)=>void connect(from,to):undefined}>
      {!nodes.length&&<div className="lp-note"><h2>No skills yet</h2><p>Add the first one. The next ones can wait for it.</p>{editable&&<Button variant="primary" onClick={()=>void add()}><Plus size={15}/>Add skill</Button>}</div>}
    </Diagram>
    <PageHead id={id} kind="tree" name={tree.name??'Skill tree'} floating>
      {editable&&<Button onClick={()=>void add()}><Plus size={15}/>Skill</Button>}
      <Button aria-pressed={panel==='settings'} onClick={()=>setPanel(panel==='settings'?undefined:'settings')}><Settings2 size={15}/>Settings</Button>
      <Button variant="icon" aria-label="Open the article" title="Open the article" onClick={()=>onSelect(id,'Wiki')}><BookOpen size={15}/></Button></PageHead>
    <div className="lp-links lx-who" role="group" aria-label="Whose progress">
      <span><Button onClick={()=>choose(true)}>{who?<Glyph face={face}/>:<UserRound size={15}/>}{who?person??'…':'Show for…'}</Button>
        {who&&<Button variant="icon" aria-label="Show the tree only" title="Show the tree only" onClick={()=>{setWho(undefined);setReal(false)}}><X size={14}/></Button>}</span>
      {subject&&progress&&<><span><em aria-label="Points left"><Coins size={15}/>{points(progress.points)}</em>
        <Button variant="icon" aria-label="Give a point" title="Give a point" disabled={busy||real&&!editable} onClick={()=>void move('progressionAward',{milestone:'gift-'+crypto.randomUUID(),amount:1})}><Plus size={14}/></Button>
        <Button variant="icon" aria-label="Take back the last skill" title="Take back the last skill" disabled={busy||!progress.history.length||real&&!editable} onClick={()=>void move('progressionUndo',{})}><Undo2 size={14}/></Button></span>
        <span><RadioGroup segmented label="Mode" options={[{id:'try',name:'Try out'},{id:'real',name:'Saved',disabled:!editable}]} value={real?'real':'try'} onChange={next=>setReal(next==='real')}/>
          {!real&&trial&&<Button onClick={()=>setTrial(undefined)}><RotateCcw size={14}/>Start over</Button>}</span></>}
    </div>
    {panel&&<aside className="lp-side lw-side" aria-label={panel==='settings'?'Settings of the tree':'Skill '+(skill?.name??'')}>
      <header><span className="lp-icon">{panel==='settings'?<Settings2 size={16}/>:<Sparkles size={16}/>}</span><small>{panel==='settings'?'Settings':'Skill'}</small>
        {skill&&panel==='skill'&&editable&&<Button variant="icon" aria-label="Delete skill" title="Delete skill" onClick={()=>void remove(skill.node)}><Trash2 size={15}/></Button>}
        <Button variant="icon" aria-label="Close panel" title="Close panel" onClick={()=>{setPanel(undefined);if(panel==='skill')pick(undefined)}}><X size={16}/></Button></header>
      {panel==='settings'?<fieldset disabled={!editable}>
        <SubjectCategory value={tree.subjectCategory} onChange={subjectCategory=>{setWho(undefined);change(id,({progression,...doc})=>({...doc,progression:{...progression,subjectCategory}}) as SkillDoc)}}/>
        <Field label="Points to start with"><NumberInput label="Points to start with" mode="integer" min="0" value={String(tree.points)} onChange={value=>change(id,doc=>({...doc,progression:{...doc.progression,points:Number(value)||0}}))}/></Field>
        <p className="lw-hint">Everybody starts with these points. More can be given to one person at a time.</p></fieldset>:
      skill?<Skill key={skill.node} skill={skill} nodes={nodes} names={names} category={tree.subjectCategory} condition={condition} editable={editable} change={next=>change(skill.node,next)} connect={from=>void connect(from,skill.node)}
        learn={subject&&{busy:busy||real&&!editable,up:()=>void move('progressionUpgrade',{node:skill.node,commandId:'buy-'+crypto.randomUUID()}),down:()=>void move('progressionUndo',{node:skill.node}),bought:!!progress?.history.some(item=>item.node===skill.node)}}/>:<p>Opening…</p>}
    </aside>}
    {choosing&&<RecordPicker single within={tree.subjectCategory} title="Show progress for" close={()=>choose(false)} onPick={([next])=>{setWho(next);setReal(false)}}/>}
  </div>;
}
function Pips({rank,max}:{rank:number,max:number}){
  return max>6?<b>{rank} / {max}</b>:<i aria-hidden="true">{Array.from({length:max},(_,i)=><u key={i} data-on={i<rank||undefined}/>)}</i>;
}

function Skill({skill,nodes,names,category,condition,editable,change,connect,learn}:{skill:RankNode,nodes:RankNode[],names:Lookup,category?:string,condition:(value:unknown)=>string,editable:boolean,
  change:(next:(doc:SkillDoc)=>SkillDoc)=>void,connect:(from:string)=>void,learn?:{busy:boolean,up:()=>void,down:()=>void,bought:boolean}}){
  const {project}=useSchema();
  const [name,setName]=useState(skill.name??'');
  const text=useRequest({type:'section',ref:{project,id:skill.node}}),body=useKept(text?.data,skill.node,text?.error)?.items.join('');
  const set=(patch:Record<string,unknown>)=>change(doc=>{
    const next:Record<string,unknown>={...doc.progression,...patch};
    for(const key of Object.keys(patch))if(patch[key]===undefined)delete next[key];
    return {...doc,progression:next};
  });
  const need=(target:string,next:(edge:NeedEdge)=>NeedEdge|undefined)=>change(doc=>({...doc,relations:((doc.relations??[]) as NeedEdge[]).flatMap(edge=>edge.target?.id===target&&skill.prerequisites.some(item=>item.node===target)?next(edge)??[]:edge)}));
  const missing=explainLock(skill,nodes,condition),free=nodes.filter(node=>node.node!==skill.node&&!skill.prerequisites.some(item=>item.node===node.node)&&!waitsFor(nodes,node.node,skill.node));
  const any=skill.prerequisites.length>1&&skill.prerequisites.every(item=>item.group);
  // A rank that others already count on cannot be taken away.
  const least=Math.max(1,...nodes.flatMap(node=>node.prerequisites.filter(item=>item.node===skill.node).map(item=>item.rank)));
  const numbers=names.fieldsFor('subject').filter(({field})=>field.type==='integer');
  return <>
    {learn&&<div className="lx-learn" data-state={skill.state} role="group" aria-label="Progress">
      <strong><Pips rank={skill.rank} max={skill.maxRank}/>{skill.state==='maximum'?'Complete':'Rank '+skill.rank+' of '+skill.maxRank}</strong>
      {!!missing.length&&<ul>{missing.map(line=><li key={line}>{line}</li>)}</ul>}
      <div>{skill.state!=='maximum'&&<Button variant="primary" disabled={learn.busy||skill.state!=='ready'} onClick={learn.up}>{skill.rank?'Raise':'Learn'} · {points(skill.cost)}</Button>}
        {learn.bought&&<Button disabled={learn.busy} onClick={learn.down}><Undo2 size={14}/>Take back</Button>}</div></div>}
    <fieldset disabled={!editable}>
    <TextField label="Name" value={name} onChange={setName} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}} onBlur={()=>{const next=name.trim();if(next&&next!==skill.name)change(doc=>({...doc,name:next}));else setName(skill.name??'')}}/>
    <Field label="Ranks"><NumberInput label="Ranks" mode="integer" min={String(least)} max="99" value={String(skill.maxRank)} onChange={value=>{const next=Number(value);if(next>=least)set({maxRank:next})}}/></Field>
    <Field label="Cost"><NumberInput label="Cost" mode="integer" min="0" max="9999" value={String(skill.cost)} onChange={value=>{if(value!=='')set({cost:Number(value)})}}/></Field>
    <div className="lw-text">{body!==undefined&&<Article key={skill.node} refId={skill.node} text={body} label="Notes" placeholder="Describe what it gives…" editable={editable} save={async next=>{change(doc=>next(doc) as SkillDoc)}}/>}</div>
    <section aria-label="Learn first"><h3>Learn first</h3>
      {skill.prerequisites.length>1&&<RadioGroup segmented label="How many of them" options={[{id:'all',name:'All of these'},{id:'any',name:'Any one'}]} value={any?'any':'all'} onChange={next=>change(doc=>{
        const type=(doc.relations as NeedEdge[]|undefined)?.find(edge=>skill.prerequisites.some(item=>item.node===edge.target?.id))?.type;
        return type?countNeeds(doc,type,next==='any'):doc;
      })}/>}
      {skill.prerequisites.map(item=>{const other=nodes.find(node=>node.node===item.node);return <div className="lx-need" key={item.node}><span>{other?.name}</span>
        {(other?.maxRank??1)>1?<NumberInput label={'Rank of '+other?.name} mode="integer" min="1" max={String(other?.maxRank??1)} value={String(item.rank)} onChange={value=>{const rank=Number(value);if(rank>=1&&rank<=(other?.maxRank??1))need(item.node,edge=>({...edge,attributes:{...edge.attributes,rank}}))}}/>:<i/>}
        <Button variant="icon" aria-label={'Remove '+other?.name} title="Remove" onClick={()=>need(item.node,()=>undefined)}><X size={14}/></Button></div>})}
      {!!free.length&&<Combobox label="Add what to learn first" placeholder={skill.prerequisites.length?'Add another skill':'Nothing. Choose a skill'} value="" options={free.map(node=>({id:node.node,name:node.name??'Skill'}))} onChange={connect}/>}</section>
    <section aria-label="Only when"><h3>Only when</h3><ConditionEditor label="Only when" value={skill.requires} variables={[]} names={names} subject={category} empty="No other condition. Add one" onChange={requires=>set({requires})}/></section>
    {!!numbers.length&&<section aria-label="Kept in"><h3>Keep the rank in a property</h3><Combobox label="Keep the rank in" placeholder="Only in this tree" value={skill.field??''} options={[{id:'',name:'Only in this tree'},...numbers.map(({field})=>({id:field.key,name:field.name}))]} onChange={field=>set({field:field||undefined})}/></section>}
  </fieldset></>;
}
