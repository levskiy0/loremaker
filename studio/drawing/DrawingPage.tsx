import {useEffect,useMemo,useRef,useState,useSyncExternalStore,type DragEvent,type MouseEvent,type ReactNode} from 'react';
import {flushSync} from 'react-dom';
import {BookOpen,Building2,ChevronLeft,Copy,CornerDownRight,DraftingCompass,Ellipsis,FlipHorizontal2,Layers,Link2,Maximize2,PanelLeft,Map as MapIcon,Plus,Ruler,Settings2,ShieldCheck,SlidersHorizontal,Spline,Swords,Trash2,X} from 'lucide-react';
import * as Popover from '@radix-ui/react-popover';
import {Button,Combobox} from '../kit/Controls';
import {PlainText} from '../entities/PlainText';
import {Switch} from '../kit/Inputs';
import {Menu,type Command} from '../kit/Patterns';
import {TabLine} from '../kit/TabLine';
import {Confirmation,Dialog,TooltipButton} from '../kit/Overlays';
import {ContextMenu,type MenuItem} from '../views/TableTools';
import {dragType} from '../views/Neighborhood';
import {useFaces,useKept,useRequest,useSteady,useWorkspace} from '../entities/data';
import {useOriginal} from '../entities/FileValue';
import {useSchema} from '../schema/controls';
import {newId,usePageActions} from '../pages/data';
import {PageHead} from '../pages/PageHead';
import {Shelf} from '../pages/Shelf';
import {Missing} from '../pages/Board';
import type {DrawingEntry,Page} from '../pages/types';
import type {Header,Ref} from '../host';
import {backwards,boundsOf,bounds,closed,convert,fitted,isAt,marksOf,measure,metres,mirrored,nextMark,moved,spanOf,stretch,touching,type At,type Box,type Drawing,type Patch,type Shape,type Sheet,type SheetKind,type Unit} from './model';
import {sideView} from './section';
import {findIssues,type Issue} from './checks';
import {readExchange,writeExchange} from './exchange';
import {kindNames,looks,lookOf,named,tools,toolsFor,type Tool} from './looks';
import {Canvas,type CanvasHandle,type Hidden,type Pointed,type Told,type Unfinished} from './Canvas';
import {SidePanel} from '../entities/SidePanel';
import {phone} from '../kit/sheet';
import {Resizer,useWidth} from '../kit/Resizer';
import {Floors,levelOf,Outline} from './Outline';
import {CheckPanel,FieldPicker,ShapePanel,SheetPanel} from './panels';
import {sizeKey,useDrawing,useRecordNames,type Change} from './useDrawing';
import './drawing.css';

// The list on the left is a habit of the person, like the width of a panel.
const narrow=typeof matchMedia==='undefined'?undefined:matchMedia(phone);
const onPhone=()=>useSyncExternalStore(change=>{narrow?.addEventListener?.('change',change);return ()=>narrow?.removeEventListener?.('change',change)},()=>!!narrow?.matches);
const recall=(key:string)=>{try{return localStorage.getItem(key)}catch{return null}},remember=(key:string,value:string)=>{try{localStorage.setItem(key,value)}catch{/* Storage can be refused. */}};
type Doc=Header & {body:string};
type Edge={id:string,type:string,target:Ref,weight?:number};
type Start={id:string,name:string,text:string,icon:typeof MapIcon,drawing:Omit<Drawing,'of'>};
export const starts:Start[]=[
  {id:'territory',name:'Territory',text:'Land, roads and places, in metres',icon:MapIcon,drawing:{unit:'m',grid:{step:1},sheets:[{id:'map',name:'Map',kind:'plan'}]}},
  {id:'building',name:'Building',text:'Rooms, walls and floors, seen from above and from the side',icon:Building2,drawing:{unit:'m',grid:{step:.5},sheets:[{id:'floor-1',name:'Floor 1',kind:'plan',level:0,height:3}]}},
  {id:'object',name:'Object',text:'A thing from the front and from the side, in centimetres',icon:Swords,drawing:{unit:'cm',grid:{step:1},sheets:[{id:'front',name:'Front',kind:'view'},{id:'side',name:'Side',kind:'view'}]}},
  {id:'empty',name:'Empty sheet',text:'One sheet in metres. Everything can be set later',icon:DraftingCompass,drawing:{unit:'m',grid:{step:1},sheets:[{id:'sheet',name:'Sheet',kind:'plan'}]}}
];
export function useStart(){
  const {create}=usePageActions(),{project}=useSchema();
  return (start:Start,of?:{id:string,name?:string,category?:string})=>create('drawing',{drawing:{...start.drawing,...of&&{of:{project,id:of.id},...start.id!=='object'&&of.category&&{category:of.category}},shapes:[]}},of?.name??(start.id==='territory'?'World':start.name));
}

// Which drawing it is about: the one that was asked for, that of a record, or the world.
export function DrawingPage({page}:{page:Page}){
  const {project}=useSchema(),asked=page.id??page.of;
  const read=useRequest({type:'drawings',...asked&&{ref:{project,id:asked}}}),found=useKept(read?.data,project+'/'+asked,read?.error);
  if(!found)return read?.error&&!/PENDING|BUSY|STALE/.test(read.error)?<Missing kind="drawing"/>:<div className="ls-empty" aria-busy="true"/>;
  // Nobody asked for one: several are offered together, a single one opens at once.
  if(!asked&&found.items.length>1)return <AllDrawings/>;
  const id=page.id??found.drawing?.id;
  if(!id)return <Beginning key={page.of??''} of={page.of}/>;
  return <Editor key={id} id={id} path={found.path} items={found.items} focus={page.focus??(page.of&&!found.own?found.focus?.id:undefined)} first={page.sheet} bare={page.of&&!found.own?page.of:undefined}/>;
}
function AllDrawings(){
  const {onDrawn}=useWorkspace();
  useEffect(()=>onDrawn(undefined),[]);
  return <Shelf id="section/drawings"/>;
}
function Choices({of}:{of?:{id:string,name?:string,category?:string}}){
  const start=useStart();
  return <ul className="lo-grid dw-starts">{starts.map(item=><li key={item.id}><button type="button" className="lo-card" onClick={()=>void start(item,of)}><span className="lo-icon"><item.icon size={18}/></span><strong>{item.name}</strong><span className="lo-text">{item.text}</span></button></li>)}</ul>;
}
function useRecord(id?:string){
  const {project}=useSchema(),read=useRequest(id?{type:'page',ids:[id]}:undefined),item=useKept(read?.data,project+'/'+id,read?.error)?.items[0];
  return id&&item?{id,name:item.name,category:item.category}:undefined;
}
function Beginning({of}:{of?:string}){
  const editable=useSteady(useSchema().editable),record=useRecord(of);
  if(of&&!record)return <div className="ls-empty" aria-busy="true"/>;
  return <div className="lp-page dw-begin"><h1>{record?'Draw '+(record.name??'it'):'Draw the world'}</h1>
    <p>{record?'This record has no drawing yet, and it is not marked on any other.':'A map ties places together. Any other record can have a drawing too: a castle, a ship, a sword.'}</p>
    {editable?<Choices of={record}/>:<p>You can only read this project.</p>}</div>;
}

function Editor({id,path,items,focus,first,bare}:{id:string,path:DrawingEntry[],items:DrawingEntry[],focus?:string,first?:string,bare?:string}){
  const {client,openPage,onSelect,selection,notice,onDrawn}=useWorkspace(),{project,editable:now}=useSchema(),editable=useSteady(now);
  const {sheet:page,missing,drawing,save,sizes}=useDrawing(id),{unit}=drawing,all=drawing.shapes??[],sheets=drawing.sheets??[];
  const [asked,openSheet]=useState(first),current=sheets.find(sheet=>sheet.id===asked)??sheets[0]??{id:'',kind:'plan' as const};
  const [tool,setTool]=useState<Tool>('select'),[picked,setPicked]=useState<Set<string>>(new Set()),[bending,bend]=useState(false);
  const [panel,setPanel]=useState<'shape'|'sheet'|'check'|'list'>(),[naming,name]=useState<string>(),[roads,askRoad]=useState<{shape:string,from:Ref,to:Ref}>();
  const [menu,setMenu]=useState<{at:{x:number,y:number},items:MenuItem[]}>(),[hidden,hide]=useState<Hidden>(new Set()),[printing,print]=useState(false),[starting,start]=useState<string>(),[tying,tie]=useState<Shape>();
  const [removing,remove]=useState<string[]>(),[dropping,dropSheet]=useState<string>(),[line,setLine]=useState<{kind:SheetKind,replace?:string}>({kind:'section'}),[stamp,setStamp]=useState<Partial<Record<Tool,Partial<Shape>>>>({});
  useEffect(()=>onDrawn({id,...drawing.of?.project===project&&{of:drawing.of.id}}),[id,drawing.of?.id]);
  const small=onPhone(),[outlined,outline]=useState(()=>recall('lore.parts')!=='closed'),parted=useWidth('outline'),column=useRef<HTMLElement>(null);
  const [besides,setBeside]=useState<string>(),besideOf=current.kind==='plan'&&!small?sheets.find(sheet=>sheet.id===besides&&sheet.line):undefined;
  const marks=useMemo(()=>marksOf(sheets),[sheets]);
  const canvas=useRef<CanvasHandle>(null),upload=useRef<HTMLInputElement>(null);
  const names=useRecordNames(all),grid={step:drawing.grid?.step??1,snap:drawing.grid?.snap!==false};
  const picture=useOriginal(current.base?.asset,!!current.base)?.url;
  const own=useMemo(()=>new Map(items.flatMap(item=>item.of?.project===project&&item.ref.id!==id?[[item.of.id,item.ref.id] as const]:[])),[items,project,id]);
  const shapes=useMemo(()=>all.filter(shape=>shape.sheets?shape.sheets.includes(current.id):shape.sheet===undefined?current.kind==='plan':shape.sheet===current.id),[all,current.id,current.kind]);
  const parts=useMemo(()=>sideView(fitted(all,unit),current,sheets,unit),[drawing,current]);
  const {faces}=useFaces([...new Set(shapes.flatMap(shape=>shape.ref?.project===project?[shape.ref.id]:[]))].slice(0,200)),tints=JSON.stringify([...faces].map(([id,face])=>[id,face.color]));
  const nameOf=useMemo(()=>(shape:Shape)=>shape.ref&&names.get(shape.ref.id)||shape.name,[names]);
  const colorOf=useMemo(()=>{const known=new Map<string,string|undefined>(JSON.parse(tints));return (shape:Shape)=>shape.type==='place'&&shape.ref?known.get(shape.ref.id):undefined},[tints]);
  const numbers=useMemo(()=>new Map(shapes.filter(shape=>shape.type==='place'&&shape.look==='number').map((shape,i)=>[shape.id,i+1])),[shapes]);
  const value=(field:NonNullable<Shape['field']>)=>{const size=sizes.get(sizeKey(field));return size?.value===undefined?undefined:convert(size.value,size.unit??unit,unit)};
  const issues=useMemo(()=>panel==='check'?findIssues(drawing,value,shape=>nameOf(shape)??named(shape)):all.some(shape=>shape.field)?findIssues({...drawing,sheets:[]},value):[],[panel,drawing,sizes,nameOf]);
  const trouble=useMemo(()=>new Set(issues.flatMap(issue=>issue.shapes)),[issues]);
  const chosen=shapes.filter(shape=>picked.has(shape.id)),one=chosen.length===1?chosen[0]:undefined;
  const levels=useMemo(()=>current.line?sheets.filter(sheet=>sheet.kind==='plan').map(sheet=>({name:levelOf(sheet,unit),y:-(sheet.level??0)})):[],[current,sheets]);
  const views=current.kind==='plan'?sheets.filter(sheet=>sheet.line):[];
  const opens=(shape:Shape)=>!!shape.ref&&own.has(shape.ref.id);

  // The record that is open beside the drawing and the shape on it are one choice.
  const mine=useRef(selection);
  function pick(ids:string[],add=false,open=true){
    const next=new Set(add?[...picked].filter(id=>!ids.includes(id)).concat(ids.filter(id=>!picked.has(id))):ids);
    setPicked(next);bend(false);name(undefined);
    const shape=next.size===1?all.find(item=>next.has(item.id)):undefined,record=shape?.ref?.project===project?shape.ref.id:undefined;
    if(panel==='check'||!open)return;
    mine.current=record;
    if(record){setPanel(undefined);if(record!==selection)onSelect(record)}
    else{if(selection)onSelect();setPanel(old=>old==='shape'&&shape?old:undefined)}
  }
  function seek(shape?:Shape){
    if(!shape)return;
    if(shape.sheet&&shape.sheet!==current.id)openSheet(shape.sheet);
    setPicked(new Set([shape.id]));
    requestAnimationFrame(()=>requestAnimationFrame(()=>canvas.current?.reveal([shape.id])));
  }
  const ready=!!page;
  useEffect(()=>{if(ready&&focus)seek(all.find(shape=>shape.ref?.id===focus))},[ready,focus]);
  useEffect(()=>{
    if(!ready||selection===mine.current)return;
    mine.current=selection;
    if(selection){setPanel(undefined);const shape=all.find(shape=>shape.ref?.id===selection);if(shape)seek(shape);else setPicked(new Set())}
  },[selection,ready]);
  const stray=selection&&!all.some(shape=>shape.ref?.id===selection)&&selection!==drawing.of?.id?selection:undefined,visitor=useRecord(stray??(bare===selection?bare:undefined));
  // A way that is being drawn goes on over the stairs.
  const begun=useRef<Unfinished>(undefined);
  useEffect(()=>{begun.current=undefined},[current.id]);
  function visit(sheet:string){
    const draft=canvas.current?.draft();
    begun.current=undefined;
    if(tool==='route'&&draft?.points.length&&sheets.find(item=>item.id===sheet)?.kind==='plan'){begun.current=draft;openSheet(sheet);return}
    openSheet(sheet);setPicked(new Set());setTool('select');if(panel==='shape')setPanel(undefined)}
  // A view from the side opens below its plan, so both are seen at once.
  function look(sheet:string,whole=false){
    if(small||whole){setBeside(undefined);visit(sheet);return}
    if(current.kind!=='plan'){const plan=sheets.find(item=>item.kind==='plan');if(plan)visit(plan.id)}
    setBeside(sheet);if(panel==='shape')setPanel(undefined);
  }
  useEffect(()=>{const frame=requestAnimationFrame(()=>canvas.current?.fit());return ()=>cancelAnimationFrame(frame)},[besideOf?.id]);

  function draw(kind:Exclude<Tool,'select'>,geometry:Partial<Shape>,held:(string|undefined)[]){
    if(kind==='view'){
      const old=sheets.find(sheet=>sheet.id===line.replace),count=nextMark(marks.values());
      const next:Sheet=old?{...old,line:geometry.points}:{id:newId('sheet'),name:kindNames[line.kind]+' '+count,kind:line.kind,line:geometry.points};
      void save({sheets:old?sheets.map(sheet=>sheet===old?next:sheet):[...sheets,next]});
      // The view takes a part of the page, so the plan is fitted to what is left.
      canvas.current?.camera.set({touched:false});
      setTool('select');look(next.id);return;
    }
    const usual=stamp[kind]??{},shape:Shape={id:newId(kind),type:kind,...!geometry.sheets&&{sheet:current.id},...usual,...geometry};
    if(kind==='item'&&!shape.size)shape.size=[metres(unit==='cm'||unit==='mm'?.1:1,unit),metres(unit==='cm'||unit==='mm'?.1:1,unit)];
    if(kind==='item'||kind==='door'||kind==='lift')setStamp({...stamp,[kind]:{...usual,...shape.size&&{size:shape.size},...shape.width&&{width:shape.width},...shape.high&&{high:shape.high},...shape.look&&{look:shape.look},...kind!=='door'&&shape.turn&&{turn:shape.turn}}});
    // The next wall is as thick as the last one.
    if(kind==='wall'&&!shape.width){const width=all.findLast(other=>other.type==='wall')?.width;if(width)shape.width=width}
    if(kind==='text')shape.text='Text';
    const ends=held.map(at=>all.find(other=>other.id===at)?.ref),[from,to]=ends;
    void save({put:[shape]});
    if(kind==='line'&&from&&to&&from.id!==to.id)joinRoad(shape,from,to);
    const again=['wall','door','item','lift','line','route'].includes(kind);
    if(!again)setTool('select');
    setPicked(new Set([shape.id]));mine.current=undefined;if(selection)onSelect();
    setPanel(undefined);
    if(['place','area','room','text'].includes(kind)&&current.kind==='plan'||kind==='text')name(shape.id);
  }
  // A road between two records is also a relation between them.
  function joinRoad(shape:Shape,from:Ref,to:Ref,type=drawing.relation){
    if(!type){askRoad({shape:shape.id,from,to});return}
    const edge=newId('edge');
    void save({put:[{...shape,link:{from,to,edge}}],...type!==drawing.relation&&{set:{relation:type}}},{records:[{id:from.id,change:doc=>({...doc,relations:[...doc.relations as Edge[]??[],{id:edge,type,target:to,weight:5}]})}]});
  }
  const unlinked=(gone:Shape[]):Change[]=>gone.flatMap(shape=>shape.link?.from.project===project?[{id:shape.link.from.id,change:(doc:Doc)=>({...doc,relations:(doc.relations as Edge[]??[]).filter(edge=>edge.id!==shape.link!.edge)})}]:[]);
  function erase(ids=[...picked],relations?:boolean){
    const gone=all.filter(shape=>ids.includes(shape.id));
    if(!gone.length)return;
    if(relations===undefined&&gone.some(shape=>shape.link)){remove(ids);return}
    remove(undefined);pick([]);setPanel(undefined);
    void save({drop:ids},{records:relations?unlinked(gone):[]});
  }
  function copy(change:(shape:Shape)=>Shape=shape=>moved(shape,grid.step*2,grid.step*2)){
    const next=chosen.map(shape=>{const {link,field,...rest}=change(shape);return {...rest,id:newId(shape.type)} as Shape});
    if(next.length){void save({put:next});setPicked(new Set(next.map(shape=>shape.id)))}
  }
  const extent=():Box=>bounds(chosen.flatMap(shape=>{const {x,y,width,height}=boundsOf(shape,unit);return [[x,y],[x+width,y+height]] as At[]}));
  function mirror(axis:'x'|'y',keep:boolean){
    const box=extent(),at=keep?axis==='x'?box.x+box.width:box.y+box.height:axis==='x'?box.x+box.width/2:box.y+box.height/2;
    if(keep)copy(shape=>mirrored(shape,at,axis));else void save({put:chosen.map(shape=>mirrored(shape,at,axis))});
  }
  const set=(patch:Partial<Shape>)=>void save({put:chosen.map(shape=>({...shape,...patch}))});
  function enter(shape:Shape){
    if(shape.type==='lift'&&shape.to&&!isAt(shape.to)){visit(shape.to.sheet);return}
    if(!shape.ref){if(editable){if(shape.type==='dimension')setPanel('shape');else name(shape.id)}return}
    const inner=own.get(shape.ref.id);
    if(inner)openPage({kind:'drawing',id:inner});else if(editable)start(shape.ref.id);
  }
  const commands=():Command[]=>[
    ...one?.ref?[{name:own.has(one.ref.id)?'Go inside':'Draw it from the inside',icon:<CornerDownRight size={15}/>,run:()=>enter(one)}]:[],
    ...one&&!one.ref&&one.type!=='dimension'?[{name:one.type==='text'?'Edit text':'Name',run:()=>name(one.id)}]:[],
    {name:'Duplicate',hint:'⌘D',icon:<Copy size={15}/>,run:()=>copy()},
    {name:'Mirror',icon:<FlipHorizontal2 size={15}/>,items:[{name:'Left to right',run:()=>mirror('x',false)},{name:'Top to bottom',run:()=>mirror('y',false)},{name:'Mirrored copy to the right',run:()=>mirror('x',true)},{name:'Mirrored copy below',run:()=>mirror('y',true)}]},
    ...one?.type==='wall'?[{name:'All walls this thick',run:()=>void save({put:all.filter(shape=>shape.type==='wall').map(({width:_,...shape})=>({...shape,...one.width&&{width:one.width}}))})}]:[],
    {name:'Bring to front',run:()=>void save({front:[...picked]})},{name:'Send to back',run:()=>void save({back:[...picked]})},
    {name:'Shape settings',icon:<Settings2 size={15}/>,run:()=>{mine.current=undefined;if(selection)onSelect();setPanel('shape')}},
    {name:'Delete',icon:<Trash2 size={15}/>,run:()=>erase()}];
  const flat=(list:Command[]):MenuItem[]=>list.flatMap(item=>'items' in item?flat(item.items):[{label:item.name,run:item.run}]);
  const latest=useRef(commands);latest.current=commands;
  function openMenu(shape:Shape|undefined,at:{x:number,y:number}){
    if(shape&&!picked.has(shape.id))pick([shape.id],false,false);
    const {left,top}={left:at.x,top:at.y};
    // The choice made just now is what the menu is about.
    requestAnimationFrame(()=>setMenu({at:{x:left,y:top},items:shape?editable?[...closed(shape)?[{label:'Add a place here',run:()=>draw('place',{at:canvas.current!.snapped({clientX:left,clientY:top})},[])}]:[],...flat(latest.current())]:shape.ref?[{label:'Go inside',run:()=>enter(shape)}]:[]:[
      ...editable?[{label:'Add a place here',run:()=>draw('place',{at:canvas.current!.snapped({clientX:left,clientY:top})},[])},{label:'Settings of the drawing',run:()=>setPanel('sheet')}]:[],{label:'Check the plan',run:()=>setPanel('check')}]}));
  }
  // Only what has walls or heights is worth a look from the side.
  const built=sheets.some(sheet=>sheet.height)||all.some(shape=>shape.type==='room'||shape.type==='wall'),{main,more}=toolsFor(current.kind,built);
  function choose(next:Tool){setTool(next);if(next!=='select'){setPicked(new Set());name(undefined);if(next!=='view')setLine({kind:'section'})}}
  const keys=useRef<(event:KeyboardEvent)=>void>(undefined);
  keys.current=event=>{
    // A line that is being drawn takes the keys first.
    if(event.defaultPrevented||canvas.current?.busy()||(event.target as Element).closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),dialog,.lk-menu,[role=dialog],[role=tree]')||document.querySelector('dialog[open]:not(.lj-large)'))return;
    const mod=event.metaKey||event.ctrlKey,arrow={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if(event.key==='Escape'&&(tool!=='select'||naming)){setTool('select');name(undefined)}
    else if(event.key==='Escape'&&picked.size&&!selection)pick([]);
    else if(!editable||event.altKey)return;
    else if((event.key==='Delete'||event.key==='Backspace')&&picked.size)erase();
    else if(mod&&event.code==='KeyD'&&picked.size)copy();
    else if(mod&&event.code==='KeyA'&&!(event.target as Element).closest?.('aside'))setPicked(new Set(shapes.map(shape=>shape.id)));
    else if(arrow&&picked.size&&!(event.target as Element).closest?.('aside,nav,button')){const by=grid.step*(event.shiftKey?10:1);void save({put:chosen.map(shape=>moved(shape,arrow[0]*by,arrow[1]*by))})}
    else if(!mod&&event.code.startsWith('Key')){
      const next=([['select',tools.select],...[...main,...more].map(id=>[id,tools[id]])] as [Tool,typeof tools.select][]).find(([,item])=>item.key===event.code.slice(3).toLowerCase());
      if(!next)return;
      choose(next[0]);
    }else return;
    event.preventDefault();event.stopImmediatePropagation();
  };
  useEffect(()=>{const key=(event:KeyboardEvent)=>keys.current!(event);window.addEventListener('keydown',key,true);return ()=>window.removeEventListener('keydown',key,true)},[]);

  if(missing)return <Missing/>;
  if(!page)return <div className="ls-empty" aria-busy="true"/>;
  const title=page.name??'Drawing';
  function put(record:string,at=canvas.current!.centre()){
    const free=shapes.find(shape=>(shape.type==='room'||shape.look==='building')&&!shape.ref&&!shape.name&&touching(boundsOf(shape,unit),{x:at[0],y:at[1],width:0,height:0}));
    const shape:Shape=free?{...free,ref:{project,id:record}}:{id:newId('place'),type:'place',sheet:current.id,at,ref:{project,id:record}};
    void save({put:[shape]});setPicked(new Set([shape.id]));mine.current=record;if(record!==selection)onSelect(record);
  }
  function addFloor(copyOf?:Sheet){
    const plans=sheets.filter(sheet=>sheet.kind==='plan'),last=plans.reduce<Sheet|undefined>((best,sheet)=>!best||(sheet.level??0)>=(best.level??0)?sheet:best,undefined),high=last?.height??metres(3,unit);
    const next:Sheet={id:newId('floor'),name:'Floor '+(plans.length+1),kind:'plan',level:(last?.level??0)+high,height:high};
    void save({sheets:[...sheets,next],...copyOf&&{put:all.filter(shape=>shape.sheet===copyOf.id&&['room','wall','lift','door'].includes(shape.type)).map(({ref,link,field,...shape})=>({...shape,id:newId(shape.type),sheet:next.id}))}});
    visit(next.id);
  }
  function addView(){const next:Sheet={id:newId('view'),name:'View '+(sheets.filter(sheet=>sheet.kind==='view').length+1),kind:'view'};void save({sheets:[...sheets,next]});visit(next.id)}
  function side(kind:SheetKind,replace?:string){
    const plan=current.kind==='plan'?current:sheets.find(sheet=>sheet.kind==='plan');
    if(!plan)return;
    openSheet(plan.id);setPanel(undefined);setPicked(new Set());
    // The tool begins on the plan, so it waits until that sheet is there.
    requestAnimationFrame(()=>{setLine({kind,replace});setTool('view')});
  }
  const changed=(sheet:Sheet,patch:Partial<Sheet>)=>void save({sheets:sheets.map(item=>item.id===sheet.id?{...item,...patch}:item)});
  // What a list row or a line offers on a right click.
  function sheetMenu(event:MouseEvent,sheet:Sheet){
    const items:MenuItem[]=[{label:'Open',run:()=>{setBeside(undefined);visit(sheet.id)}},...sheet.line&&!small?[{label:'Show beside the plan',run:()=>look(sheet.id)}]:[],
      ...editable?[...sheet.line?[{label:'Look from the other side',run:()=>changed(sheet,{line:backwards(sheet.line!)})},{label:'Draw its line again',run:()=>side(sheet.kind,sheet.id)}]:[],
        ...sheet.kind==='plan'?[{label:'Add a floor with the same walls',run:()=>addFloor(sheet)}]:[],{label:'Settings',run:()=>{setBeside(undefined);visit(sheet.id);if(selection)onSelect();mine.current=undefined;setPanel('sheet')}},
        ...sheets.length>1?[{label:'Delete',run:()=>dropSheet(sheet.id)}]:[]]:[]];
    setMenu({at:{x:event.clientX,y:event.clientY},items});
  }
  const floorName=(shape:Shape)=>shape.type==='lift'&&shape.to&&!isAt(shape.to)?sheets.find(sheet=>sheet.id===(shape.to as {sheet:string}).sheet)?.name??'the other floor':undefined;
  const leads=(shape:Shape)=>opens(shape)?'Go inside '+(nameOf(shape)??'it'):floorName(shape)?'Go to '+floorName(shape):undefined;
  function tell({shape,part,view}:Pointed):Told|undefined{
    if(view)return {name:view.name??kindNames[view.kind],kind:'Side view '+(marks.get(view.id)??''),act:besideOf?.id===view.id?'Drag it, or double-click to open it alone':'Click to see it'};
    if(part){const own=all.find(item=>item.id===part.shape);return {name:own&&nameOf(own)||part.name||(own?named(own):tools[part.kind].name),act:'Click to find it on the plan'}}
    if(!shape||shape.type==='text')return;
    const own=nameOf(shape),to=leads(shape);
    return {name:own??named(shape),...own&&{kind:named(shape)},...to&&{act:'Double-click: '+to[0].toLowerCase()+to.slice(1)}};
  }
  const keep=(text:string,type:string,ending:string)=>{const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([text],{type}));link.download=title.replace(/[^\p{L}\p{N} _-]+/gu,'').trim()+ending;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000)};
  function picturing(){
    flushSync(()=>{print(true);setPicked(new Set())});
    const node=canvas.current?.svg();
    if(node)keep(drawnAs(node,[...shapes.map(shape=>boundsOf(shape,unit)),...parts],unit),'image/svg+xml',' - '+(current.name??'sheet')+'.svg');
    print(false);
  }
  async function load(file?:File){
    if(!file)return;
    try{
      const read=readExchange(await file.text(),unit),known=new Set(read.sheets.map(sheet=>sheet.id));
      const merged=[...sheets.map(sheet=>read.sheets.find(item=>item.id===sheet.id)??sheet),...read.sheets.filter(sheet=>!sheets.some(item=>item.id===sheet.id))];
      if(await save({sheets:merged,put:read.shapes}))notice(read.shapes.length+' shapes read'+(known.size?', '+known.size+' sheets':''));
    }catch(error){notice('Not read. '+(error as Error).message)}
  }
  const sideCommands:Command[]=[{name:'Cut through',run:()=>side('section')},{name:'From outside',run:()=>side('facade')},{name:'Along a wall',run:()=>side('wall')}];
  const plans=sheets.filter(sheet=>sheet.kind==='plan').length,visitorOwn=visitor&&own.get(visitor.id);
  const bar=chosen.length&&editable?<><>{one&&looks[one.type]&&<Menu label="Look" text={looks[one.type]!.find(([id])=>id===lookOf(one.type,one.look))?.[1]??'Look'} icon={<Layers size={14}/>} commands={looks[one.type]!.map(([look,name])=>({name,run:()=>set({look})}))}/>}
      {one?.ref&&<Button title={opens(one)?'Open its drawing':'Create its drawing'} onClick={()=>enter(one)}><CornerDownRight size={15}/>{opens(one)?'Go inside':'Draw inside'}</Button>}
      {one&&floorName(one)&&<Button onClick={()=>enter(one)}><CornerDownRight size={15}/>{leads(one)}</Button>}
      {one?.points&&<Button variant="icon" aria-label="Bend" title="Bend: drag the middle of a side into an arc" aria-pressed={bending} onClick={()=>bend(!bending)}><Spline size={15}/></Button>}
      {one?.type==='dimension'&&one.field&&trouble.has(one.id)&&value(one.field)!==undefined&&<Button onClick={()=>{const next=stretch(all,one,value(one.field!)!,current.kind==='view');if(next.length)void save({put:next})}}><Ruler size={14}/>Fit to {value(one.field)} {unit}</Button>}
      {one?.type==='dimension'&&!one.field&&<Button onClick={()=>tie(one)}><Link2 size={14}/>Link a property</Button>}
      {!one&&<span className="dw-many">{chosen.length} shapes</span>}</>
    <Button variant="icon" aria-label="Shape settings" title="Shape settings" aria-pressed={panel==='shape'} disabled={!one} onClick={()=>{if(panel==='shape'){setPanel(undefined);return}mine.current=undefined;if(selection)onSelect();setPanel('shape')}}><Settings2 size={15}/></Button>
    <Menu label="More for the shape" icon={<Ellipsis size={15}/>} commands={commands().filter(item=>item.name!=='Shape settings'&&item.name!=='Delete')}/>
    <Button variant="icon" aria-label="Delete" title="Delete" onClick={()=>erase()}><Trash2 size={15}/></Button></>:undefined;
  const calling=naming?shapes.find(shape=>shape.id===naming):undefined;
  const receive=editable?{onDragOver:(event:DragEvent)=>{if(event.dataTransfer.types.includes(dragType)){event.preventDefault();event.dataTransfer.dropEffect='copy'}},
    onDrop:(event:DragEvent)=>{const record=event.dataTransfer.getData(dragType);if(record){event.preventDefault();put(record,canvas.current!.snapped(event))}}}:{};
  const settings=()=>{if(selection)onSelect();mine.current=undefined;setPanel(panel==='sheet'?undefined:'sheet')};
  const nearby=besideOf?sideView(fitted(all,unit),besideOf,sheets,unit):[],floorsHere=sheets.filter(sheet=>sheet.kind==='plan').map(sheet=>({name:levelOf(sheet,unit),y:-(sheet.level??0)}));
  const contents=<Outline key={id} sheets={sheets} shapes={shapes} all={all} current={current} beside={besideOf?.id} unit={unit} marks={marks} editable={editable} selected={picked} numbers={numbers} nameOf={nameOf} leads={leads}
    open={sheet=>{if(sheets.find(item=>item.id===sheet)?.kind!=='plan')setBeside(undefined);visit(sheet)}} aside={small?undefined:sheet=>{if(besideOf?.id===sheet)setBeside(undefined);else look(sheet)}}
    pick={(shape,add)=>{if(shape.sheet&&shape.sheet!==current.id)seek(shape);else{pick([shape.id],add,!small);canvas.current?.reveal([shape.id])}}} enter={enter} point={at=>canvas.current?.point(at)}
    rename={(sheet,name)=>changed(sheet,{name})} menu={(event,{sheet,shape})=>{if(sheet)sheetMenu(event,sheet);else if(shape)openMenu(shape,{x:event.clientX,y:event.clientY})}}
    addFloor={editable&&<Menu label="Add a floor" icon={<Plus size={14}/>} commands={[{name:plans?'Floor':'Plan',run:()=>addFloor()},...current.kind==='plan'?[{name:'Floor with the same walls',run:()=>addFloor(current)}]:[]]}/>}
    addView={editable&&(built||!plans)&&<Menu label="Add a view" icon={<Plus size={14}/>} commands={[...plans?sideCommands:[],{name:'Blank sheet',run:addView},...plans?[]:[{name:'Plan',run:()=>addFloor()}]]}/>}/>;
  return <div className="lp-canvas dw-page" {...receive}>
    {outlined&&!small&&<aside className="dw-outline lk-kit" aria-label="Parts of the drawing" ref={column} style={parted.style}>{contents}<Resizer target={column} {...parted}/></aside>}
    <div className="dw-stage"><div className="dw-main">
    <Canvas key={current.id} name={title+', '+(current.name??kindNames[current.kind])} scene={project+'/'+id+'/'+current.id} handle={canvas} begun={begun.current} sheet={current} shapes={shapes} parts={parts} levels={levels} views={views} unit={unit} grid={grid} hidden={hidden} picture={picture}
      tool={tool} bending={bending} editable={editable} all={printing} selected={picked} trouble={trouble} nameOf={nameOf} colorOf={colorOf} opens={opens} numbers={numbers}
      marks={marks} active={besideOf?.id} two={line.kind!=='wall'} tell={tell} onLine={(id,points)=>{const sheet=sheets.find(item=>item.id===id);if(sheet)changed(sheet,{line:points})}}
      onPick={pick} onOpen={enter} onMenu={openMenu} onView={look} onDraw={draw} onChange={next=>void save({put:next})}
      onPart={part=>{const shape=all.find(shape=>shape.id===part.shape);if(!shape)return;visit(part.sheet);setPicked(new Set([shape.id]));requestAnimationFrame(()=>requestAnimationFrame(()=>canvas.current?.reveal([shape.id])))}}
      bar={calling?<Naming key={calling.id} shape={calling} value={nameOf(calling)} category={drawing.category} close={()=>name(undefined)}
        rename={text=>{name(undefined);void save({put:[calling.type==='text'?{...calling,text}:{...calling,name:text}]})}}
        link={record=>{name(undefined);const {name:_,...rest}=calling;void save({put:[{...rest,ref:{project,id:record}}]});mine.current=record;onSelect(record)}}
        create={(text,category)=>{name(undefined);const record=newId('ent'),{name:_,...rest}=calling;
          void save({put:[{...rest,ref:{project,id:record}}],...category!==drawing.category&&{set:{category}}},{create:[{lore:2,kind:'entity',id:record,name:text,category,body:''} as Doc]})}}/>:bar}
      barAt={calling?boundsOf(calling,unit):chosen.length?extent():undefined}>
      {editable&&<div className="la-rail" role="toolbar" aria-label="Drawing tools">
        <TooltipButton label={'Select (V)'} aria-pressed={tool==='select'} onClick={()=>choose('select')}><tools.select.icon size={18}/></TooltipButton>
        {main.map(id=>{const {name,icon:Icon,key}=tools[id];return <TooltipButton key={id} label={name+' ('+key?.toUpperCase()+')'} aria-pressed={tool===id} onClick={()=>choose(tool===id?'select':id)}><Icon size={18}/></TooltipButton>})}
        {more.includes(tool)&&(()=>{const {name,icon:Icon}=tools[tool];return <TooltipButton label={name} aria-pressed onClick={()=>choose('select')}><Icon size={18}/></TooltipButton>})()}
        <i/>
        {!!more.length&&<Menu label="More tools" icon={<Plus size={18}/>} commands={more.map(id=>{const {name,icon:Icon,key}=tools[id];return {name,icon:<Icon size={15}/>,hint:key?.toUpperCase(),run:()=>choose(id)}})}/>}
      </div>}
      {tool!=='select'&&<div className="dw-hint" role="status">{tool==='view'?<><b>{kindNames[line.kind]}</b>{line.kind==='wall'?'Click along the wall. Enter finishes':'Click two points. You see what lies to the left of the line'}</>:<><b>{tools[tool].name}</b>{tools[tool].hint}</>}<Button onClick={()=>choose('select')}>Done</Button></div>}
      {!all.length&&!parts.length&&tool==='select'&&!current.base&&!printing&&<div className="lp-note"><h2>An empty sheet</h2><p>{editable?'Choose a tool on the left, or drag records here from the structure.':'Nothing is drawn here yet.'}</p></div>}
    </Canvas>
    <PageHead id={id} name={title} mode="drawing" floating onName={settings} before={path.length>1&&<nav className="dw-path" aria-label="Where it lies">{path.slice(0,-1).map(entry=><span key={entry.ref.id}><Button aria-label={entry.name??'Drawing'} onClick={()=>openPage({kind:'drawing',id:entry.ref.id,focus:path[path.indexOf(entry)+1]?.of?.id})}><ChevronLeft size={16}/><span>{entry.name??'Drawing'}</span></Button><i>/</i></span>)}</nav>}>
      <Button variant="icon" aria-label="Parts of the drawing" title="Floors, views and shapes" aria-pressed={small?panel==='list':outlined} onClick={()=>{if(!small){outline(!outlined);remember('lore.parts',outlined?'closed':'open');return}if(selection)onSelect();mine.current=undefined;setPanel(panel==='list'?undefined:'list')}}><PanelLeft size={15}/></Button>
      <Button variant="icon" aria-label="Check the plan" title="Check the plan" aria-pressed={panel==='check'} onClick={()=>{if(selection)onSelect();mine.current=undefined;setPanel(panel==='check'?undefined:'check')}}><ShieldCheck size={15}/></Button>
      <Popover.Root><Popover.Trigger asChild><Button variant="icon" aria-label="What is shown" title="What is shown"><SlidersHorizontal size={15}/></Button></Popover.Trigger>
        <Popover.Portal><Popover.Content sideOffset={8} collisionPadding={8} className="lk-kit lk-menu la-fly la-look"><strong>Show</strong>
          {([['names','Names'],['sizes','Sizes'],['things','Things and stairs'],['views','Lines of side views'],['picture','Picture below'],['grid','Grid']] as const).map(([key,label])=><Switch key={key} label={label} checked={!hidden.has(key)} onChange={on=>hide(old=>{const next=new Set(old);if(on)next.delete(key);else next.add(key);return next})}/>)}</Popover.Content></Popover.Portal></Popover.Root>
      <Button variant="icon" aria-label="Settings of the drawing" title="Settings of the drawing" aria-pressed={panel==='sheet'} onClick={settings}><Settings2 size={15}/></Button>
      <Menu label="More for the drawing" icon={<Ellipsis size={15}/>} commands={[...drawing.of?[{name:'Open the article',icon:<BookOpen size={15}/>,run:()=>onSelect(drawing.of!.id,'Wiki')}]:[],
        {name:'Save this sheet as a picture',run:picturing},{name:'Export for a game',run:()=>keep(writeExchange({...drawing,shapes:all.map(shape=>{const text=nameOf(shape);return text?{...shape,name:text}:shape})},title),'application/json','.json')},
        ...editable?[{name:'Read a file from a game',run:()=>upload.current?.click()}]:[]]}/>
    </PageHead>
    <input ref={upload} type="file" accept=".json,application/json" hidden aria-label="Drawing file" onChange={event=>{void load(event.target.files?.[0]);event.target.value=''}}/>
    <div className="dw-sheets"><TabLine snug label="Sheets" active={current.id} onOpen={visit} tabs={sheets.map(sheet=>({id:sheet.id,name:sheet.name??kindNames[sheet.kind],label:sheet.name??kindNames[sheet.kind]}))}/>
      {editable&&<Menu label="Add a sheet" icon={<Plus size={15}/>} commands={[...plans?sideCommands:[],
        {name:plans?'Floor':'Plan',run:()=>addFloor()},...current.kind==='plan'?[{name:'Floor with the same walls',run:()=>addFloor(current)}]:[],{name:'Blank sheet',run:addView}]}/>}</div>
    {current.kind==='plan'&&!small&&<Floors sheets={sheets} current={current.id} unit={unit} open={visit}/>}
    {visitor&&tool==='select'&&<div className="dw-hint" role="status"><b>{visitor.name??'Untitled'}</b>{bare&&!stray?'has no drawing of its own.':'is not on this drawing.'}
      {visitorOwn&&<Button onClick={()=>openPage({kind:'drawing',id:visitorOwn})}>Open its drawing</Button>}
      {editable&&!visitorOwn&&<Button onClick={()=>start(visitor.id)}>Draw it</Button>}{editable&&stray&&<Button onClick={()=>put(visitor.id)}>Put it here</Button>}</div>}
    </div>{besideOf&&<Beside key={besideOf.id} name={besideOf.name??kindNames[besideOf.kind]} mark={marks.get(besideOf.id)??''} whole={()=>look(besideOf.id,true)} close={()=>setBeside(undefined)}>
      <Canvas name={title+', '+(besideOf.name??kindNames[besideOf.kind])} scene={project+'/'+id+'/'+besideOf.id+'/beside'} handle={null} beside sheet={besideOf} shapes={all.filter(shape=>shape.sheet===besideOf.id)} parts={nearby} levels={floorsHere} views={[]} unit={unit} grid={grid} hidden={hidden}
        tool="select" bending={false} editable={false} all={false} selected={picked} trouble={noTrouble} nameOf={nameOf} colorOf={colorOf} opens={nothing} numbers={noNumbers} marks={marks} tell={tell}
        onPick={()=>pick([])} onOpen={()=>{}} onMenu={()=>{}} onView={()=>{}} onDraw={()=>{}} onChange={()=>{}} onPart={part=>seek(all.find(shape=>shape.id===part.shape))}/></Beside>}</div>
    {panel==='shape'&&one&&<ShapePanel key={one.id} shape={one} drawing={drawing} sizes={sizes} name={nameOf(one)} editable={editable} save={patch=>void save(patch)} remove={()=>erase()} openRecord={()=>{setPanel(undefined);mine.current=one.ref!.id;onSelect(one.ref!.id)}} close={()=>setPanel(undefined)}/>}
    {panel==='sheet'&&<SheetPanel key={current.id} id={id} title={title} sheet={current} drawing={drawing} editable={editable} save={(patch:Patch)=>void save(patch)} redraw={()=>side(current.kind,current.id)} remove={()=>dropSheet(current.id)} close={()=>setPanel(undefined)}/>}
    {panel==='check'&&<CheckPanel issues={issues} close={()=>setPanel(undefined)} show={(issue:Issue)=>{if(issue.sheet&&issue.sheet!==current.id)openSheet(issue.sheet);setPicked(new Set(issue.shapes));requestAnimationFrame(()=>requestAnimationFrame(()=>canvas.current?.reveal(issue.shapes)))}}/>}
    {panel==='list'&&small&&<SidePanel label="Parts of the drawing" kind="Parts of the drawing" icon={<PanelLeft size={16}/>} close={()=>setPanel(undefined)}>{contents}</SidePanel>}
    {menu&&!!menu.items.length&&<ContextMenu label="Drawing" at={menu.at} items={menu.items} close={()=>setMenu(undefined)}/>}
    {tying&&<FieldPicker of={drawing.of?.id} unit={unit} length={spanOf(tying)} close={()=>tie(undefined)} pick={(record,key)=>{tie(undefined);void save({put:[{...tying,field:{ref:{project,id:record},path:[key]}}]})}}/>}
    {starting&&<Inside id={starting} close={()=>start(undefined)}/>}
    {roads&&<Road from={names.get(roads.from.id)} to={names.get(roads.to.id)} close={()=>askRoad(undefined)} pick={type=>{askRoad(undefined);const shape=all.find(shape=>shape.id===roads.shape);if(shape)joinRoad(shape,roads.from,roads.to,type)}}/>}
    {removing&&<Dialog open title="Delete the road?" onOpenChange={()=>remove(undefined)}><p>It also stands for a relation between two records.</p>
      <div className="lp-pickfoot"><Button onClick={()=>remove(undefined)}>Cancel</Button><Button variant="secondary" onClick={()=>erase(removing,false)}>Only the line</Button><Button variant="primary" onClick={()=>erase(removing,true)}>The line and the relation</Button></div></Dialog>}
    {dropping&&<Confirmation title="Delete this sheet?" action="Delete sheet" onCancel={()=>dropSheet(undefined)} onConfirm={()=>{dropSheet(undefined);setPanel(undefined);if(besides===dropping)setBeside(undefined);void save({sheets:sheets.filter(sheet=>sheet.id!==dropping)})}}><p>Everything drawn on {sheets.find(sheet=>sheet.id===dropping)?.name??'it'} goes with it. The records stay. You can undo it.</p></Confirmation>}
  </div>;
}

const noTrouble=new Set<string>(),noNumbers=new Map<string,number>(),nothing=()=>false;
// The view from the side under its plan. The border between them can be moved.
function Beside({name,mark,whole,close,children}:{name:string,mark:string,whole:()=>void,close:()=>void,children:ReactNode}){
  const box=useRef<HTMLElement>(null),[part,set]=useState(()=>{const old=Number(recall('lore.split'));return old>=20&&old<=75?old:42}),drag=useRef<number>(undefined);
  const clamp=(value:number)=>Math.round(Math.max(20,Math.min(75,value)));
  const keep=(value:number)=>{set(clamp(value));remember('lore.split',String(clamp(value)))};
  const at=(y:number)=>{const stage=box.current!.parentElement!.getBoundingClientRect();return clamp((stage.bottom-y)/stage.height*100)};
  return <section className="dw-beside" aria-label={'Side view '+name} ref={box} style={{flexBasis:part+'%'}}>
    <div role="separator" tabIndex={0} aria-orientation="horizontal" aria-label="Resize the side view" aria-valuenow={part} aria-valuemin={20} aria-valuemax={75} className="dw-split"
      onPointerDown={event=>{if(event.button)return;event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);drag.current=part}}
      onPointerMove={event=>{if(drag.current===undefined)return;drag.current=at(event.clientY);set(drag.current)}}
      onPointerUp={()=>{if(drag.current!==undefined)keep(drag.current);drag.current=undefined}} onPointerCancel={()=>{drag.current=undefined}}
      onKeyDown={event=>{const by={ArrowUp:4,ArrowDown:-4}[event.key];if(!by)return;event.preventDefault();event.stopPropagation();keep(part+by)}}/>
    {children}
    <header className="dw-title"><b className="dw-letter">{mark}</b><strong>{name}</strong><Button variant="icon" aria-label="Open it alone" title="Open it alone" onClick={whole}><Maximize2 size={14}/></Button><Button variant="icon" aria-label="Close the side view" title="Close the side view" onClick={close}><X size={15}/></Button></header>
  </section>;
}
function Inside({id,close}:{id:string,close:()=>void}){
  const record=useRecord(id);
  return <Dialog open title={'Draw '+(record?.name??'it')} onOpenChange={close}><p>What kind of drawing is it? You can change everything later.</p>{record&&<Choices of={record}/>}</Dialog>;
}
function Road({from='One place',to='another',pick,close}:{from?:string,to?:string,pick:(type:string)=>void,close:()=>void}){
  const {write,notice}=useWorkspace(),list=useRequest({type:'definitions',kind:'relation',limit:100})?.data?.items;
  async function add(){
    const id=newId('rel');
    try{await write('relation/'+id,()=>({ops:[{op:'put',doc:{lore:2,kind:'relation',id,name:'Road to',body:''}}],undo:[{op:'remove',id}]}));pick(id)}catch(error){notice('Not created. '+(error as Error).message)}
  }
  return <Dialog open title="What does this road mean?" onOpenChange={close}><p>{from} and {to} can be linked, so the road is also on the graph and in the Wiki. The next roads will mean the same.</p>
    <div className="lq-list lp-picks" role="listbox" aria-label="Relations">{list?.map(item=><button type="button" role="option" aria-selected={false} key={item.ref.id} aria-label={item.name??'Untitled'} onClick={()=>pick(item.ref.id)}><i><Spline size={15}/></i><span><b>{item.name??'Untitled'}</b></span></button>)}
      {list&&<button type="button" role="option" aria-selected={false} aria-label="New relation: Road to" onClick={()=>void add()}><i><Plus size={15}/></i><span><b>New relation: Road to</b></span></button>}</div>
    <div className="lp-pickfoot"><Button onClick={close}>Only a line</Button></div></Dialog>;
}

// A name typed where the shape lies. It can also become a record, or find one.
function Naming({shape,value,category,rename,link,create,close}:{shape:Shape,value?:string,category?:string,rename:(text:string)=>void,link:(id:string)=>void,create:(text:string,category:string)=>void,close:()=>void}){
  const words=shape.type==='text',[text,setText]=useState(words?shape.text??'':value??''),wanted=text.trim();
  const [target,setTarget]=useState(category),kinds=useRequest(words?undefined:{type:'definitions',kind:'category',limit:100})?.data?.items;
  const found=useRequest(!words&&wanted?{type:'search',text:wanted,limit:4}:undefined),items=useKept(found?.data,'naming',found?.error)?.items??[];
  const same=wanted?items.find(item=>item.name?.toLowerCase()===wanted.toLowerCase()):undefined,box=useRef<HTMLDivElement>(null);
  const finish=()=>{if(!wanted)close();else if(words)rename(wanted);else if(same)link(same.ref.id);else if(target)create(wanted,target);else rename(wanted)};
  return <div className="dw-naming" ref={box} onPointerDown={event=>event.stopPropagation()}>
    <PlainText select label={words?'Text':'Name of the shape'} placeholder={words?'Text':'Name it'} value={text} onChange={setText} onKeyDown={event=>{
      if(event.nativeEvent.isComposing)return;
      if(event.key==='Enter'){event.preventDefault();finish()}
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close()}
    }} onBlur={()=>setTimeout(()=>{if(words&&box.current&&!box.current.contains(document.activeElement))finish()},0)}/>
    {!words&&<>{wanted&&<div role="group" aria-label="What it becomes">
      {items.map(item=><button type="button" key={item.ref.id} onClick={()=>link(item.ref.id)}><b>{item.name}</b><small>Link this record</small></button>)}
      {!same&&target&&<button type="button" onClick={()=>create(wanted,target)}><b>Create “{wanted}”</b><small>{kinds?.find(item=>item.ref.id===target)?.name}</small></button>}
      <button type="button" onClick={()=>rename(wanted)}><b>Only a name here</b><small>No record</small></button></div>}
      <Combobox label="New records go to" placeholder="New records go to…" value={target??''} options={[{id:'',name:'Only names, no records'},...kinds?.map(item=>({id:item.ref.id,name:item.name??'Untitled'}))??[]]} onChange={id=>setTarget(id||undefined)}/></>}
  </div>;
}

// The sheet as a file of its own: the styles go along, the handles do not.
const styled=['fill','fill-opacity','stroke','stroke-width','stroke-dasharray','stroke-linecap','stroke-linejoin','opacity','font-size','font-weight','text-anchor','vector-effect','paint-order','transform','letter-spacing','font-style'];
function drawnAs(node:SVGSVGElement,list:Box[],unit:Unit):string{
  const copy=node.cloneNode(true) as SVGSVGElement,from=[...node.querySelectorAll('*')],to=[...copy.querySelectorAll('*')];
  const box=bounds(list.flatMap(({x,y,width,height}):At[]=>[[x,y],[x+width,y+height]])),edge=Math.max(box.width,box.height)*.06||metres(1,unit),[w,h]=[box.width+edge*2,box.height+edge*2],scale=1100/Math.max(w,h);
  const near=Number(node.dataset.near)||1;
  from.forEach((item,i)=>{
    const style=getComputedStyle(item),own=to[i] as SVGElement;
    own.setAttribute('style',styled.map(key=>key==='transform'&&style.transform==='none'||key==='transform'&&!(item as SVGElement).style.transform?'':key+':'+style.getPropertyValue(key)).filter(Boolean).join(';'));
    if((item as SVGElement).style.transform){
      const [a,b,c,d,e,f]=style.transform.slice(7,-1).split(',').map(Number),by=1/near/scale;
      own.style.transform='matrix('+[a*by,b*by,c*by,d*by,e,f].join(',')+')';
    }
    if((item as SVGElement).style.strokeWidth)own.style.strokeWidth=(item as SVGElement).style.strokeWidth;
  });
  copy.querySelectorAll('.dw-holds,.dw-reach,.dw-cross,.dw-draft').forEach(item=>item.remove());
  copy.querySelector(':scope>g')?.removeAttribute('transform');copy.removeAttribute('data-near');
  for(const marks of copy.querySelectorAll('pattern'))marks.setAttribute('patternTransform','scale('+1/scale+')');
  copy.setAttribute('xmlns','http://www.w3.org/2000/svg');copy.setAttribute('viewBox',[box.x-edge,box.y-edge,w,h].join(' '));
  copy.setAttribute('width',String(Math.round(w*scale)));copy.setAttribute('height',String(Math.round(h*scale)));copy.setAttribute('style','background:#171920;font-family:-apple-system,Helvetica,Arial,sans-serif');
  copy.removeAttribute('class');
  return new XMLSerializer().serializeToString(copy);
}
