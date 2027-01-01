import {useEffect,useRef,useState} from 'react';
import {ArrowRight,BookOpen,Plus} from 'lucide-react';
import {Button} from '../kit/Controls';
import type {Summary} from '../host';
import {useSchema} from '../schema/controls';
import {lineTo,nameOf,partsOf,useWikiSections,type Sections} from '../schema/sections';
import {About} from '../pages/Overview';
import {PageHead} from '../pages/PageHead';
import {Drawing} from '../pages/Shelf';
import {usePages} from '../pages/data';
import {wordsOf} from './documents';
import {Inspector} from './Inspector';
import {Glyph} from './Picture';
import {WikiPath} from './WikiPath';
import {More,useFaces,useKept,useRequest,useSteady,useWindow,useWorkspace} from './data';
import './wiki.css';

// A long project is read section by section, as each comes into sight.
function useSight<T extends Element>(){
  const box=useRef<T>(null),[seen,see]=useState(false);
  useEffect(()=>{
    if(seen)return;
    if(typeof IntersectionObserver==='undefined'){see(true);return}
    const watch=new IntersectionObserver(list=>{if(list.some(item=>item.isIntersecting))see(true)},{rootMargin:'400px'});
    watch.observe(box.current!);
    return ()=>watch.disconnect();
  },[seen]);
  return [box,seen] as const;
}
const query=(sections:Sections,key:string,limit:number)=>{
  const place=sections.places.find(item=>'folder/'+item.id===key);
  return place?.kind==='categories'?undefined:{type:'page' as const,...place?{folder:place.id}:{category:key,folder:null},parent:null,ordered:true,limit};
};
function Entry({item,face,told}:{item:Summary,face?:Parameters<typeof Glyph>[0]['face'],told?:boolean}){
  const {onSelect}=useWorkspace(),{project}=useSchema();
  const read=useRequest(told?{type:'get',ref:item.ref}:undefined),text=(useKept(read?.data,project+item.ref.id,read?.error)?.header as {description?:string}|undefined)?.description;
  return <li><Button onClick={()=>onSelect(item.ref.id,'Wiki')}><Glyph face={face}/><span><strong>{item.name||'Untitled'}</strong>{text&&<small>{wordsOf(text)}</small>}</span></Button></li>;
}
// One section on the page above it: its name, its first records and what is below.
function Part({sections,id,level=2}:{sections:Sections,id:string,level?:number}){
  const {openSection}=useWorkspace(),{project}=useSchema(),[box,seen]=useSight<HTMLElement>();
  const asked=query(sections,id,12),read=useRequest(seen?asked:undefined),page=useKept(read?.data,project+id,read?.error);
  const {faces}=useFaces(page?.items.map(item=>item.ref.id)??[]),parts=partsOf(sections,id),name=nameOf(sections,id),Title=level>2?'h3' as const:'h2' as const;
  return <section ref={box} aria-label={name} data-level={level}><Title className="lo-title"><button type="button" onClick={()=>openSection(id)}>{name}</button></Title>
    {!!page?.items.length&&<ul className="wiki-list">{page.items.map(item=><Entry key={item.ref.id} item={item} face={faces.get(item.ref.id)}/>)}</ul>}
    {page?.next&&<Button className="wiki-all" onClick={()=>openSection(id)}>All of {name}<ArrowRight size={14}/></Button>}
    {page&&!page.items.length&&!parts.length&&<p className="lo-none">Nothing here yet.</p>}
    {seen&&parts.map(part=><Part key={part} sections={sections} id={part} level={level+1}/>)}</section>;
}
function Root(){
  const {title,openPage}=useWorkspace(),{project}=useSchema(),sections=useWikiSections(),drawings=usePages().items.filter(item=>item.mode==='drawing');
  return <div className="lp-page wiki-page"><PageHead id={project} name={title} icon={<BookOpen size={16}/>}/>
    <About key={project} project={project}/>
    {!!drawings.length&&<section aria-label="Drawings"><h2 className="lo-title"><button type="button" onClick={()=>openPage({kind:'shelf',id:'section/drawings'})}>Drawings</button></h2>
      <ul className="lo-grid">{drawings.slice(0,6).map(entry=><Drawing key={entry.ref.id} entry={entry}/>)}</ul></section>}
    {sections&&partsOf(sections).map(id=><Part key={id} sections={sections} id={id}/>)}</div>;
}
function Section({id}:{id:string}){
  const {create}=useWorkspace(),{project,editable:now}=useSchema(),editable=useSteady(now),sections=useWikiSections();
  const place=sections?.places.find(item=>'folder/'+item.id===id),asked=sections&&query(sections,id,50);
  const read=useWindow(asked),page=useKept(read.data,project+id,read.error),{faces}=useFaces(page?.items.map(item=>item.ref.id)??[]);
  const about=useRequest(sections&&!place?{type:'get',ref:{project,id}}:undefined),text=(useKept(about?.data,project+id,about?.error)?.header as {description?:string}|undefined)?.description;
  if(!sections)return <div className="ls-empty" aria-busy="true"/>;
  const parts=partsOf(sections,id),name=nameOf(sections,id);
  return <div className="lp-page wiki-page"><WikiPath category={id}/><PageHead name={name} icon={<BookOpen size={16}/>}>
      {editable&&place?.kind!=='categories'&&<Button onClick={()=>create(undefined,undefined,place?.of??id,place?.id)}><Plus size={15}/>New record</Button>}</PageHead>
    {text&&<p className="wiki-about">{wordsOf(text)}</p>}
    {!!page?.items.length&&<ul className="wiki-list" data-told aria-label={name}>{page.items.map(item=><Entry key={item.ref.id} item={item} face={faces.get(item.ref.id)} told/>)}</ul>}
    <More previous={read.previous} next={read.next} label={name}/>
    {(!asked||page&&!page.items.length)&&!parts.length&&<p className="lo-none">Nothing here yet.</p>}
    {parts.map(part=><Part key={part} sections={sections} id={part}/>)}</div>;
}

// The wiki is read from its first page down: the project, a section, a record.
export function Wiki(){
  const {selection,client,folder}=useWorkspace(),{project}=useSchema();
  return <section className="la-library" key={project} aria-label="Wiki">
    {selection?<Inspector full client={client} refId={selection}/>:folder?<Section key={folder} id={folder}/>:<Root/>}
  </section>;
}
