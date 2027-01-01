import {useEffect,useMemo,useRef,useState} from 'react';
import {BookOpen,Check,Coins,Hammer,ImagePlus,Lock,Plus,RotateCcw,Settings2,Sparkles,Trash2,Undo2,UserRound,Wand2,X} from 'lucide-react';
import {Button,Combobox,Field} from '../kit/Controls';
import {NumberInput,RadioGroup} from '../kit/Inputs';
import {Diagram,type DiagramEdge,type DiagramNode} from '../kit/Diagram';
import {useFaces,useKept,useRequest,useSteady,useWorkspace} from '../entities/data';
import {Glyph,hasPicture,Picture,PicturePicker} from '../entities/Picture';
import type {Entity} from '../entities/Drafts';
import {useComing} from '../entities/inline';
import {Article} from '../entities/Article';
import {readDocument,type Operation} from '../host';
import {TextField,useSchema} from '../schema/controls';
import {SidePanel} from '../entities/SidePanel';
import {Group} from '../kit/Group';
import {FeatureOff} from '../Features';
import {ConditionEditor,SubjectCategory} from '../flow/ConditionEditor';
import {describe} from '../flow/model';
import {useExpressionNames,type Lookup} from '../flow/names';
import {definitionFor} from '../flow/roles';
import {Missing} from '../pages/Board';
import {newId} from '../pages/data';
import {PageHead} from '../pages/PageHead';
import {RecordPicker} from '../pages/Pickers';
import type {Build,Progress,Progression,RankNode} from '../pages/types';
import {codeOf,connectNeed,countNeeds,explainLock,faults,points,redrawSkill,redrawTree,refusals,waitsFor,type NeedEdge,type SkillDoc} from './model';
import {BuilderBar,BuildSummary,faceOf,SkillCard} from './Builder';
import {arranger,diameter,gainText,wayTo} from './web';
import '../flow/flow.css';
import './tree.css';

export function Tree({id,play,focus}:{id:string,play?:boolean,focus?:string}){
  const {client,update,write,written,notice,onSelect}=useWorkspace(),{project,editable:now}=useSchema(),editable=useSteady(now);
  const ref={project,id};
  const [who,setWho]=useState<string>(),[real,setReal]=useState(false),[trial,setTrial]=useState<Progression>();
  const [arrange]=useState(arranger);
  const [picked,pick]=useState<string>(),[panel,setPanel]=useState<'skill'|'settings'|'summary'>(),[choosing,choose]=useState(false),[busy,setBusy]=useState(false);
  // Chosen in the structure: it is picked right here.
  useEffect(()=>{if(focus){pick(focus);setPanel('skill')}},[focus]);
  // A build starts from nothing. It belongs to nobody, or tries a person on.
  const [building,build]=useState(!!play),[hover,point]=useState<string>();
  const subject=who?{project,id:who}:undefined;
  const drawn=useRequest({type:'progression',tree:ref,subject,...building&&{trial:{}}}),kept=useKept(drawn?.data,project+'/'+id+'/'+(who??'')+building,drawn?.error);
  const [over,come]=useComing<Progression>(kept,kept?.revision);
  // A rehearsal lives here only. Changing the tree itself starts it over.
  const stamp=JSON.stringify([who,building,kept?.tree.points,kept?.tree.look,kept?.tree.subjectCategory,kept?.nodes.map(({node,maxRank,cost,prerequisites,requires})=>[node,maxRank,cost,prerequisites,requires])]);
  const known=useRef(stamp);
  useEffect(()=>{if(known.current!==stamp){known.current=stamp;setTrial(undefined)}},[stamp]);
  const answer=!real&&trial?trial:kept,data=useMemo(()=>answer&&over(answer),[answer,over]),own=useMemo(()=>kept&&over(kept).tree,[kept,over]);
  const face=useFaces(who?[who]:[]).faces.get(who??''),person=useRequest(who?{type:'page',ids:[who]}:undefined)?.data?.items[0]?.name;
  const names=useExpressionNames(data?.nodes.map(node=>node.requires),[],data?.tree.subjectCategory);
  if(/FEATURE_DISABLED/.test(drawn?.error??''))return <FeatureOff feature="progression"/>;
  if(/NOT_FOUND/.test(drawn?.error??'')&&!who)return <Missing kind="skill tree"/>;
  const fault=drawn?.error&&codeOf(drawn.error,faults);
  if(fault)return <div className="ls-empty"><h1>The skill tree cannot be drawn</h1><p>{faults[fault]} Undo the last change, or correct the skill in the table.</p><Button variant="secondary" onClick={()=>onSelect(id,'Wiki')}><BookOpen size={15}/>Open the article</Button></div>;
  if(!data)return <div className="ls-empty" aria-busy={!drawn?.error||undefined}>{drawn?.error&&<><h1>The skill tree cannot be shown</h1><p>{refusals[codeOf(drawn.error,refusals)??'']??'Choose another record.'}</p>{who&&<Button variant="secondary" onClick={()=>setWho(undefined)}>Show the tree only</Button>}</>}</div>;
  const {nodes,progress}=data,tree=own??data.tree,web=tree.look==='web',played=!!subject||building,skill=nodes.find(node=>node.node===picked);
  const fail=(error:Error)=>notice('Not saved. '+error.message);
  const change=(target:string,next:(doc:SkillDoc)=>SkillDoc,type?:string)=>void come(now=>target===id?{...now,tree:redrawTree(now.tree,next)}:{...now,nodes:now.nodes.map(node=>node.node===target?redrawSkill(node,next,type):node)},
    ()=>update('tree/'+id,[{id:target,change:doc=>next(doc as SkillDoc) as never}])).catch(fail);
  const select=(next?:string)=>{pick(next);setPanel(next?'skill':panel==='skill'?undefined:panel)};
  async function move(type:'progression'|'progressionUpgrade'|'progressionUndo'|'progressionAward'|'progressionWalk',extra:Record<string,unknown>){
    if(!played)return;
    setBusy(true);
    try{
      await written();
      const ask=(trial?:Progress)=>client.query({type,tree:ref,...subject&&{subject},...trial&&{trial},...extra} as never) as Promise<Progression>;
      if(real&&subject)await write('progress/'+who,async base=>{
        const before=await readDocument(client,subject,base),{ops}=await ask();
        return {ops,undo:ops.length?[{op:'put',doc:before}]:[]};
      });else{
        const next=await ask(progress);
        setTrial(next);
        return next;
      }
    }catch(error){notice(refusals[codeOf(error,refusals)??'']??'Not changed. Try again.')}
    finally{setBusy(false)}
  }
  const settings=(patch:Record<string,unknown>)=>change(id,doc=>{
    const next:Record<string,unknown>={...doc.progression,...patch};
    for(const key of Object.keys(patch))if(patch[key]===undefined)delete next[key];
    return {...doc,progression:next};
  });
  // The builder: a click takes the whole way, points and saved builds.
  function take(target?:string){
    pick(target);
    const way=target&&wayTo(nodes,target,web);
    if(!way||busy)return;
    if('blocked' in way||way.cost>(progress?.points??0)){point(target);return}
    void move('progressionWalk',{steps:way.path,commandId:'way-'+crypto.randomUUID()});
  }
  async function load({name,points:total,steps}:Build){
    pick(undefined);
    const known=steps.filter(node=>nodes.some(item=>item.node===node));
    const blank={tree:ref,points:total,ranks:{},milestones:[],commands:[],history:[]};
    const next=await move(known.length?'progressionWalk':'progression',{trial:blank,...known.length&&{steps:known,commandId:'build-'+crypto.randomUUID(),partial:true}});
    const lost=steps.length-known.length+(next?.skipped?.length??0);
    if(lost)notice(name+' is older than this tree. '+(lost===1?'One rank is':lost+' ranks are')+' no longer possible.');
  }
  function store(name:string){
    const steps=progress!.history.map(item=>item.node),total=progress!.points+progress!.history.reduce((sum,item)=>sum+item.cost,0);
    const builds=tree.builds??[],same=builds.find(item=>item.name===name),next={id:same?.id??newId('build'),name,points:total,steps};
    settings({builds:same?builds.map(item=>item===same?next:item):[...builds,next]});
    notice('Build saved');
  }
  function enter(on:boolean){
    build(on);setTrial(undefined);setReal(false);pick(undefined);setPanel(undefined);point(undefined);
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
    const type=await definitionFor(client,'relation','prerequisite'),edge=newId('edge');
    if(type)change(to,doc=>connectNeed(doc,type,{project,id:from},edge),type);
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
  const about=building?hover??picked:undefined,ahead=about?wayTo(nodes,about,web):undefined,onWay=new Set(ahead&&'path' in ahead?ahead.path:[]);
  const label=(node:RankNode)=>(node.name??'Skill')+(played?', '+{ready:'can be learned',learned:'learned',locked:'locked',maximum:'complete',plain:''}[node.state]+', rank '+node.rank+' of '+node.maxRank:', '+node.maxRank+(node.maxRank===1?' rank':' ranks'));
  const spots=web?arrange(nodes,tree.places):undefined;
  const boxes=nodes.map((node):DiagramNode=>web?{id:node.node,width:diameter(node),height:diameter(node),shape:'round',label:label(node),caption:node.size==='keystone'?<b>{node.name}</b>:node.name,
    content:<span className="lx-star" data-state={played?node.rank?'learned':node.state:'plain'} data-size={node.size} data-way={onWay.has(node.node)||undefined}>{hasPicture(node.face)?<Picture {...node.face}/>:<Sparkles size={20}/>}
      {node.maxRank>1&&<b>{played?node.rank+'/':'×'}{node.maxRank}</b>}</span>}:({id:node.node,width:196,height:72,tone:node.state==='ready'?'ready':node.state==='locked'?'quiet':undefined,
    label:label(node),
    content:<span className="lx-box" data-state={node.state} data-way={onWay.has(node.node)||undefined}><i className="lx-face">{hasPicture(node.face)?<Picture {...node.face}/>:<Sparkles size={18}/>}</i><strong>{node.state==='maximum'?<Check size={14}/>:node.state==='locked'?<Lock size={13}/>:node.state==='ready'?<Sparkles size={14}/>:null}<span>{node.name}</span></strong>
      <span className="lx-line"><Pips rank={node.rank} max={node.maxRank}/><small>{points(node.cost)}</small></span></span>}));
  const joined=(id:string)=>onWay.has(id)||(nodes.find(item=>item.node===id)?.rank??0)>0;
  const lines=nodes.flatMap(node=>node.prerequisites.map((need):DiagramEdge=>({id:node.node+'/'+need.node,from:need.node,to:node.node,dashed:!web&&!!need.group,label:need.rank>1?'rank '+need.rank:undefined,
    tone:onWay.has(node.node)&&joined(need.node)||web&&onWay.has(need.node)&&joined(node.node)?'way':played&&(!web||node.rank>0)&&(nodes.find(item=>item.node===need.node)?.rank??0)>=need.rank?'active':undefined})));
  const shown=nodes.find(node=>node.node===about);
  const persona=(empty:string)=><><Button onClick={()=>choose(true)}>{who?<Glyph face={face}/>:<UserRound size={15}/>}{who?person??'…':empty}</Button>
    {who&&<Button variant="icon" aria-label="Show the tree only" title="Show the tree only" onClick={()=>{setWho(undefined);setReal(false)}}><X size={14}/></Button>}</>;
  return <div className="lp-canvas">
    <Diagram key={String(web)} label={'Skill tree '+tree.name} direction="down" nodes={boxes} edges={lines} selected={picked} onSelect={building?take:select} spots={spots} straight={web} foot={building?48:0} onHover={building?point:undefined}
      onPlace={web&&editable&&!building?at=>settings({places:Object.fromEntries([...at].map(([id,{x,y}])=>[id,[Math.round(x),Math.round(y)]]))}):undefined}
      onMenu={building?target=>{if(target&&progress?.history.some(item=>item.node===target))void move('progressionUndo',{node:target})}:undefined}
      onOpen={building?undefined:target=>onSelect(target,'Wiki')} onConnect={editable&&!building?(from,to)=>void connect(from,to):undefined}>
      {!nodes.length&&<div className="lp-note"><h2>No skills yet</h2><p>Add the first one. The next ones can wait for it.</p>{editable&&<Button variant="primary" onClick={()=>void add()}><Plus size={15}/>Add skill</Button>}</div>}
    </Diagram>
    <PageHead id={id} kind="tree" name={tree.name??'Skill tree'} floating>
      {editable&&!building&&<Button onClick={()=>void add()}><Plus size={15}/>Skill</Button>}
      <Button aria-pressed={building} disabled={!nodes.length} title="Try a build without changing anything" onClick={()=>enter(!building)}><Hammer size={15}/>Builder</Button>
      <Button aria-pressed={panel==='settings'} onClick={()=>setPanel(panel==='settings'?undefined:'settings')}><Settings2 size={15}/>Settings</Button>
      <Button variant="icon" aria-label="Open the article" title="Open the article" onClick={()=>onSelect(id,'Wiki')}><BookOpen size={15}/></Button></PageHead>
    {building?<div className="lx-dock">
      {about&&shown&&<SkillCard skill={shown} way={ahead} left={progress?.points??0} why={explainLock(shown,nodes,condition).filter(line=>!line.startsWith('Needs'))} names={id=>nodes.find(node=>node.node===id)?.name??'A skill'}
        takeBack={shown.rank>0&&progress?.history.some(item=>item.node===about)?()=>void move('progressionUndo',{node:about}):undefined}/>}
      <BuilderBar progress={progress} busy={busy} builds={tree.builds??[]} editable={editable} open={panel==='summary'} summary={()=>setPanel(panel==='summary'?undefined:'summary')}
        setTotal={total=>void move('progression',{trial:{...progress,points:total-(progress?.history.reduce((sum,item)=>sum+item.cost,0)??0)}})}
        undo={()=>void move('progressionUndo',{})} reset={()=>{setTrial(undefined);pick(undefined)}} load={build=>void load(build)} save={store}
        remove={build=>settings({builds:tree.builds!.length>1?tree.builds!.filter(item=>item.id!==build.id):undefined})}
        who={persona('Try on…')}/>
    </div>:<div className="lp-links lx-who" role="group" aria-label="Whose progress">
      <span>{persona('Show for…')}</span>
      {subject&&progress&&<><span><em aria-label="Points left"><Coins size={15}/>{points(progress.points)}</em>
        <Button variant="icon" aria-label="Give a point" title="Give a point" disabled={busy||real&&!editable} onClick={()=>void move('progressionAward',{milestone:'gift-'+crypto.randomUUID(),amount:1})}><Plus size={14}/></Button>
        <Button variant="icon" aria-label="Take back the last skill" title="Take back the last skill" disabled={busy||!progress.history.length||real&&!editable} onClick={()=>void move('progressionUndo',{})}><Undo2 size={14}/></Button></span>
        <span><RadioGroup segmented label="Mode" options={[{id:'try',name:'Try out'},{id:'real',name:'Saved',disabled:!editable}]} value={real?'real':'try'} onChange={next=>setReal(next==='real')}/>
          {!real&&trial&&<Button onClick={()=>setTrial(undefined)}><RotateCcw size={14}/>Start over</Button>}</span></>}
    </div>}
    {panel==='summary'?<BuildSummary nodes={nodes} progress={progress} select={pick} close={()=>setPanel(undefined)}/>:panel&&<SidePanel key={panel==='skill'?picked:panel} label={panel==='settings'?'Settings of the tree':'Skill '+(skill?.name??'')} kind={panel==='settings'?'Settings':'Skill'} icon={panel==='settings'?<Settings2 size={18}/>:<Sparkles size={18}/>}
      name={panel==='skill'?skill?.name??'':undefined} rename={skill&&editable?name=>change(skill.node,doc=>({...doc,name})):undefined}
      actions={skill&&panel==='skill'&&editable&&<Button variant="icon" aria-label="Delete skill" title="Delete skill" onClick={()=>void remove(skill.node)}><Trash2 size={16}/></Button>}
      close={()=>{setPanel(undefined);if(panel==='skill')pick(undefined)}}>
      {panel==='settings'?<fieldset className="la-form" disabled={!editable}>
        <Field label="Look"><RadioGroup segmented label="Look" options={[{id:'cards',name:'Cards'},{id:'web',name:'Constellation'}]} value={web?'web':'cards'} onChange={look=>settings({look:look==='web'?look:undefined})}/></Field>
        <p className="lw-hint">{web?'A skill opens from any learned neighbour, in both directions. Drag the skills to where they belong.':'A skill opens when everything before it is learned.'}</p>
        {web&&tree.places&&<Button onClick={()=>settings({places:undefined})}><Wand2 size={14}/>Arrange again</Button>}
        <SubjectCategory value={tree.subjectCategory} onChange={subjectCategory=>{setWho(undefined);change(id,({progression,...doc})=>({...doc,progression:{...progression,subjectCategory}}) as SkillDoc)}}/>
        <Field label="Points to start with"><NumberInput label="Points to start with" mode="integer" min="0" value={String(tree.points)} onChange={value=>change(id,doc=>({...doc,progression:{...doc.progression,points:Number(value)||0}}))}/></Field>
        <p className="lw-hint">Everybody starts with these points. More can be given to one person at a time.</p></fieldset>:
      skill?<Skill key={skill.node} skill={skill} nodes={nodes} names={names} category={tree.subjectCategory} condition={condition} web={web} editable={editable} change={next=>change(skill.node,next)} connect={from=>void connect(from,skill.node)}
        learn={subject&&{busy:busy||real&&!editable,up:()=>void move('progressionUpgrade',{node:skill.node,commandId:'buy-'+crypto.randomUUID()}),down:()=>void move('progressionUndo',{node:skill.node}),bought:!!progress?.history.some(item=>item.node===skill.node)}}/>:<p>Opening…</p>}
    </SidePanel>}
    {choosing&&<RecordPicker single within={tree.subjectCategory} title="Show progress for" close={()=>choose(false)} onPick={([next])=>{setWho(next);setReal(false)}}/>}
  </div>;
}
function Pips({rank,max}:{rank:number,max:number}){
  return max>6?<b>{rank} / {max}</b>:<i aria-hidden="true">{Array.from({length:max},(_,i)=><u key={i} data-on={i<rank||undefined}/>)}</i>;
}

function Skill({skill,nodes,names,category,condition,web,editable,change,connect,learn}:{skill:RankNode,web:boolean,nodes:RankNode[],names:Lookup,category?:string,condition:(value:unknown)=>string,editable:boolean,
  change:(next:(doc:SkillDoc)=>SkillDoc)=>void,connect:(from:string)=>void,learn?:{busy:boolean,up:()=>void,down:()=>void,bought:boolean}}){
  const {project}=useSchema();
  const [drawing,draw]=useState(false);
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
    <fieldset className="la-form" disabled={!editable}>
    <Field label="Picture"><button type="button" className="lx-picture" aria-label="Choose a picture" aria-expanded={drawing} onClick={()=>draw(!drawing)}><Glyph face={faceOf(skill)}/><span><ImagePlus size={14}/>{hasPicture(skill.face)?'Change':'Add'}</span></button></Field>
    {drawing&&<PicturePicker doc={{...skill.face,kind:'entity'} as unknown as Entity} change={patch=>{change(doc=>{
      const next:Record<string,unknown>={...doc,...patch};
      for(const key of ['art','symbol','asset'])if(next[key]===undefined)delete next[key];
      return next as SkillDoc;
    });draw(false)}}/>}
    {web&&<Field label="Size"><RadioGroup segmented label="Size" options={[{id:'small',name:'Small'},{id:'notable',name:'Notable'},{id:'keystone',name:'Keystone'}]} value={skill.size??'small'} onChange={size=>set({size:size==='small'?undefined:size})}/></Field>}
    {!!skill.gives?.length&&<Field label="Gives per rank"><span className="lx-gives">{skill.gives.map(gainText).join(', ')}</span></Field>}
    <Field label="Ranks"><NumberInput label="Ranks" mode="integer" min={String(least)} max="99" value={String(skill.maxRank)} onChange={value=>{const next=Number(value);if(next>=least)set({maxRank:next})}}/></Field>
    <Field label="Cost"><NumberInput label="Cost" mode="integer" min="0" max="9999" value={String(skill.cost)} onChange={value=>{if(value!=='')set({cost:Number(value)})}}/></Field>
    <div className="lw-text">{body!==undefined&&<Article key={skill.node} refId={skill.node} text={body} label="Notes" placeholder="Describe what it gives…" editable={editable} save={async next=>{change(doc=>next(doc) as SkillDoc)}}/>}</div>
    <Group id="skill/learn first" title="Learn first" label="Learn first">
      {skill.prerequisites.length>1&&<RadioGroup segmented label="How many of them" options={[{id:'all',name:'All of these'},{id:'any',name:'Any one'}]} value={any?'any':'all'} onChange={next=>change(doc=>{
        const type=(doc.relations as NeedEdge[]|undefined)?.find(edge=>skill.prerequisites.some(item=>item.node===edge.target?.id))?.type;
        return type?countNeeds(doc,type,next==='any'):doc;
      })}/>}
      {skill.prerequisites.map(item=>{const other=nodes.find(node=>node.node===item.node);return <div className="lx-need" key={item.node}><span>{other?.name}</span>
        {(other?.maxRank??1)>1?<NumberInput label={'Rank of '+other?.name} mode="integer" min="1" max={String(other?.maxRank??1)} value={String(item.rank)} onChange={value=>{const rank=Number(value);if(rank>=1&&rank<=(other?.maxRank??1))need(item.node,edge=>({...edge,attributes:{...edge.attributes,rank}}))}}/>:<i/>}
        <Button variant="icon" aria-label={'Remove '+other?.name} title="Remove" onClick={()=>need(item.node,()=>undefined)}><X size={14}/></Button></div>})}
      {!!free.length&&<Combobox label="Add what to learn first" placeholder={skill.prerequisites.length?'Add another skill':'Nothing. Choose a skill'} value="" options={free.map(node=>({id:node.node,name:node.name??'Skill'}))} onChange={connect}/>}</Group>
    <Group id="skill/only when" title="Only when" label="Only when"><ConditionEditor label="Only when" value={skill.requires} variables={[]} names={names} subject={category} empty="No other condition. Add one" onChange={requires=>set({requires})}/></Group>
    {!!numbers.length&&<Group id="skill/kept in" title="Keep the rank in a property" label="Kept in"><Combobox label="Keep the rank in" placeholder="Only in this tree" value={skill.field??''} options={[{id:'',name:'Only in this tree'},...numbers.map(({field})=>({id:field.key,name:field.name}))]} onChange={field=>set({field:field||undefined})}/></Group>}
  </fieldset></>;
}
