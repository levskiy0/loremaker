import {Fragment,useEffect,useLayoutEffect,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {BookOpen,ChevronDown,ChevronRight,ChevronsDownUp,Ellipsis,Eye,EyeOff,FileText,Folder,FolderOpen,LayoutDashboard,Link2,PanelLeftClose,Plus,Search} from 'lucide-react';
import {NameText} from './kit/NameText';
import {Button} from './kit/Controls';
import {Menu,type Command} from './kit/Patterns';
import {Confirmation} from './kit/Overlays';
import {Resizer,useWidth} from './kit/Resizer';
import {Arrival,Awaited} from './kit/Arrival';
import {Glyph} from './entities/Picture';
import {useFaces,useKept,useRequest,useSteady,useWorkspace} from './entities/data';
import {useSchema} from './schema/controls';
import {everything,filtered,flipped,folderOf,setFilter,show as showing,stateOf,useFilter,type Branch} from './views/visibility';
import {inside,totalOf,type Folder as Category} from './schema/tree';
import {accepts,arranged,replaced,childrenOf,kindOf,pathOf,type Place,type PlaceKind,type Subject,type Target} from './places/model';
import {usePlaceActions,useSectionOrder} from './places/usePlaces';
import {useAhead} from './entities/inline';
import {MoveDialog,type Destination} from './places/MoveDialog';
import {placeKey,sectionKey,useOutline,type Entry} from './views/outline';
import {modelKey,pageKey,sectionOf,useSections,type Row,useDefined} from './views/sections';
import {kinds as definitionKinds} from './schema/SchemaGraph';
import {groups} from './schema/model';
import type {Summary} from './host';
import {modes,PageIcon,useDrawn,usePageActions,useRole,type Entry as PageEntry} from './pages/data';
import type {PageKind} from './pages/types';
import {useStructures} from './flow/roles';
import {dragType} from './views/Neighborhood';
import './sidebar.css';
import './pages/pages.css';

// A page of the whole project: the overview and what agents suggest.
type Fixed={kind:'fixed',key:'home'|'proposals',name:string,count?:number,depth:0};
type Node=Entry|Row|Fixed;
const nameOf=(entry:Node)=>entry.kind==='page'?entry.entry.name:entry.kind==='model'||entry.kind==='row'?entry.item.name:entry.kind==='folder'?entry.folder.name:undefined;
// What is called that way comes before what only mentions it.
function byName(wanted:string,list:Node[]){
  const text=wanted.toLowerCase(),rank=(entry:Node)=>{const at=nameOf(entry)?.toLowerCase().indexOf(text)??-1;return at<0?2:at?1:0};
  return list.map((entry,i)=>({entry,i,rank:rank(entry)})).sort((a,b)=>a.rank-b.rank||a.i-b.i).map(item=>item.entry);
}
// The open section scrolls by itself and comes back to where it was left.
const scrolled=new Map<string,number>();
function Body({name,rows,children}:{name:string,rows:number,children:ReactNode}){
  const box=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{if(box.current)box.current.scrollTop=scrolled.get(name)??0},[name]);
  return <div className="lb-body" role="none" ref={box} style={{minHeight:Math.min(150,rows*30)}} onScroll={event=>scrolled.set(name,event.currentTarget.scrollTop)}>{children}</div>;
}
const sectionName={drawings:'Drawings',pages:'Boards and plans',model:'Data model'};
const lore='Knowledge base';
const sectionIcon={drawings:<PageIcon kind="drawing"/>,pages:<LayoutDashboard size={15}/>,model:<PageIcon kind="schema"/>};

function Face({id,peers}:{id:string,peers:Summary[]}){
  return <Glyph face={useFaces(peers.map(item=>item.ref.id)).faces.get(id)}/>;
}

// The structure of the project, beside every view. A click opens what the row
// stands for and never folds anything: that is what the arrow is for.
export function Sidebar({title,tools,hide,onVisit,createIn}:{title:ReactNode,tools:ReactNode,hide:()=>void,onVisit:()=>void,createIn?:(category?:string,parent?:string,folder?:string)=>void}){
  const {selection:chosen,drawn:lastDrawn,view,page:opened,openPage,onSelect,createCategory,editSchema,client,folder:page,openFolder,enter,read,update,erase,notice}=useWorkspace();
  // The row that is being named, by its key in the tree.
  const [naming,rename]=useState<string>();
  const [removing,remove]=useState<{id:string,name:string,kind?:'flow'|'tree',page?:PageEntry}>();
  const [dropping,setDropping]=useState<Place>();
  const [drag,setDrag]=useState<Subject[]>();
  const stood=useRef(false);
  const [picked,setPicked]=useState<Subject[]>([]),anchor=useRef<string>(undefined);
  const [moving,setMoving]=useState<Subject[]>();
  const [target,aim]=useState<string>();
  // The section that is being put in another place.
  const [head,setHead]=useState<string>(),[sorted,arrange]=useAhead(useSectionOrder());
  // Saving takes a moment. Rows stay movable meanwhile.
  const {editable:now,project}=useSchema(),editable=useSteady(now);
  const flows=useRole('scenario').items,trees=useRole('tree').items,apart=[...flows,...trees].map(item=>item.id);
  const outline=useOutline('folders',client,'side',apart),{places}=outline,placing=usePlaceActions();
  // The open process or skill tree is a record of this tree as well.
  const selection=chosen??(view==='Page'&&(opened?.kind==='flow'||opened?.kind==='tree')?opened.id:undefined);
  const drawn=useDrawn(outline.folders),{remove:erasePage,create:createPage,rename:renamePage,duplicate,reorder}=usePageActions(),{createProcess,createTree}=useStructures();
  const frame=useRef<HTMLElement>(null),size=useWidth('side');
  const filter=useFilter(project);
  const [text,setText]=useState('');
  const wanted=text.trim();
  const search=useRequest(wanted?{type:'search',text:wanted,limit:50}:undefined);
  const matches=useKept(search?.data,project,search?.error)?.items??[];
  const sections=useSections(outline,wanted);
  const defined=useDefined('category',!!wanted);
  const suggested=useRequest(editable?{type:'proposals',limit:50}:undefined);
  const proposals=useKept(suggested?.data,project,suggested?.error)?.items;
  const list=useRef<HTMLDivElement>(null);
  const shown=outline.entries.some(entry=>entry.key==='record/'+selection);
  const seen=useRef<string>(undefined),away=useRef(false),again=useRef(false);
  useEffect(()=>{
    // A page has turned the tree to its own section. Back from it, the chosen record is shown once more.
    if(away.current&&view!=='Page'){seen.current=undefined;again.current=true}
    away.current=view==='Page';
    if(!selection||outline.loading||seen.current===selection)return;
    if(!shown&&(again.current||outline.sought!==selection)){again.current=false;void outline.reveal(selection);return}
    seen.current=selection;again.current=false;
    list.current?.querySelector('[data-entity][aria-selected=true]')?.scrollIntoView?.({block:'nearest'});
  },[selection,shown,outline.loading,view]);
  // The page that is open shows where it stands, once for every visit.
  const current=view==='Page'?sections.pages.find(entry=>entry.ref.id===(opened?.id??(opened?.kind==='drawing'?lastDrawn?.id:undefined))):undefined,turned=useRef<string>(undefined);
  const visit=view==='Page'?[opened?.kind,opened?.id??current?.ref.id].join():view==='Table'&&!chosen?'table/'+page:undefined;
  // The rows that have to be open for the page on screen to be seen here.
  function above():string[]{
    const folder=(key:string,model=false)=>pathOf(places,places.find(place=>key.endsWith('folder/'+place.id))?.parent).map(id=>model?modelKey(placeKey(id)):placeKey(id));
    if(view==='Table'){
      if(page&&apart.includes(page))return ['category/'+page];
      if(!page)return [];
      const of=places.find(place=>placeKey(place.id)===page)?.of;
      return [of&&apart.includes(of)?'category/'+of:sectionKey('lore'),...of?['category/'+of]:[],...folder(page)];
    }
    if(current)return sections.above(current);
    const id=opened?.id??'';
    if(opened?.kind==='schema'||id.startsWith('model/'))return [sectionKey('model'),...folder(id,true)];
    if(opened?.kind==='flows'||opened?.kind==='trees'){
      const list=opened.kind==='flows'?flows:trees,of=places.find(place=>place.id===id)?.of;
      return of&&list.some(item=>item.id===of)?['category/'+of,...folder('folder/'+id)]:[];
    }
    // A section is in sight as it is. Only its arrow unfolds it.
    if(opened?.kind!=='shelf'||id.startsWith('section/'))return [];
    return [sectionKey(places.find(place=>placeKey(place.id)===id)?.kind??'pages'),...folder(id)];
  }
  useEffect(()=>{
    if(!outline.ready||!sections.ready||turned.current===visit)return;
    turned.current=visit;
    if(!visit)return;
    const keys=above();
    if(keys.some(key=>!outline.isOpen(key)))outline.show(...keys);
  },[visit,outline.ready,sections.ready]);
  useEffect(()=>{if(current)list.current?.querySelector(`[data-key="${pageKey(current.ref.id)}"]`)?.scrollIntoView?.({block:'nearest'})},[current?.ref.id,outline.ready,sections.ready]);
  function targetOf(entry:Node):Target|undefined{
    if(entry.kind==='row')return {record:entry.item.ref.id,name:entry.item.name??'Untitled'};
    if(entry.kind==='place')return {folder:entry.place.id,name:entry.place.name};
    if(entry.kind==='folder')return {category:entry.folder.id,name:entry.folder.name};
    if(entry.kind==='section')return {top:'categories',name:lore};
    if(entry.kind==='part')return {top:entry.section==='model'?'categories':entry.section,name:sectionName[entry.section]};
  }
  function subjectOf(entry:Node):Subject|undefined{
    if(entry.kind==='row')return {type:'record',id:entry.item.ref.id,name:entry.item.name??'Untitled',category:entry.item.category};
    if(entry.kind==='place')return {type:'folder',id:entry.place.id,name:entry.place.name};
    if(entry.kind==='folder')return {type:'category',id:entry.folder.id,name:entry.folder.name};
    if(entry.kind==='model')return {type:'category',id:entry.item.ref.id,name:entry.item.name??'Untitled'};
    if(entry.kind==='page')return {type:entry.entry.mode==='drawing'?'drawing':'page',id:entry.entry.ref.id,name:entry.entry.name};
  }
  const fits=(items:Subject[]|undefined,to:Target|undefined)=>!!items?.length&&!!to&&items.every(item=>accepts(places,item,to));
  async function move(items:Subject[],to:Target,name?:string){
    setDrag(undefined);aim(undefined);
    const done=await placing.move(items,to,name);
    if(!done)return;
    setPicked([]);
    // The place it went to opens, so a person sees where that is.
    const kind=items[0].type==='folder'?places.find(place=>place.id===items[0].id)?.kind:kindOf[items[0].type];
    const folders=[...pathOf(places,to.folder),...done.folder?[done.folder]:[]].map(placeKey);
    outline.show(...kind==='drawings'||kind==='pages'?[sectionKey(kind)]:[],...to.record?['record/'+to.record]:to.category?['category/'+to.category]:[],...folders,...kind==='categories'?folders.map(modelKey):[]);
  }
  // The same folder of definitions stands in the data model and in the lore.
  async function addPlace(kind:PlaceKind,of?:string,parent?:string,model=false){
    const id=await placing.create(kind,of,parent),key=(id:string)=>model?modelKey(placeKey(id)):placeKey(id);
    if(!id)return;
    outline.show(...of?['category/'+of]:[sectionKey(model?'model':sectionOf[kind])],...pathOf(places,parent).map(key),key(id));
    rename(key(id));
  }
  // A page that is dropped on another one takes its place.
  const siblings=(entry:PageEntry)=>sections.sorted.filter(item=>sections.partOf(item)===sections.partOf(entry)&&sections.shelfOf(item)===sections.shelfOf(entry));
  function place(id:string,before:PageEntry,after=false){
    const entry=sections.sorted.find(item=>item.ref.id===id),next=sections.sorted.filter(item=>item!==entry);
    if(!entry||entry===before)return;
    next.splice(next.indexOf(before)+Number(after),0,entry);
    void reorder(next,{id,folder:sections.shelfOf(before)});
  }
  const swaps=(items:Subject[]|undefined,to:Node)=>{
    if(items?.length!==1||to.kind!=='page'||to.entry.mode==='plan'||items[0].id===to.entry.ref.id)return;
    const from=sections.sorted.find(item=>item.ref.id===items[0].id);
    return from&&sections.partOf(from)===to.section?from:undefined;
  };
  function saveName(entry:Node,before:string,text:string){
    rename(undefined);
    const name=text.trim(),item=subjectOf(entry);
    if(!name||name===before||!item)return;
    if(item.type==='page'||item.type==='drawing')void renamePage(item.id,name);
    else if(item.type==='folder')void placing.rename(item.id,name);
    else if(item.type==='category')void placing.renameCategory(item.id,name);
    else update('attributes/'+item.id,[{id:item.id,change:doc=>({...doc,name})}]).catch((e:Error)=>notice('Not renamed. '+e.message));
  }
  // Several records are chosen the way files are: one by one, or a whole run.
  function pick(entry:Node,range:boolean){
    const item=subjectOf(entry);
    if(item?.type!=='record')return;
    const rows=outline.entries.flatMap(entry=>{const item=subjectOf(entry);return item?.type==='record'?[item]:[]});
    const from=range?rows.findIndex(row=>row.id===(anchor.current??selection)):-1,to=rows.findIndex(row=>row.id===item.id);
    if(from>=0&&to>=0)setPicked(rows.slice(Math.min(from,to),Math.max(from,to)+1));
    else{
      const start=picked.length?picked:rows.filter(row=>row.id===selection&&row.id!==item.id);
      setPicked(start.some(other=>other.id===item.id)?start.filter(other=>other.id!==item.id):[...start,item]);
      anchor.current=item.id;
    }
  }
  const together=(item:Subject)=>picked.length>1&&picked.some(other=>other.id===item.id)?picked:[item];
  // Every place these things may go to, in the order of the tree.
  function destinations(items:Subject[]):Destination[]{
    const list:Destination[]=[],type=items[0].type;
    const own=type==='folder'?places.find(item=>item.id===items[0].id):undefined;
    const here=items.length===1?whereIs(items[0]):undefined;
    const add=(key:string,name:string,depth:number,icon:ReactNode,to:Target)=>{
      const same=!!here&&here.folder===to.folder&&here.category===to.category;
      if(same||fits(items,to))list.push({key,name,depth,icon,target:to,here:same});
    };
    const shelf=(places:Place[],depth:number)=>{for(const place of places){
      add(placeKey(place.id),place.name,depth,<Folder size={15}/>,{folder:place.id,name:place.name});
      shelf(childrenOf(outline.places,place.id,place.kind),depth+1);
    }};
    const kind=type==='folder'?own?.kind:kindOf[type];
    if(kind&&kind!=='records'){
      const name=kind==='categories'?'Top level':sectionName[kind];
      add('top',name,0,kind==='categories'?<Folder size={15}/>:sectionIcon[kind],{top:kind,name:kind==='categories'?'the top level':name});
      shelf(childrenOf(places,undefined,kind),1);
      return list;
    }
    (function visit(categories:Category[],depth:number){for(const category of categories){
      if(!own||own.of===category.id){
        add('category/'+category.id,category.name,own?0:depth,<Folder size={15}/>,{category:category.id,name:category.name});
        shelf(childrenOf(places,undefined,'records',category.id),own?1:depth+1);
      }
      visit(category.children,depth+1);
    }})(outline.folders,0);
    return list;
  }
  function whereIs(item:Subject):Target|undefined{
    if(item.type==='folder'){const own=places.find(place=>place.id===item.id);return own&&{folder:own.parent,category:own.parent?undefined:own.of,name:''}}
    if(item.type==='page'||item.type==='drawing'){const entry=sections.pages.find(entry=>entry.ref.id===item.id);return {folder:entry&&sections.shelfOf(entry),name:''}}
    if(item.type==='category'){
      const known=sections.definition(item.id);
      if(known)return {folder:known.folder,name:''};
      let found:string|undefined;
      (function visit(list:Category[]){for(const category of list){if(category.id===item.id)found=category.folder;visit(category.children)}})(outline.folders);
      return {folder:found,name:''};
    }
    const row=outline.entries.find(entry=>entry.kind==='row'&&entry.item.ref.id===item.id);
    if(row?.kind!=='row'||row.item.parent)return;
    return row.item.folder?{folder:row.item.folder,name:''}:{category:item.category,name:''};
  }
  function navigate(event:KeyboardEvent<HTMLDivElement>){
    const rows=[...event.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]')];
    const at=rows.indexOf((event.target as HTMLElement).closest<HTMLElement>('[role=treeitem]')!);
    if(at<0||(event.target as Element).closest('input,[data-typing]'))return;
    if(event.key==='Escape'&&picked.length){event.preventDefault();event.stopPropagation();setPicked([]);return}
    if((event.key==='F2'||event.key==='Delete'||event.key==='Backspace')&&editable){
      const entry=nodes.find(entry=>entry.key===rows[at].dataset.key),item=entry&&subjectOf(entry);
      if(!item)return;
      event.preventDefault();
      const id=rows[at].dataset.entity;
      if(event.key==='F2')rename(rows[at].dataset.key);
      else if(entry?.kind==='place')setDropping(entry.place);
      else if(entry?.kind==='page')remove({id:item.id,name:item.name,page:entry.entry});
      else if(id)remove({id,name:rows[at].getAttribute('aria-label')??'',kind:rows[at].dataset.drawn as 'flow'|'tree'|undefined});
      return;
    }
    const level=(row?:HTMLElement)=>Number(row?.getAttribute('aria-level')??0),row=rows[at],open=row.getAttribute('aria-expanded');
    const flip=()=>row.querySelector<HTMLElement>('[data-flip]')?.click();
    let next:HTMLElement|undefined;
    if(event.key==='ArrowDown')next=rows[at+1];
    else if(event.key==='ArrowUp')next=rows[at-1];
    else if(event.key==='Home')next=rows[0];
    else if(event.key==='End')next=rows.at(-1);
    else if(event.key==='ArrowRight'){if(open==='false')flip();else if(level(rows[at+1])>level(row))next=rows[at+1]}
    else if(event.key==='ArrowLeft'){if(open==='true')flip();else next=rows.slice(0,at).findLast(item=>level(item)<level(row))}
    else if((event.key==='Enter'||event.key===' ')&&event.target===row)row.click();
    else return;
    event.preventDefault();
    next?.focus();
  }
  const fixed:Fixed[]=[{kind:'fixed',key:'home',name:'Overview',depth:0},
    ...proposals?.length?[{kind:'fixed' as const,key:'proposals' as const,name:'Suggestions',count:proposals.filter(item=>item.state==='pending').length,depth:0 as const}]:[]];
  const everyCategory=(list:Category[]):Category[]=>list.flatMap(item=>[item,...everyCategory(item.children)]);
  // Nothing is drawn until the folders are known, so no row slides away later.
  const nodes:Node[]=!outline.ready||!sections.ready?[]:wanted?
    [...byName(wanted,[...sections.found(wanted),...everyCategory(outline.folders).filter(item=>item.name.toLowerCase().includes(wanted.toLowerCase())).map((folder):Entry=>({kind:'folder',key:'category/'+folder.id,folder,total:totalOf(folder),depth:0,open:false})),
      ...matches.map((item):Entry=>({kind:'row',key:item.ref.id,item:{...item,children:0},peers:matches,depth:0,open:false}))])]:
    // A section appears with the first thing in it.
    [...fixed,...sections.rows().filter(row=>row.kind!=='part'||row.total>0||places.some(place=>place.kind===row.section)),
      ...outline.entries.filter(entry=>entry.kind!=='place'||!sections.onlyModel(entry.place)),...sections.model()];
  // Every row at the top keeps its place. Only what the open one holds scrolls.
  const listed:{head:Node,body:Node[]}[]=[];
  if(!wanted)for(const entry of nodes)if(entry.depth===0)listed.push({head:entry,body:[]});else listed.at(-1)?.body.push(entry);
  const own=listed.filter(part=>part.head.kind!=='fixed'),heads=own.map(part=>part.head.key),home=sectionKey('lore');
  // What the project knows comes first, until a person arranges it otherwise.
  const order=arranged([...heads.filter(key=>key===home),...heads.filter(key=>key!==home)],sorted);
  const parts=[...listed.filter(part=>part.head.kind==='fixed'),...order.map(key=>own.find(part=>part.head.key===key)!)];
  function settle(key:string,to:string){
    const next=replaced(order,key,to);
    setHead(undefined);aim(undefined);
    // Sections that are out of sight now keep their places.
    if(next!==order)void arrange(next,()=>placing.arrange([...next,...sorted.filter(key=>!next.includes(key))])).catch((e:Error)=>notice('Not moved. '+e.message));
  }
  const first=nodes.find(entry=>entry.kind==='row'&&entry.item.ref.id===selection)??nodes.find(entry=>entry.kind==='page'&&entry.entry===current)??nodes[0];
  const deeper=(id:string):string[]=>places.filter(item=>item.parent===id).flatMap(item=>[folderOf(item.id),...deeper(item.id)]);
  const ofCategories=(ids:string[]):Branch=>({own:ids,below:places.filter(item=>item.of&&ids.includes(item.of)).map(item=>folderOf(item.id)),above:[]});
  const ofFolder=(place:Place):Branch=>({own:[folderOf(place.id)],below:deeper(place.id),above:[...pathOf(places,place.parent).reverse().map(folderOf),place.of!]});
  function narrowed(){
    const {rest,set}=filter,keys=Object.keys(set);
    if(rest==='all')return (keys.length===1?'1 '+(keys[0].startsWith('folder/')?'folder':'category'):keys.length+(keys.some(key=>key.startsWith('folder/'))?' groups':' categories'))+' hidden on the graph';
    // A category speaks for the narrower ones that came with it.
    const flat=(folder:Category):{id:string,name:string,under:string[]}[]=>[{id:folder.id,name:folder.name,under:folder.children.flatMap(inside)},...folder.children.flatMap(flat)];
    const whole=keys.filter(key=>set[key]==='all'),known=outline.folders.flatMap(flat);
    const names=[...known.filter(item=>whole.includes(item.id)&&!known.some(other=>whole.includes(other.id)&&other.under.includes(item.id))),
      ...places.filter(item=>whole.includes(folderOf(item.id)))].map(item=>item.name||'Untitled');
    return 'Only '+(names.length>2?names.length+' groups':names.join(' and ')||'links')+' on the graph';
  }
  // What can be made in a section, or in one of its folders.
  function makers(section:'drawings'|'pages'|'model'|'lore',folder?:string):Command[]{
    const page=(mode:string):Command=>({name:modes[mode].name,icon:<PageIcon mode={mode}/>,run:()=>{void createPage(mode,{...folder&&{folder}});onVisit()}});
    const shelf:Command={name:'Folder',icon:<Folder size={15}/>,run:()=>void addPlace(section==='drawings'||section==='pages'?section:'categories',undefined,folder,section==='model')};
    const category:Command={name:'Category',icon:<Folder size={15}/>,run:()=>createCategory(folder)};
    if(section==='drawings')return [page('drawing'),shelf];
    if(section==='pages')return [...Object.keys(modes).filter(mode=>mode!=='drawing').map(page),shelf];
    if(section==='lore')return [...createIn?[{name:'Record',icon:<FileText size={15}/>,run:()=>createIn()}]:[],category,shelf];
    return [category,...(['relation','type','field'] as const).map((kind):Command=>{const {name,icon:Icon}=definitionKinds[kind];return {name,icon:<Icon size={15}/>,run:()=>editSchema(kind)}}),shelf];
  }
  // Everything a row needs to be drawn, whatever stands behind it.
  type Look={name:string,icon:ReactNode,branch?:boolean,note?:ReactNode,selected?:boolean,open:()=>void,commands:Command[],add?:()=>void,makers?:Command[]};
  const goto=(kind:PageKind,id?:string)=>{openPage({kind,...id&&{id}});onVisit()};
  const shelfPage=(key:string)=>({selected:onPage('shelf',key),open:()=>goto('shelf',key)});
  // A section narrows the view that is open. It never changes the view.
  const inView=(key?:string,kind?:'flow'|'tree'):Pick<Look,'selected'|'open'>=>({open:()=>{enter(key,kind??'lore');onVisit()},
    selected:view==='Page'?!!kind&&onPage(kind==='flow'?'flows':'trees',key?.startsWith('folder/')?key.slice(7):undefined):!selection&&page===key});
  const onPage=(kind:PageKind,id?:string)=>view==='Page'&&opened?.kind===kind&&(opened.id||undefined)===id;
  function look(entry:Exclude<Node,{kind:'more'|'earlier'|'row'|'folder'}>):Look{
    if(entry.kind==='fixed')return {name:entry.name,icon:<PageIcon kind={entry.key}/>,note:entry.count||undefined,selected:view==='Page'&&opened?.kind===entry.key,open:()=>goto(entry.key),commands:[]};
    if(entry.kind==='section')return {name:lore,icon:<BookOpen size={15}/>,branch:true,note:entry.total,...inView(),
      commands:editable?[{name:'New folder inside',run:()=>void addPlace('categories')}]:[],makers:makers('lore')};
    if(entry.kind==='part'){
      const {section}=entry,model=section==='model';
      return {name:sectionName[section],icon:sectionIcon[section],branch:model||entry.total>0||places.some(place=>place.kind===section),note:model?undefined:entry.total,
        ...model?{selected:onPage('schema'),open:()=>goto('schema')}:shelfPage(entry.key),
        ...section==='drawings'&&onPage('drawing')&&!opened?.of&&!lastDrawn&&{selected:true},makers:makers(section),
        commands:editable?[{name:'New folder inside',run:()=>void addPlace(model?'categories':section,undefined,undefined,model)}]:[]};
    }
    if(entry.kind==='group'){
      const {icon:Icon}=definitionKinds[entry.of];
      return {name:groups[entry.of],icon:<Icon size={15}/>,branch:true,note:entry.total,...shelfPage(entry.key),commands:[],add:()=>editSchema(entry.of)};
    }
    if(entry.kind==='page'){
      const {entry:page}=entry,{ref:{id},name}=page,near=siblings(page),at=near.indexOf(page);
      return {name,icon:<PageIcon mode={page.mode} kind={page.page.kind}/>,note:wanted?sectionName[entry.section]:undefined,selected:current===page,open:()=>{openPage(page.page);onVisit()},
        commands:editable?[{name:'Rename',run:()=>rename(entry.key)},{name:'Duplicate',run:()=>void duplicate(page)},{name:'Move to…',run:()=>setMoving([subjectOf(entry)!])},
          ...at>0?[{name:'Move up',run:()=>place(id,near[at-1])}]:[],...at>=0&&at<near.length-1?[{name:'Move down',run:()=>place(id,near[at+1],true)}]:[],
          {name:'Delete',run:()=>remove({id,name,page})}]:[]};
    }
    if(entry.kind==='model'){
      const {icon:Icon}=definitionKinds[entry.of],id=entry.item.ref.id;
      return {name:entry.item.name||'Untitled',icon:<Icon size={15}/>,branch:entry.branch,note:wanted?sectionName.model:undefined,selected:onPage('schema',id),open:()=>goto('schema',id),
        commands:editable?[{name:definitionKinds[entry.of].name+' settings',run:()=>editSchema(entry.of,id)},{name:'Rename',run:()=>rename(entry.key)},{name:'Move to…',run:()=>setMoving([subjectOf(entry)!])}]:[]};
    }
    const {place:own}=entry,model=entry.key.startsWith('model/'),kind=drawn.get(own.of??'');
    return {name:own.name||'Untitled',icon:entry.open?<FolderOpen size={15}/>:<Folder size={15}/>,branch:true,note:entry.total,
      ...model||own.kind==='drawings'||own.kind==='pages'?shelfPage(entry.key):inView(placeKey(own.id),kind),
      commands:editable?[{name:'New folder inside',run:()=>void addPlace(own.kind,own.of,own.id,model)},{name:'Rename',run:()=>rename(entry.key)},
        {name:'Move to…',run:()=>setMoving([subjectOf(entry)!])},{name:'Delete folder',run:()=>setDropping(own)}]:[],
      ...own.kind==='drawings'||own.kind==='pages'?{makers:makers(own.kind,own.id)}:
        {add:own.kind==='categories'?()=>createCategory(own.id):kind?()=>void(kind==='flow'?createProcess({folder:own.id}):createTree({folder:own.id})):()=>createIn?.(own.of,undefined,own.id)}};
  }
  const aside=new Set<PageKind>(['home','flows','trees','flow','tree','shelf','schema']);
  const standsIn=(key:string,item:Summary)=>pathOf(places,item.folder??undefined).some(id=>placeKey(id)===key);
  // A record opens in the view at hand: a row in the table, a page in the wiki,
  // a step inside the process it belongs to.
  function openRecord(item:Summary,kind?:'flow'|'tree'){
    const id=item.ref.id;
    if(kind)openPage({kind,id});
    else if(view==='Page'&&item.parent&&opened?.id===item.parent&&(opened.kind==='flow'||opened.kind==='tree'))openPage({kind:opened.kind,id:opened.id,focus:id});
    // The table keeps the folder it shows when the record stands in it.
    else if(view==='Table'&&page&&page!==item.category&&!(page.startsWith('folder/')&&standsIn(page,item)))openFolder(item.category,id);
    // A page about something else makes way. Boards and drawings take records in, so they stay.
    else if(view==='Page'&&opened&&aside.has(opened.kind))read(id);
    else onSelect(id,view);
  }
  // A category of the lore, a section of processes or trees, and a record.
  function lookOf(entry:Extract<Entry,{kind:'row'|'folder'}>):Look{
    const item=entry.kind==='row'?entry.item:undefined,category=entry.kind==='folder'?entry.folder:undefined,id=item?.ref.id;
    const kind=drawn.get(category?.id??item?.category??''),whole=!!category&&!!kind&&apart.includes(category.id);
    const add=()=>item?createIn?.(undefined,id):kind?void(kind==='flow'?createProcess():createTree()):createIn?.(category!.id);
    const settings:Command[]=!editable?[]:[...category?[{name:'New folder inside',run:()=>void addPlace('records',category.id)}]:[],
      {name:'Rename',run:()=>rename(entry.key)},{name:'Move to…',run:()=>setMoving([subjectOf(entry)!])},
      category?{name:'Category settings',run:()=>editSchema('category',category.id)}:{name:'Delete',run:()=>remove({id:id!,name:item!.name||'Untitled',kind})}];
    if(category){
      const pages:PageKind=kind==='flow'?'flows':'trees';
      return {name:category.name||'Untitled',icon:whole?<PageIcon kind={pages}/>:<Folder size={15}/>,branch:!wanted,note:wanted?'Records':entry.kind==='folder'?entry.total:undefined,add,
        ...inView(category.id,whole?kind:undefined),
        commands:settings};
    }
    return {name:item!.name||'Untitled',icon:kind?<PageIcon kind={kind}/>:<Face id={id!} peers={entry.kind==='row'?entry.peers:[]}/>,branch:!!item!.children,note:wanted?defined?.find(category=>category.ref.id===item!.category)?.name:undefined,selected:id===selection,add,
      open:()=>{openRecord(item!,kind);onVisit()},
      commands:[...kind&&item!.children?[{name:kind==='flow'?'Play':'Open the builder',run:()=>{openPage({kind,id,run:true});onVisit()}}]:[],
        {name:'Open in Wiki',run:()=>{onSelect(id,'Wiki');onVisit()}},{name:'Show on the graph',run:()=>{onSelect(id,'Graph');onVisit()}},{name:'Open its drawing',run:()=>{openPage({kind:'drawing',of:id});onVisit()}},...settings]};
  }
  function show(entry:Node):ReactNode{
    const style={paddingLeft:6+14*Math.min(entry.depth,10)};
    if(entry.kind==='more'||entry.kind==='earlier')return <div key={entry.key} className="lb-row" style={style}>
      <button type="button" className="lb-name lb-more" onClick={()=>entry.kind==='more'?outline.extend(entry.branch):outline.restart(entry.branch)}>
        {entry.kind==='more'?'Show more':'Show earlier'}</button></div>;
    const {name,icon,branch,note,selected,commands:own,open,add,makers:menu}=entry.kind==='row'||entry.kind==='folder'?lookOf(entry):look(entry);
    const subject=subjectOf(entry),id=entry.kind==='row'?entry.item.ref.id:undefined;
    const ids=entry.kind==='folder'?inside(entry.folder):entry.kind==='place'?entry.categories:[];
    const group=view!=='Graph'?undefined:entry.kind==='place'&&entry.place.kind==='records'?ofFolder(entry.place):ids.length?ofCategories(ids):undefined;
    const state=group&&stateOf(filter,group),off=state==='off',linked=state==='linked';
    const several=!!id&&picked.length>1&&picked.some(other=>other.id===id);
    let commands=own;
    if(several)commands=[{name:'Move '+picked.length+' records to…',run:()=>setMoving(picked)},{name:'Clear the choice',run:()=>setPicked([])}];
    else if(group){
      const extra:Command[]=[];
      if(filter.rest!=='all'&&off)extra.push({name:'Add only its linked records',run:()=>setFilter(project,showing(filter,group,'linked'))});
      if(linked)extra.push({name:'Hide on the graph',run:()=>setFilter(project,showing(filter,group,'off'))});
      commands=[...extra,...own];
    }
    const top=!wanted&&entry.depth===0&&entry.kind!=='fixed',at=top?order.indexOf(entry.key):-1;
    if(top&&editable)commands=[...commands,...at>0?[{name:'Move up',run:()=>settle(entry.key,order[at-1])}]:[],...at<order.length-1?[{name:'Move down',run:()=>settle(entry.key,order[at+1])}]:[]];
    const takes=(items:Subject[]|undefined)=>!!swaps(items,entry)||fits(items,targetOf(entry)),movable=(!!subject||top)&&editable;
    return <div key={entry.key} className="lb-row" role="treeitem" aria-label={name} aria-level={entry.depth+1} aria-selected={!!selected} data-key={entry.key}
      aria-expanded={branch?'open' in entry&&entry.open:undefined} data-section={entry.depth===0&&!wanted||undefined} data-folder={['folder','place','group','part','section'].includes(entry.kind)||undefined}
      data-off={off||undefined} data-entity={id} data-drawn={id&&drawn.get(entry.kind==='row'?entry.item.category??'':'')} data-picked={several||undefined}
      tabIndex={entry===first?0:-1} style={style}
      onClick={event=>{
        const target=event.target as Element;
        if(target.closest('button,input'))return;
        if(id&&editable&&(event.metaKey||event.ctrlKey||event.shiftKey)&&!target.closest('[data-flip]')){pick(entry,event.shiftKey);return}
        if(picked.length)setPicked([]);
        if(id)anchor.current=id;
        if(event.detail<2)stood.current=!!selected;
        if(target.closest('[data-flip]'))outline.toggle(entry.key);
        else if(event.detail<2)open()
      }}
      draggable={movable&&naming!==entry.key||undefined} data-over={target!==entry.key?undefined:!head?true:order.indexOf(head)<at?'after':'before'}
      onDoubleClick={event=>{
        // The first click opens. Only a row that was open already is renamed by two.
        if(movable&&stood.current&&(id||entry.kind==='place'||entry.kind==='page')&&!(event.target as Element).closest('button,[data-flip]'))rename(entry.key)}}
      onDragStart={event=>{
        if(top){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',name);setHead(entry.key);return}
        if(!subject)return;
        const items=together(subject);
        event.dataTransfer.effectAllowed='copyMove';event.dataTransfer.setData('text/plain',items.map(item=>item.name).join('\n'));
        if(id)event.dataTransfer.setData(dragType,id);
        setDrag(items);
      }}
      onDragEnd={()=>{setDrag(undefined);setHead(undefined);aim(undefined)}}
      onDragOver={event=>{
        if(head){event.stopPropagation();if(top&&head!==entry.key)event.preventDefault();const over=top&&head!==entry.key?entry.key:undefined;if(target!==over)aim(over);return}
        if(!drag)return;event.stopPropagation();if(takes(drag)){event.preventDefault();if(target!==entry.key)aim(entry.key)}else if(target)aim(undefined)}}
      onDrop={event=>{
        event.preventDefault();event.stopPropagation();
        if(head){if(top)settle(head,entry.key);return}
        const to=targetOf(entry),from=swaps(drag,entry);
        if(from&&entry.kind==='page'){
          const near=siblings(entry.entry);
          place(from.ref.id,entry.entry,near.includes(from)&&near.indexOf(from)<near.indexOf(entry.entry));
          setDrag(undefined);aim(undefined);
        }else if(drag&&to&&fits(drag,to))void move(drag,to);
      }}>
      {branch?<span data-flip>{'open' in entry&&entry.open?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</span>:<i/>}
      <span className="lb-name">{icon}
        {naming===entry.key?<NameText label={'Rename '+name} value={name} done={next=>saveName(entry,name,next??name)}/>:<span title={name}>{name}</span>}</span>
      {note!==undefined&&<small>{note}</small>}
      {group&&<button type="button" className="lb-add lb-eye" tabIndex={-1} aria-pressed={off} data-linked={linked||undefined}
        aria-label={(off||linked?'Show ':'Hide ')+name+' on the graph'} title={linked?'Only its linked records are on the graph. Click to show all of them.':(off?'Show':'Hide')+' on the graph'}
        onClick={()=>setFilter(project,flipped(filter,group))}>
        {off?<EyeOff size={14}/>:linked?<Link2 size={14}/>:<Eye size={14}/>}</button>}
      {editable&&menu&&<span className="lb-add"><Menu icon={<Plus size={14}/>} label={'Create inside '+name} commands={menu}/></span>}
      {createIn&&add&&<button type="button" className="lb-add" tabIndex={-1} aria-label={'Create inside '+name} title={'Create inside '+name}
        onClick={add}><Plus size={13}/></button>}
      {!!commands.length&&<span className="lb-add lb-acts"><Menu icon={<Ellipsis size={14}/>} label={'Actions for '+name} commands={commands}/></span>}
    </div>;
  }
  return <nav className="lk-kit lb-side" data-narrow={view==='Graph'&&filter.rest==='off'||undefined} aria-label="Project structure" ref={frame} style={size.style}>
    <Resizer target={frame} {...size}/>
    <header>{title}<Button variant="icon" aria-label="Hide structure" title="Hide structure (⌘ \ / Ctrl \)" onClick={hide}><PanelLeftClose size={17}/></Button></header>
    <Arrival of="side" kind="side"><Awaited busy={outline.loading}/>
    <div className="lb-tools">
      <label className="lb-find"><Search size={14}/><input type="search" aria-label="Filter structure" placeholder="Filter" value={text}
        onChange={event=>setText(event.target.value)} onKeyDown={event=>{
          if(event.key==='Escape'&&text){event.stopPropagation();setText('')}
          const first=list.current?.querySelector<HTMLElement>('[role=treeitem]');
          if(!first||event.nativeEvent.isComposing)return;
          if(event.key==='ArrowDown'){event.preventDefault();first.focus()}
          if(event.key==='Enter'&&wanted)first.click();
        }}/></label>
      <Button variant="icon" aria-label="Collapse folders" title="Collapse folders" disabled={!outline.anyOpen} onClick={outline.collapse}><ChevronsDownUp size={15}/></Button>
      {editable&&<Menu label="Add to project" icon={<Plus size={16}/>} commands={[...makers('drawings'),...makers('pages'),
        {name:'Process',icon:<PageIcon kind="flow"/>,run:()=>{void createProcess();onVisit()}},{name:'Skill tree',icon:<PageIcon kind="tree"/>,run:()=>{void createTree();onVisit()}},...makers('lore')].filter(item=>item.name!=='Folder')}/>}</div>
    {view==='Graph'&&filtered(filter)&&<div className="lb-hidden">{filter.rest!=='all'?<Eye size={13}/>:<EyeOff size={13}/>}<span>{narrowed()}</span>
      <Button onClick={()=>setFilter(project,everything)}>Show all</Button></div>}
    <div role="tree" aria-label="Structure" ref={list} className="lb-tree" onKeyDown={navigate}>
      {wanted?nodes.map(show):parts.map(({head,body})=><Fragment key={head.key}>{show(head)}{!!body.length&&<Body name={project+'/'+head.key} rows={body.length}>{body.map(show)}</Body>}</Fragment>)}
      {wanted&&search?.data&&sections.searched&&!nodes.length&&<p role="status">Nothing matches “{wanted}”.</p>}
      {!wanted&&outline.ready&&!outline.folders.length&&!outline.loading&&outline.failed&&<p>The structure is unavailable.</p>}
    </div>
    </Arrival>
    <footer>{tools}</footer>
    {moving&&<MoveDialog title={moving.length===1?'Move '+moving[0].name:'Move '+moving.length+' records'} destinations={destinations(moving)}
      onMove={to=>void move(moving,to)} close={()=>setMoving(undefined)} onCreate={name=>{
        const own=moving[0].type==='folder'?places.find(place=>place.id===moving[0].id):undefined;
        const kind=own?.kind??(moving[0].type==='folder'?undefined:kindOf[moving[0].type]);
        void move(moving,kind&&kind!=='records'?{top:kind,name}:{category:moving[0].type==='record'?moving[0].category:own?.of,name},name)}}/>}
    {dropping&&<Confirmation title="Delete this folder?" action="Delete folder" onCancel={()=>setDropping(undefined)}
      onConfirm={()=>{void placing.remove(dropping);setDropping(undefined)}}><p>Everything in {dropping.name} stays in the project and moves one level up. You can undo it.</p></Confirmation>}
    {removing&&<Confirmation title={removing.page?'Delete this page?':'Delete this entity?'} action={removing.page?'Delete page':'Delete entity'} onCancel={()=>remove(undefined)}
      onConfirm={()=>{
        if(removing.page)void erasePage(removing.page);
        else if(removing.kind)void erasePage({ref:{project,id:removing.id},name:removing.name,mode:removing.kind,page:{kind:removing.kind,id:removing.id}});else void erase(removing.id);
        remove(undefined)}}><p>{removing.page?removing.page.mode==='plan'?'Delete '+removing.name+' and its tasks?':'Delete '+removing.name+'? The records on it stay in the project.':
          removing.kind?'Delete '+removing.name+' and its '+(removing.kind==='flow'?'steps':'skills')+'?':'Delete '+removing.name+' and its outgoing relations?'} You can undo it.</p></Confirmation>}
  </nav>;
}
