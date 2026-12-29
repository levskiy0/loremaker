import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {ArrowRight,ChevronRight,CornerDownLeft,Ellipsis,FolderTree,Search,X} from 'lucide-react';
import {Dialog} from './kit/Overlays';
import {Glyph} from './entities/Picture';
import {useFaces,useKept,useRequest,useWorkspace} from './entities/data';
import {useDefinitions,useSchema} from './schema/controls';
import {modes,PageIcon,usePages} from './pages/data';
import type {Page,Summary} from './host';
import './quick.css';

export type Action={id:string,name:string,run:()=>void,icon?:ReactNode};
type Choice={id:string,name:string,detail?:string,icon:ReactNode,inside?:boolean,stay?:boolean,run:(wiki:boolean)=>void};

// One place to get anywhere: open a record, browse a category or run a command.
export function QuickOpen({actions,recent,initial='',close}:{actions:Action[],recent:string[],initial?:string,close:()=>void}){
  const {project,editable}=useSchema();
  const {onSelect,openPage}=useWorkspace();
  const [text,setText]=useState(initial);
  const [inside,enter]=useState<{id:string,name:string}>();
  const [limit,grow]=useState(20);
  const [picked,pick]=useState<string>();
  const list=useRef<HTMLDivElement>(null);
  const field=useRef<HTMLInputElement>(null);
  const base=useId();
  const wanted=text.trim();
  const last=recent.slice(0,6);
  const found=useRequest(wanted?{type:'search',text:wanted,limit,...(inside&&{targets:[inside.id]})}:inside?{type:'page',category:inside.id,limit}:undefined);
  const visited=useRequest(!wanted&&!inside&&last.length?{type:'page',ids:last}:undefined);
  // Typing keeps the previous matches until the next ones arrive.
  const kept=useKept(found?.data,project+'/'+inside?.id,found?.error) as (Page&{truncated?:boolean})|undefined;
  const definitions=useDefinitions('category',editable&&!inside);
  const categories=definitions.items.filter(item=>item.name?.toLowerCase().includes(wanted.toLowerCase())).slice(0,wanted?4:12);
  const records:Summary[]=wanted||inside?kept?.items??[]:last.flatMap(id=>visited?.data?.items.find(item=>item.ref.id===id)??[]);
  const usable=usePages();
  const change=(value:string)=>{setText(value);pick(undefined);grow(20)};
  const browse=(category?:{id:string,name:string})=>{enter(category);change('');field.current?.focus()};
  const {faces}=useFaces(records.map(item=>item.ref.id));
  const owners=[...new Set(records.flatMap(item=>item.parent?[item.parent]:[]))].slice(0,50);
  const parents=new Map(useRequest(owners.length?{type:'page',ids:owners}:undefined)?.data?.items.map(item=>[item.ref.id,item.name]));
  // A process is a record as well. It is offered once, as the page people know.
  const pages=inside?[]:usable.items.filter((item,i,all)=>all.findIndex(other=>other.ref.id===item.ref.id)===i&&item.name.toLowerCase().includes(wanted.toLowerCase())).slice(0,wanted?6:8);
  const sheets:Choice[]=pages.map(({ref,name,mode,page})=>({id:'page/'+ref.id,name,icon:<PageIcon mode={mode} kind={page.kind}/>,
    detail:page.kind==='flow'?'Process':page.kind==='tree'?'Skill tree':modes[mode]?.name,
    run:wiki=>wiki&&(page.kind==='flow'||page.kind==='tree')?onSelect(ref.id,'Wiki'):openPage(page)}));
  const opened=new Set(pages.map(item=>item.ref.id));
  const places:Choice[]=records.filter(item=>!opened.has(item.ref.id)).map(item=>{
    const face=faces.get(item.ref.id);
    return {id:'record/'+item.ref.id,name:item.name??'Untitled',icon:<Glyph face={face}/>,
      detail:[face?.categoryName,item.parent&&parents.get(item.parent)].filter(Boolean).join(' · '),
      run:wiki=>onSelect(item.ref.id,wiki?'Wiki':undefined)};
  });
  if(kept?.next&&(wanted||inside)&&limit<100)places.push({id:'more',name:'Show more',icon:<Ellipsis size={16}/>,stay:true,run:()=>{pick('more');grow(n=>n+20)}});
  const groups:Choice[]=inside?[]:categories.map(({ref,name})=>({id:'category/'+ref.id,name:name!,icon:<FolderTree size={15}/>,inside:true,stay:true,
    run:()=>browse({id:ref.id,name:name!})}));
  const commands:Choice[]=inside?[]:actions.filter(item=>item.name.toLowerCase().includes(wanted.toLowerCase()))
    .map(({id,name,run,icon})=>({id:'command/'+id,name,run,icon:icon??<ArrowRight size={15}/>}));
  const all=[...sheets,...places,...groups,...commands];
  const pending=!!(wanted||inside)&&!found?.data&&!found?.error;
  // The highlight never moves to another action while Enter is on its way.
  const index=picked===undefined?0:all.findIndex(item=>item.id===picked);
  const active=all[index];
  useEffect(()=>{list.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({block:'nearest'})},[active?.id]);
  function choose(item:Choice|undefined,wiki=false){if(!item)return;if(!item.stay)close();item.run(wiki)}
  const option=(item:Choice)=><button type="button" key={item.id} id={base+item.id} role="option" aria-selected={item===active} tabIndex={-1}
    onPointerMove={()=>{if(item!==active)pick(item.id)}} onClick={e=>choose(item,e.metaKey||e.ctrlKey)}>
    <i>{item.icon}</i><span><b>{item.name}</b>{item.detail&&<small>{item.detail}</small>}</span>{item.inside?<ChevronRight size={15}/>:item===active&&<CornerDownLeft size={14}/>}</button>;
  return <Dialog open title="Go to" onOpenChange={close}>
    <div className="lq-box">
      <div className="lq-input"><Search size={17}/>
        {inside&&<button type="button" className="lq-inside" aria-label={'Leave '+inside.name} onClick={()=>browse()}>{inside.name}<X size={13}/></button>}
        <input ref={field} data-initial-focus type="search" role="combobox" aria-expanded aria-label="Search records and commands" placeholder={inside?'Search in '+inside.name:'Search or run a command'}
          aria-controls={base} aria-activedescendant={active?base+active.id:undefined} value={text}
          onChange={e=>change(e.target.value)}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing)return;
            if(e.key==='Backspace'&&!text&&inside)browse();
            else if(e.key==='Enter')choose(active,e.metaKey||e.ctrlKey);
            else if(all.length&&(e.key==='ArrowDown'||e.key==='ArrowUp'))pick(all[(index+(e.key==='ArrowDown'?1:-1)+all.length)%all.length].id);
            else return;
            e.preventDefault();
          }}/></div>
      <div id={base} ref={list} role="listbox" aria-label="Results" className="lq-list" aria-busy={pending}>
        {!!sheets.length&&<><h3>Pages</h3>{sheets.map(option)}</>}
        {!!places.length&&<><h3>{inside?inside.name:wanted?'Records':'Recent'}</h3>{places.map(option)}</>}
        {!!groups.length&&<><h3>{wanted?'Categories':'Browse'}</h3>{groups.map(option)}</>}
        {!!commands.length&&<><h3>Commands</h3>{commands.map(option)}</>}
        {!all.length&&!pending&&<p role="status">{wanted?<>Nothing matches “{wanted}”.</>:'Nothing here yet.'}</p>}
        {!pending&&!kept?.next&&(kept?.truncated||kept&&!kept.complete)&&!!wanted&&<p role="status">Partial results. Narrow your search to see more matches.</p>}
      </div>
      <footer><span><kbd>↑</kbd><kbd>↓</kbd> choose</span><span><kbd>↵</kbd> open</span><span><kbd>⌘</kbd><kbd>↵</kbd> open in Wiki</span></footer>
    </div>
  </Dialog>;
}
