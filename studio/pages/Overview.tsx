import {Fragment,type ReactNode} from 'react';
import {Folder,Hammer,Play,Plus} from 'lucide-react';
import {Button} from '../kit/Controls';
import {readDocument,type Ref,type Summary} from '../host';
import {Article} from '../entities/Article';
import {wordsOf} from '../entities/documents';
import type {Entity} from '../entities/Drafts';
import {More,useKept,useRequest,useSteady,useWindow,useWorkspace} from '../entities/data';
import {useStructures} from '../flow/roles';
import {useSchema} from '../schema/controls';
import {folderTree,totalOf} from '../schema/tree';
import {childrenOf,pathOf} from '../places/model';
import {usePlaces} from '../places/usePlaces';
import {modes,PageIcon,usePageEdit,usePages,useRole,type Kind} from './data';
import {PageHead} from './PageHead';

const words={
  flow:{role:'scenario',list:'Processes',one:'Process',part:['step','steps'],create:'New process',
    empty:'A process is a quest, a scenario or a work routine: steps, answers and what follows from them.'},
  tree:{role:'tree',list:'Skill trees',one:'Skill tree',part:['skill','skills'],create:'New skill tree',
    empty:'A skill tree holds skills, perks or upgrades and what each of them needs first.'}
} as const;
// The section is called the way the project calls it.
export function useDrawnGroups(kind:Kind){
  const {ready,items}=useRole(words[kind].role);
  return {ready,groups:items,name:items.length===1&&items[0].name||words[kind].list};
}
const count=(n:number,[one,many]:readonly [string,string])=>n+' '+(n===1?one:many);

export function Card({icon,name,text,note,open,extra}:{extra?:ReactNode,icon:ReactNode,name:string,text?:string,note?:string,open:()=>void}){
  return <li><button type="button" className="lo-card" onClick={open}>
    <span className="lo-icon">{icon}</span><strong>{name}</strong>
    {text&&<span className="lo-text">{text}</span>}{note&&<small>{note}</small>}</button>{extra}</li>;
}
function Drawn({item,kind}:{item:Summary,kind:Kind}){
  const {openPage}=useWorkspace(),{project}=useSchema();
  const read=useRequest({type:'get',ref:item.ref}),header=useKept(read?.data,project+item.ref.id,read?.error)?.header as {description?:string}|undefined;
  return <Card icon={<PageIcon kind={kind}/>} name={item.name||'Untitled'} text={header?.description&&wordsOf(header.description)}
    note={count(item.children??0,words[kind].part)} open={()=>openPage({kind,id:item.ref.id})}
    extra={!!item.children&&<Button className="lo-run" aria-label={(kind==='flow'?'Play ':'Open the builder of ')+(item.name||'Untitled')} onClick={()=>openPage({kind,id:item.ref.id,run:true})}>{kind==='flow'?<><Play size={14}/>Play</>:<><Hammer size={14}/>Builder</>}</Button>}/>;
}
function DrawnCards({kind,category,folder,name}:{kind:Kind,category?:string,folder?:string,name:string}){
  const {project}=useSchema();
  const read=useWindow({type:'page',category,folder,parent:null,ordered:true,children:true,limit:24}),page=useKept(read.data,project+category+folder,read.error);
  if(!page)return null;
  if(folder&&!page.items.length)return <p className="lo-none">Nothing here yet.</p>;
  return <><ul className="lo-grid" aria-label={name}>{page.items.map(item=><Drawn key={item.ref.id} item={item} kind={kind}/>)}</ul>
    <More previous={read.previous} next={read.next} label={name}/></>;
}

// Every process, or every skill tree, on one page, or those of one folder.
export function DrawnList({kind,folder}:{kind:Kind,folder?:string}){
  const places=usePlaces(),own=places.find(place=>place.id===folder),{openPage}=useWorkspace();
  const {ready,groups,name}=useDrawnGroups(kind),editable=useSteady(useSchema().editable),{createProcess,createTree}=useStructures();
  const create=()=>void(kind==='flow'?createProcess(own&&{folder:own.id}):createTree(own&&{folder:own.id}));
  if(!ready||folder&&!own)return <div className="ls-empty" aria-busy="true"/>;
  const page=kind==='flow'?'flows' as const:'trees' as const;
  if(own)return <div className="lp-page"><PageHead name={own.name||'Untitled'} icon={<Folder size={16}/>}
      before={<nav className="dw-path" aria-label="Where it lies">{[undefined,...pathOf(places,own.parent)].map(id=><span key={id??''}>
        <Button onClick={()=>openPage({kind:page,...id&&{id}})}>{id?places.find(place=>place.id===id)?.name||'Untitled':name}</Button><i>/</i></span>)}</nav>}>
      {editable&&<Button onClick={create}><Plus size={15}/>{words[kind].create}</Button>}</PageHead>
    <DrawnCards kind={kind} folder={own.id} name={own.name}/>
    {childrenOf(places,own.id,'records').map(place=><section key={place.id} aria-label={place.name}><h2 className="lo-title"><button type="button" onClick={()=>openPage({kind:page,id:place.id})}>{place.name||'Untitled'}</button></h2>
      <DrawnCards kind={kind} folder={place.id} name={place.name}/></section>)}</div>;
  return <div className="lp-page"><PageHead name={name} kind={kind==='flow'?'flows':'trees'}>
      {editable&&!!groups.length&&<Button onClick={create}><Plus size={15}/>{words[kind].create}</Button>}</PageHead>
    {!groups.length?<div className="lp-empty"><h2>Nothing here yet</h2><p>{words[kind].empty}</p>
      {editable&&<Button variant="primary" onClick={create}><Plus size={15}/>{words[kind].create}</Button>}</div>:
      groups.map(group=><Fragment key={group.id}>{groups.length>1&&<h2 className="lo-title">{group.name}</h2>}
        <DrawnCards kind={kind} category={group.id} name={group.name}/></Fragment>)}
  </div>;
}

export function About({project}:{project:string}){
  const editable=useSteady(useSchema().editable),{client,write}=useWorkspace();
  const read=useRequest({type:'section',ref:{project,id:project}}),section=useKept(read?.data,project,read?.error);
  if(!section)return null;
  const body=section.items.join('');
  if(!editable&&!body.trim())return null;
  return <section className="la-prose lo-about" aria-label="About the project"><Article refId={project} text={body} partial={!!section.next} label="About the project"
    placeholder="What is this project about, and where should a newcomer start?" editable={editable} full
    save={change=>write('page/'+project,async base=>{
      const doc=await readDocument(client,{project,id:project} as Ref,base) as Entity;
      return {ops:[{op:'put',doc:change(doc)}],undo:[{op:'put',doc}]};
    })}/></section>;
}
// The first page of a project: what it is about and everything it consists of.
export function Overview({name,start}:{name:string,start?:ReactNode}){
  const {project}=useSchema(),{openPage,openFolder}=useWorkspace();
  const listed=usePages(),pages=listed.items.filter(item=>Object.hasOwn(modes,item.mode));
  const flows=useDrawnGroups('flow'),trees=useDrawnGroups('tree');
  const totals=useRequest({type:'folders'}),found=useKept(totals?.data,project,totals?.error);
  const names=useRequest({type:'definitions',kind:'category',limit:100}),known=useKept(names?.data,project,names?.error);
  const drawn=new Set([...flows.groups,...trees.groups].map(group=>group.id));
  const folders=found&&known?folderTree(known.items,new Map(found.items.map(item=>[item.category,item.total]))).filter(folder=>!drawn.has(folder.id)):[];
  return <div className="lp-page lo-page"><PageHead id={project} name={name} kind="home"/>
    <About key={project} project={project}/>
    {listed.ready&&!pages.length&&start}
    {([['drawings','Drawings'],['pages','Boards and plans']] as const).map(([part,name])=>{
      const held=pages.filter(entry=>(entry.mode==='drawing')===(part==='drawings'));
      return !!held.length&&<section key={part} aria-label={name}><h2 className="lo-title"><button type="button" onClick={()=>openPage({kind:'shelf',id:'section/'+part})}>{name}</button></h2><ul className="lo-grid">
      {held.map(entry=><Card key={entry.ref.id} icon={<PageIcon mode={entry.mode}/>} name={entry.name} note={part==='drawings'?undefined:modes[entry.mode].name} open={()=>openPage(entry.page)}/>)}</ul></section>;
    })}
    {([['flow',flows],['tree',trees]] as const).map(([kind,{groups,name}])=>!!groups.length&&<section key={kind} aria-label={name}>
      <h2 className="lo-title"><button type="button" onClick={()=>openPage({kind:kind==='flow'?'flows':'trees'})}>{name}</button></h2>
      {groups.map(group=><DrawnCards key={group.id} kind={kind} category={group.id} name={group.name}/>)}</section>)}
    {!!folders.length&&<section aria-label="Knowledge base"><h2 className="lo-title">Knowledge base</h2><ul className="lo-grid" data-small>
      {folders.map(folder=><Card key={folder.id} icon={<Folder size={15}/>} name={folder.name} note={String(totalOf(folder))} open={()=>openFolder(folder.id)}/>)}</ul></section>}
  </div>;
}
