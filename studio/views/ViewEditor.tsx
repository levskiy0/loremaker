import {Mark} from '../entities/Mark';
import {createContext,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {ChevronRight,LayoutPanelTop,RotateCcw} from 'lucide-react';
import {readDocument,type Face,type Operation,type SessionClient,type Summary} from '../host';
import {Button} from '../kit/Controls';
import {RadioGroup,Switch} from '../kit/Inputs';
import {message,Select,Sheet,TextField,useSchema} from '../schema/controls';
import {useRequest,useWorkspace,type Point} from '../entities/data';
import {Picture,tint} from '../entities/Picture';
import {ShapePicker,type ShapeChoice} from '../editor/Appearance';
import {modified} from '../entities/Drafts';
import {derivedPlacement,placementKey} from './Projection';
import {childModes,graphView,incompatible,renderers,resolveAppearance,ruleFor,zoomLevels,
  type Appearance,type CategoryHint,type Placement,type Renderer,type Style,type View} from './registry';
import './graph.css';

const origins={placement:'Placement',view:'View rule',category:'Category',default:'Default'};
const reset:Style={renderer:undefined,children:undefined,zoomDetail:undefined};
export type GraphSettings={view:View,placements:Placement[]};
const empty:GraphSettings={view:graphView,placements:[]};
export function categoryOf(item:Summary,face?:Face):CategoryHint|undefined{
  if(item.category)return {id:item.category,renderer:face?.renderer,children:face?.children,zoomDetail:face?.zoomDetail};
}

function choices(labels:Record<string,string>,value?:string){
  const options=[{id:'',name:'Inherit'},...Object.entries(labels).map(([id,name])=>({id,name}))];
  if(value&&!Object.hasOwn(labels,value))options.push({id:value,name:'Unavailable'});
  return options;
}
function StyleFields({style,view,patch}:{style:Style,view:View,patch:(next:Style)=>void}){
  const options=choices(renderers,style.renderer).map(option=>{
    const detail=option.id&&!Object.hasOwn(renderers,option.id)?'Choose a replacement or reset.':
      incompatible(option.id as Renderer,view);
    return {...option,detail,disabled:!!detail};
  });
  return <>
    <Select label="Renderer" options={options} value={style.renderer} onChange={renderer=>patch({renderer:renderer||undefined})}/>
    <Select label="Child mode" options={choices(childModes,style.children)} value={style.children}
      onChange={children=>patch({children:children||undefined})}/>
    <Select label="Zoom detail" options={choices(zoomLevels,style.zoomDetail)} value={style.zoomDetail}
      onChange={zoomDetail=>patch({zoomDetail:zoomDetail||undefined})}/>
  </>;
}

export function nodeSize(appearance:Appearance,scale=1){
  const {renderer,zoomDetail}=appearance;
  const compact=zoomDetail.name==='compact'||(zoomDetail.name==='auto'&&scale<.7);
  const round=['circle','avatar','icon','glyph','decision','start','end'].includes(renderer.name);
  const structured=['frame','table','container','screen'].includes(renderer.name);
  return round?{width:62,height:62,compact,round}:
    {width:compact?132:166,height:compact?44:structured?80:62,compact,round};
}

// Both the picker and the canvas use the same compact node. Row expansion
// belongs to the scene, never to the schema or to a category-specific type.
export function NodeContent({appearance,name,face,count,scale=1,list=false}:{
  appearance:Appearance,name:string,face?:Face,count?:number,scale?:number,list?:boolean
}){
  const {renderer,children}=appearance;
  const {compact,round}=nodeSize(appearance,scale);
  const picture=<span className="la-frame"><span><Picture art={face?.art} symbol={face?.symbol} asset={face?.asset} size={128}/></span></span>;
  if(round||list)return <>{picture}<Mark id={face?.mark}/><span className="la-caption" title={name}>{name}</span></>;
  const label=renderers[renderer.name];
  const detail=children.name==='rows'?'rows':'children';
  return <span className="lv-card" data-compact={compact}>
    {picture}<Mark id={face?.mark}/>
    <span>
      <strong title={name}>{name}</strong>
      {!compact&&<small>{label} · {count===undefined?childModes[children.name]:count?count+' '+detail:'Empty'}</small>}
    </span>
  </span>;
}
function Preview({appearance,name,face,count}:{appearance:Appearance,name:string,face?:Face,count?:number}){
  const {renderer,children,zoomDetail}=appearance;
  const {width,height,compact}=nodeSize(appearance);
  return <div className="lv-preview" role="group" aria-label="Preview" aria-live="polite">
    <div className="lv-sample" data-detail={compact?'compact':'detailed'} data-renderer={renderer.name} data-shape={face?.shape??'circle'}
      style={{width,height,'--tint':tint(face?.category,face?.color)} as CSSProperties}>
      <NodeContent appearance={appearance} name={name} face={face} count={count}/>
    </div>
    <div className="lv-sources">
      <strong>{renderers[renderer.name]} · {origins[renderer.origin]}</strong>
      <small>{childModes[children.name]} · {origins[children.origin]}</small>
      <small>{zoomLevels[zoomDetail.name]} · {origins[zoomDetail.origin]}</small>
    </div>
    {renderer.reason&&<small className="lv-warning">{renderer.reason} Using a circle and list.</small>}
  </div>;
}

export function CategoryAppearance({id,name,parent,style,patch,bare}:{
  bare?:boolean,id:string,name:string,parent?:string,style:Style&{shape?:unknown},patch:(next:Style&{shape?:ShapeChoice})=>void
}){
  const {client,editable,base,project}=useSchema();
  const [inherited,setInherited]=useState<Face>();
  useEffect(()=>{setInherited(undefined)},[client,parent]);
  useEffect(()=>{
    if(!editable||!parent||!client)return;
    const abort=new AbortController();
    client.query({type:'faces',ids:[parent]},abort.signal).then(page=>{
      if(!abort.signal.aborted&&page.revision===base)setInherited(page.items[0]);
    },()=>{ /* Keep a generic preview if the parent is unavailable. */ });
    return ()=>abort.abort();
  },[client,editable,base,parent]);
  const hint={id,renderer:style.renderer??inherited?.renderer,children:style.children??inherited?.children,
    zoomDetail:style.zoomDetail??inherited?.zoomDetail};
  const appearance=resolveAppearance({id,ref:{project,id}},graphView,hint);
  return <>
    <div className={bare?'ls-end':'ls-heading'}>{!bare&&<h3>Appearance</h3>}
      <Button disabled={!style.renderer&&!style.children&&!style.zoomDetail} onClick={()=>patch(reset)}>
        <RotateCcw size={14}/>Reset category</Button></div>
    <Preview appearance={appearance} name={name||'Category'} face={inherited&&{...inherited,shape:(style.shape||inherited.shape) as Face['shape']}} count={0}/>
    <StyleFields view={graphView} style={style} patch={patch}/>
    <h3>Shape</h3>
    <ShapePicker value={(style.shape??'') as ShapeChoice} parent={inherited?.shape} onChange={shape=>patch({shape:shape||undefined})}/>
  </>;
}

// Replacing a sparse override never moves another item or erases future
// settings, such as image references, that this editor does not own.
function replace<T extends object>(items:T[],prior:T|undefined,next:T,identity:string[],preserve=false){
  const keep=preserve||Object.entries(next).some(([key,value])=>!identity.includes(key)&&value!==undefined);
  if(!prior)return keep?[...items,next]:items;
  return keep?items.map(item=>item===prior?next:item):items.filter(item=>item!==prior);
}

type EditorProps={
  graph:GraphSettings,item:Summary,placement:Placement,face?:Face,count?:number,point?:Point,
  onSave:(next:GraphSettings,shape?:ShapeChoice)=>Promise<void>,onClose:()=>void,disabled?:boolean,hidden?:boolean,client?:SessionClient
};
export function ViewEditor({graph,item,placement,face,count,point,onSave,onClose,disabled,hidden,client}:EditorProps){
  const category=categoryOf(item,face);
  const [scope,setScope]=useState('placement');
  const [local,setLocal]=useState(placement);
  const prior=ruleFor(graph.view,category);
  const [rule,setRule]=useState<Style>(prior??{});
  const [fixed,setFixed]=useState(placement.x!==undefined||placement.y!==undefined);
  const [shape,setShape]=useState<ShapeChoice>(face?.ownShape??'');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const shapeChanged=shape!==(face?.ownShape??'');
  const occurrence=scope==='placement';
  const invalid=fixed&&(!Number.isFinite(local.x)||!Number.isFinite(local.y));
  const ruleChanged=JSON.stringify(rule)!==JSON.stringify(prior??{});
  const placementChanged=JSON.stringify(local)!==JSON.stringify(placement);
  const view=category&&ruleChanged?{...graph.view,
    rules:replace(graph.view.rules??[],prior,{...rule,category:category.id},['category'])}:graph.view;
  const preview=resolveAppearance(occurrence?local:{...placement,...reset},view,category);
  const style=occurrence?local:rule;
  function patch(next:Style){
    if(occurrence)setLocal({...local,...next});
    else setRule({...rule,...next});
  }
  const dirty=placementChanged||ruleChanged||shapeChanged;
  function resetScope(){
    if(!occurrence){patch(reset);return}
    setFixed(false);
    setLocal({...local,...reset,x:undefined,y:undefined});
  }
  useEffect(()=>{
    client?.desktop?.dirty(dirty);
    const warn=(event:BeforeUnloadEvent)=>{if(dirty&&!client?.desktop){event.preventDefault();event.returnValue=true}};
    window.addEventListener('beforeunload',warn);
    return ()=>{client?.desktop?.dirty(false);window.removeEventListener('beforeunload',warn)};
  },[client,dirty]);
  async function save(){
    if(busy||disabled||invalid||!dirty)return;
    const previous=graph.placements.find(p=>p.id===local.id);
    // An identity-only occurrence may still distinguish duplicates or own
    // nested placements. Only drop a genuinely redundant sparse override.
    const preserve=graph.placements.some(p=>p.parentPlacement===local.id||
      p.id!==local.id&&p.ref.id===local.ref.id&&p.ref.project===local.ref.project);
    const placements=placementChanged?replace(graph.placements,previous,local,['id','ref'],preserve):graph.placements;
    setBusy(true);setError('');
    try{
      await onSave(JSON.parse(JSON.stringify({...graph,view,placements})),shapeChanged?shape:undefined);
      onClose();
    }catch(e){setError(message(e));setBusy(false)}
  }
  if(hidden)return null;
  return <Sheet title="Graph appearance" icon={LayoutPanelTop} action={busy?'Saving…':'Save'}
    dirty={dirty} busy={busy} disabled={busy||disabled||!dirty||invalid} onSubmit={save} onClose={onClose}
    error={disabled?'The project changed. Reopen to use the latest version.':error}>
    <h3>{item.name??'Untitled'}</h3>
    <RadioGroup label="Apply to" segmented options={[{id:'placement',name:'Placement'},
      {id:'view',name:'View rule',disabled:!category}]} value={scope} onChange={setScope}/>
    <p>{occurrence?'Only this placement in this graph.':'All '+(face?.categoryName??'records of this category')+' in this graph. Placement overrides take priority.'}</p>
    {placementChanged&&ruleChanged&&<p role="status">Saving changes to both the placement and the view rule.</p>}
    <Preview appearance={preview} name={item.name??'Untitled'} face={face&&{...face,shape:shape||face.parentShape||'circle'}} count={count}/>
    <StyleFields style={style} view={view} patch={patch}/>
    {occurrence&&<section className="ls-section">
      <Switch label="Fixed position" checked={fixed} onChange={next=>{
        setFixed(next);
        setLocal({...local,x:next?point?.x??0:undefined,y:next?point?.y??0:undefined});
      }}/>
      {fixed&&<div className="lv-coordinates">
        {(['x','y'] as const).map(axis=><TextField key={axis} label={axis.toUpperCase()} type="number" step="any"
          required value={local[axis]} onChange={value=>setLocal({...local,[axis]:value===''?undefined:Number(value)})}/>)}
      </div>}
    </section>}
    {face&&category&&<section className="ls-section"><h3>Category shape</h3><p>For all {face.categoryName}, in every graph.</p>
      <ShapePicker value={shape} parent={face.parentShape} onChange={setShape}/></section>}
    <div className="ls-end"><Button disabled={!style.renderer&&!style.children&&!style.zoomDetail&&!(occurrence&&fixed)}
      onClick={resetScope}>
      <RotateCcw size={15}/>{occurrence?'Reset placement':'Reset view rule'}</Button></div>
  </Sheet>;
}

type Target={item:Summary,face?:Face,placement:Placement,count?:number};
type GraphActions={graph:GraphSettings,open?:(target:Target)=>void,pin:(placement:Placement,point?:Point)=>Promise<boolean>};
const GraphContext=createContext<GraphActions>({graph:empty,pin:async()=>false});
export const useGraph=()=>useContext(GraphContext);

// Hand-edited Markdown may contain data from a newer editor. Do not replace
// an unreadable graph with a blank graph on the next edit.
function settings(data:unknown):GraphSettings|undefined{
  if(data===undefined)return empty;
  const graph=data as GraphSettings;
  const valid=(style:Style)=>style&&Object.keys(reset).every(key=>{
    const value=style[key as keyof Style];
    return value===undefined||typeof value==='string';
  });
  const rules=graph?.view?.rules??[];
  const placements=graph?.placements;
  if(typeof graph?.view?.mode!=='string'||typeof graph.view.layout!=='string'||
    !Array.isArray(rules)||!rules.every(rule=>valid(rule)&&typeof rule.category==='string')||
    !Array.isArray(placements)||!placements.every(p=>valid(p)&&typeof p.id==='string'&&typeof p.ref?.id==='string'&&
      typeof p.ref.project==='string'&&(p.x===undefined||Number.isFinite(p.x))&&(p.y===undefined||Number.isFinite(p.y))))return;
  if(new Set(placements.map(p=>p.id)).size!==placements.length||
    new Set(rules.map(rule=>rule.category)).size!==rules.length)return;
  return graph;
}

export function GraphProvider({client,active,checking,disconnected,children}:{
  client:SessionClient,active:boolean,checking:boolean,disconnected:boolean,children:ReactNode
}){
  const {base,editable,project}=useSchema();
  const {notice,place,positions,drafts,busy,view,page}=useWorkspace();
  const board=view==='Page'&&page?.kind==='board'?page.id:undefined,owner=board??project;
  const [editor,setEditor]=useState<Target & {graph:GraphSettings,base:string,owner:string}>();
  const enabled=active&&!disconnected&&editable;
  const header=useRequest(enabled?{type:'get',ref:{project,id:owner}}:undefined)?.data?.header;
  const graph=useMemo(()=>header?.kind==='project'?settings(header.graph):
    header?.kind==='sheet'?settings({view:header.view??graphView,placements:header.placements??[]}):undefined,[header]);
  const patched=<T extends {kind:string}>(doc:T,next:GraphSettings)=>doc.kind==='sheet'?{...doc,...next}:{...doc,graph:next};
  const writable=useRef(false);
  const sameProject=editor?.item.ref.project===project;
  const current=enabled&&sameProject&&editor?.owner===owner&&editor?.base===base;
  useLayoutEffect(()=>{
    writable.current=current;
    return ()=>{writable.current=false};
  },[current]);
  // Navigation can hide the form while reconnecting. Keep the draft in
  // memory until a fresh manifest verifies the project and editing grant.
  const retain=disconnected||checking||(sameProject&&editable);
  useEffect(()=>{if(!retain)setEditor(undefined)},[retain]);
  async function save(next:GraphSettings,shape?:ShapeChoice){
    if(!editor||!writable.current)throw Error('STALE_BASE');
    const doc=await readDocument(client,{project,id:editor.owner},editor.base);
    if(doc.kind!=='project'&&doc.kind!=='sheet'||!writable.current)throw Error('STALE_BASE');
    const ops:Operation[]=[{op:'put',doc:patched(doc,next)}],category=editor.item.category;
    if(shape!==undefined&&category)ops.push({op:'put',doc:JSON.parse(JSON.stringify({...await readDocument(client,{project,id:category},editor.base),shape:shape||undefined}))});
    const review=await client.preview(ops,editor.base);
    // A shape is a change of the data model, which has nothing to confirm by itself.
    if(!writable.current||review.counts.blocking||shape===undefined&&review.counts.review)throw Error('STALE_BASE');
    await client.commit(review.reviewId);
    const update=next.placements.find(p=>p.id===editor.placement.id);
    if(update?.x!==editor.placement.x||update?.y!==editor.placement.y)place(placementKey(editor.owner,editor.placement.id));
    notice('Graph appearance saved');
  }
  // A pinned position belongs to this board, never to the entity.
  async function pin(placement:Placement,point?:Point){
    if(!enabled||!graph||busy)return false;
    if(editor||drafts.all.some(modified)){notice('Save or discard your changes first.');return false}
    try{
      const prior=graph.placements.find(p=>p.id===placement.id);
      const {key,item,appearance,...own}=placement as Placement & {key?:string,item?:unknown,appearance?:unknown};
      const next={...prior??{id:own.id,ref:own.ref},x:point?.x,y:point?.y};
      const preserve=graph.placements.some(p=>p.parentPlacement===next.id||
        p.id!==next.id&&p.ref.id===next.ref.id&&p.ref.project===next.ref.project);
      const placements=JSON.parse(JSON.stringify(replace(graph.placements,prior,next,['id','ref'],preserve)));
      const doc=await readDocument(client,{project,id:project},base);
      const review=await client.preview([{op:'put',doc:{...doc,graph:{...graph,placements}}}],base);
      if(review.counts.blocking||review.counts.review)throw Error('STALE_BASE');
      await client.commit(review.reviewId);
      return true;
    }catch{notice('The position was not saved. Check the latest version and try again.');return false}
  }
  return <GraphContext.Provider value={{pin,graph:graph??empty,open:graph?target=>setEditor({...target,graph,base,owner}):undefined}}>
    {children}
    {retain&&editor&&<ViewEditor {...editor} client={client} point={positions.get(placementKey(editor.owner,editor.placement.id))}
      hidden={!active||disconnected||!sameProject} disabled={!current} onSave={save} onClose={()=>setEditor(undefined)}/>}
  </GraphContext.Provider>;
}

export function GraphAppearance({item,face,count}:{item:Summary,face?:Face,count?:number}){
  const {graph,open}=useContext(GraphContext);
  const {view,placementKey:active,page,busy}=useWorkspace();
  const {editable}=useSchema();
  const board=view==='Page'&&page?.kind==='board';
  if(view!=='Graph'&&!board||!editable)return null;
  const candidates=graph.placements.filter(p=>p.ref.id===item.ref.id&&p.ref.project===item.ref.project);
  if(board&&!candidates.length)return null;
  const placement=candidates.find(p=>placementKey(board?page.id!:item.ref.project,p.id)===active)??candidates[0]??
    derivedPlacement(item.ref,new Set(graph.placements.map(p=>p.id)));
  const {renderer,children,zoomDetail}=resolveAppearance(placement,graph.view,categoryOf(item,face));
  // Only what differs from the defaults is worth a line.
  const custom=[renderer.origin!=='default'&&renderers[renderer.name],children.origin!=='default'&&childModes[children.name],
    zoomDetail.origin!=='default'&&zoomLevels[zoomDetail.name]].filter(Boolean);
  return <section className="lv-summary">
    <Button aria-label="Graph appearance" className="ls-expand" disabled={!open||!face||busy}
      onClick={()=>open?.({item,face,count,placement})}><LayoutPanelTop size={15}/>Graph appearance<ChevronRight size={15}/></Button>
    {!!custom.length&&<small>{custom.join(' · ')}</small>}
    {renderer.reason&&<small className="lv-warning">{renderer.reason} Using a circle and list.</small>}
  </section>;
}
