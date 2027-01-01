import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {Layers,ListFilter,Maximize,Minus,MousePointer2,Plus,Settings2,Spline,WandSparkles} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Switch} from '../kit/Inputs';
import {TooltipButton} from '../kit/Overlays';
import {useNames,useReadable,useSchema} from '../schema/controls';
import type {Face,Graph,Summary} from '../host';
import {categoryOf,nodeSize,useGraph} from './ViewEditor';
import {project as projectScene,type Anchor,type ScenePlacement} from './Projection';
import {defaults,setPreferences,usePreferences} from './preferences';
import {everything,question,setFilter,shownAs,useFilter,withParts,type Filter} from './visibility';
import {CategoryFilter} from './CategoryFilter';
import {useParts} from '../pages/data';
import {RadioGroup} from '../kit/Inputs';
import {Rows,rowHeight,type Port} from './Rows';
import {layoutOf} from '../presentations/model';
import {ruleFor,type Placement,type View} from './registry';
import {sameRef,type RowWindow} from './anchors';
import {hasPicture,tint} from '../entities/Picture';
import {passing,useFaces,useRequest,useWindow,useWorkspace,type Point} from '../entities/data';
import {useAhead} from '../entities/ahead';
import type {Camera,Input,Layout} from './layout';
import {Network,type Menu} from './Network';
import type {Model,SceneEdge,SceneNode} from './Scene';
import './graph.css';

const paintLimit=90;
function location(index:number,count:number,width:number,height:number):Point{
  if(width<560&&count<=7){
    const x=Math.min(114,(width-160)/4);
    const y=Math.min(155,(height-200)/(count<=5?2:3));
    if(count<=3)return [{x:0,y:0},{x:-x/2,y:-y},{x:x/2,y}][index];
    return [{x:0,y:0},{x:-x,y:-y},{x,y:-y},{x,y},{x:-x,y},{x:-x,y:0},{x,y:0}][index];
  }
  if(!index)return {x:0,y:0};
  let ring=1;
  while(index>ring*7){index-=ring*7;count-=ring*7;ring++}
  const angle=2*Math.PI*(index-1)/Math.min(count-1,ring*7)+.31*ring;
  return {x:Math.cos(angle)*192*ring,y:Math.sin(angle)*164*ring};
}
import {useArriving} from '../kit/Arrival';
const media=typeof matchMedia==='undefined'?undefined:matchMedia('(prefers-reduced-motion: reduce)');
const watchMotion=(notify:()=>void)=>{media?.addEventListener('change',notify);return ()=>media?.removeEventListener('change',notify)};

// A saved board shows only what was placed on it, where it was placed.
export type SheetScene={id:string,view:View,placements:Placement[],layout:Layout,camera:Camera,
  onMove:(placement:string,point:Point)=>void,onAdd:(ids?:string[],at?:Point)=>void,
  actions:(placement:string)=>{label:string,run:()=>void}[]};
export const dragType='application/x-lore-record';
// Not answered yet, or asked while the project takes in a save.
const late=(read?:{data?:unknown,error?:string})=>!read?.data&&(!read?.error||passing(read.error));

export function Neighborhood({sheet:page}:{sheet?:SheetScene}={}){
  const {selection,placementKey,client,records,drafts,onSelect,create,createCategory,edit,addRelation,positions,place,openWorkspace,
    trail,readerVersion,...main}=useWorkspace();
  const {layout,camera}=page??main,here=page?'Page':'Graph';
  const {editable,project,base,refreshing}=useSchema(),readable=useReadable()||!!refreshing;
  const board=useRef<HTMLElement>(null);
  const [bounds,setBounds]=useState({width:900,height:750});
  useEffect(()=>{
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(([entry])=>setBounds(entry.contentRect));
    observer.observe(board.current!);
    return ()=>observer.disconnect();
  },[]);
  const still=useSyncExternalStore(watchMotion,()=>media?.matches??true);
  const far=useSyncExternalStore(camera.subscribe,()=>camera.view.scale<.5);
  const [depth,setDepth]=useState<1|2|3>(2);
  const look=usePreferences(),showWeak=look.weak||!!page;
  const [connecting,setConnecting]=useState(false);
  const wanted=useFilter(project),asked=page?everything:wanted,change=(filter:Filter)=>setFilter(project,filter);
  // A few chosen categories are read whole, not just from the page at hand.
  const {parts,ready:sorted}=useParts(),effective=page?everything:withParts(asked,parts,look.parts);
  const few=question(asked)&&question(effective),narrow=asked.rest!=='all';
  // Without a choice the board holds the whole project, as far as it can be drawn.
  const inner=parts.map(part=>part.id).filter(id=>shownAs(effective,[id])==='off');
  const scope=page||!sorted?undefined:few??{type:'around' as const,rest:'all' as const,...inner.length&&{off:inner}};
  const scoped=useRequest(scope),scoping=!page&&!sorted||!!scope&&!scoped?.data&&(!scoped?.error||passing(scoped.error));
  const [menu,setMenu]=useState<Menu>();
  const [peek,setPeek]=useState<string>();
  const draft=selection?drafts.read({project,id:selection}):undefined;
  const anchor=draft&&!draft.original?undefined:selection;
  const stamp=project+'/'+(page?.id??'')+'/'+readable+'/'+readerVersion;
  const held=useRef<{stamp:string,base:string,all:Map<string,Summary>,filter:Filter,faces:Map<string,Face>,edges?:Graph['edges']}>(undefined);
  // A click on what is already in sight only chooses it. Surroundings are read
  // for a record that is not on the board yet, or when a person asks for them.
  const [centre,setCentre]=useState<{stamp:string,id:string}>();
  const asker=centre?.stamp===stamp?centre.id:undefined,seen=held.current?.stamp===stamp?held.current.all:undefined;
  const inSight=!anchor||!!seen?.has(anchor)||records.some(item=>item.ref.id===anchor);
  const core=!inSight?anchor:asker&&(seen?.has(asker)??true)?asker:undefined;
  useEffect(()=>{if(!inSight&&anchor&&asker!==anchor)setCentre({stamp,id:anchor})},[inSight,anchor,asker,stamp]);
  const ref={project,id:core??''};
  const graph=useWindow(core&&!page?{type:'neighbors',ref,depth,includeContainment:true}:undefined);
  const {graph:saved,pin}=useGraph(),settings=page??saved;
  const [windows,changeFrame]=useState(new Map<string,RowWindow>());
  const placed=[...new Set([...settings.placements.filter(p=>p.ref.project===project).map(p=>p.ref.id),...page?[]:trail])].slice(0,page?200:50);
  const extra=useRequest(placed.length?{type:'page',ids:placed.slice(0,100),limit:100}:undefined);
  const rest=useRequest(placed.length>100?{type:'page',ids:placed.slice(100),limit:100}:undefined);
  const placedItems=[...extra?.data?.items??[],...rest?.data?.items??[]];
  // Records of a linked project show their name. Their content stays there.
  const foreign=page?settings.placements.filter(p=>p.ref.project!==project).map(p=>p.ref).slice(0,50):[];
  const labelsOf=useRequest(foreign.length?{type:'workspaceLabels',refs:foreign}:undefined)?.data?.items;
  const near=graph.data?.nodes??[];
  const all=new Map<string,Summary>();
  // Reserve room for saved occurrences without reordering entities
  // already in this neighborhood. Auto-layout depends on that order.
  const reserved=new Set(few?[]:placedItems.map(item=>item.ref.id));
  const loaded=[...page?[]:records,...few?[]:scoped?.data?.nodes??[],...near,...placedItems];
  // The record being read never disappears.
  for(const item of few?[...loaded.filter(item=>item.ref.id===selection),...scoped?.data?.nodes??[]]:loaded){
    const id=item.ref.id;
    if(all.has(id)||id===project)continue;
    if(reserved.delete(id)||all.size+reserved.size<800)all.set(id,item);
  }
  const ids=[...all.keys()];
  const {faces:fresh,loading}=useFaces(ids);
  const joined=useRequest(ids.length>1?{type:'links',ids}:undefined);
  // Follow-up requests depend on the new IDs. Keep the last whole picture for
  // the same reader until they arrive, so the board never blinks or restarts.
  const pending=scoping||!page&&!!core&&late(graph)||placed.length>0&&late(extra)||placed.length>100&&late(rest)||loading||ids.length>1&&late(joined);
  const keep=pending&&held.current?.stamp===stamp&&(held.current.base===base||records.length>0);
  if(!keep)held.current={stamp,base,all,filter:effective,faces:fresh,edges:joined?.data?.edges};
  const {all:shown,faces,edges:links}=held.current!;
  const filter=scoping?held.current!.filter:effective,exact=!!question(filter);
  // The project has already chosen. The open record is the only guest.
  const off=(item:Summary)=>exact?scoped?.data?!scoped.data.nodes.some(node=>node.ref.id===item.ref.id):false:shownAs(filter,[item.category??''])==='off';
  const categories=new Map<string,string>();
  for(const item of shown.values())if(item.category)categories.set(item.category,faces.get(item.ref.id)?.categoryName??(readable?'…':'Category'));
  const passes=(item:Summary)=>item.ref.id===selection||(exact?shown.has(item.ref.id):!off(item));
  const items=[...shown.values()].filter(passes).map(item=>({...item,hint:categoryOf(item,faces.get(item.ref.id))}));
  const outside:Summary[]=foreign.map((ref,i)=>{const found=labelsOf?.[i];return {ref,name:found?.state==='ready'?found.name:'Linked record'}});
  const window=page?undefined:graph.data;
  const joints=[...links??[],...window?.edges??[]];
  const sheet={view:settings.view,placements:settings.placements,id:page?.id??project},derive=!page;
  const initial=projectScene({nodes:[...items,...outside],edges:joints,derive},sheet);
  const tables=initial.placements.filter(p=>['rows','collapsed'].includes(p.appearance.children.name)).slice(0,50);
  const parents=[...new Set(tables.map(p=>p.ref.id))];
  const rowLinks=useRequest(readable&&parents.length>0?{type:'rowLinks',parents}:undefined)?.data;
  const frames=new Map(tables.flatMap(t=>windows.has(t.key)?[[t.key,windows.get(t.key)!] as const]:[]));
  const merged=new Map<string,Summary>();
  for(const item of [...tables.map(t=>t.item),...rowLinks?.nodes??[],...items]){
    if(!passes(item))continue;
    merged.set(item.ref.id,{...merged.get(item.ref.id),...item});
  }
  const scene=tables.length?projectScene({nodes:[...merged.values(),...outside],edges:[...rowLinks?.edges??[],...joints],
    derive,rows:frames},sheet):initial;
  const visible=scene.placements;
  useAhead(peek===undefined?undefined:visible.find(node=>node.key===peek)?.item.ref.id);
  const children=new Map<string,number>();
  for(const node of items)if(node.parent)children.set(node.parent,(children.get(node.parent)??0)+1);

  // Each relation is drawn once. Prefer its selected occurrence when the
  // same entity is shown in multiple positions, otherwise use the first.
  const endpoints=new Map<string,ScenePlacement>();
  for(const node of visible)if(node.ref.project===project&&(!endpoints.has(node.ref.id)||node.key===placementKey))endpoints.set(node.ref.id,node);
  const byId=new Map(visible.map(node=>[node.id,node]));
  const ports=new Map<string,Anchor>();
  for(const port of [...scene.endpoints,...scene.proxies]){
    if(port.slot==='node')continue;
    const node=byId.get(port.placementId);
    if(node&&!endpoints.has(port.ref.id)){endpoints.set(port.ref.id,node);ports.set(port.ref.id,port)}
  }
  const edges=scene.edges.filter(edge=>edge.family!=='containment'||!ports.has(edge.source.id));
  const counts=new Map<string,Port[]>();
  for(const edge of edges){
    if(edge.family!=='relation')continue;
    for(const side of ['source','target'] as const){
      const port=ports.get(edge[side].id);
      if(!port)continue;
      const group=counts.get(port.placementId)??[];
      group.push({...port,side,edge:edge.source.id+'/'+edge.id,target:edge.target.id});counts.set(port.placementId,group);
    }
  }
  const labels=useNames('relation',edges.flatMap(edge=>edge.type?[edge.type]:[]));
  const selected=selection?endpoints.get(selection)?.key:undefined;

  // Without a selection the best connected node stands in the middle.
  const degree=new Map<string,number>(),relations=new Map<string,number>();
  const around=new Map<string,string[]>();
  for(const edge of edges){
    const a=endpoints.get(edge.source.id)?.key,b=endpoints.get(edge.target.id)?.key;
    if(!a||!b||a===b)continue;
    for(const [from,to] of [[a,b],[b,a]]){
      degree.set(from,(degree.get(from)??0)+1);
      if(edge.family==='relation')relations.set(from,(relations.get(from)??0)+1);
      around.set(from,[...around.get(from)??[],to]);
    }
  }
  let hub:string|undefined;
  if(!page&&visible.length>6)for(const [id,n] of relations)if(n>1&&n>(hub?relations.get(hub)!:0))hub=id;
  // It only holds the middle. Choosing a record moves and resizes nothing.
  const focus=selected,middle=hub;
  const levels=new Map<string,number>(focus?[[focus,0]]:[]);
  for(const [id,level] of levels)for(const next of around.get(id)??[])if(!levels.has(next))levels.set(next,level+1);
  const ranks=new Map([...visible].sort((a,b)=>(degree.get(b.key)??0)-(degree.get(a.key)??0)).map((node,i)=>[node.key,i]));

  const dense=visible.length>paintLimit;
  const small=visible.length<=14;
  const past=new Set(trail);
  const nodes:SceneNode[]=visible.map(node=>{
    const {item,appearance}=node,id=item.ref.id,known=faces.get(id);
    // A page can show the same record with a picture of its own.
    const face=node.asset&&known?{...known,asset:node.asset}:known;
    const size=nodeSize(appearance,far?.4:1);
    const n=degree.get(node.key)??0,level=levels.get(node.key)??9;
    const plain=appearance.renderer.name==='circle';
    const pictured=hasPicture(face)||!plain;
    const lead=node.key===focus,close=level===1;
    const dot=size.round&&!pictured&&!small;
    const r=!plain||small?pictured?29:26:
      dot?Math.min(11,5.5+Math.sqrt(n)*1.6):pictured?Math.min(31,17+Math.sqrt(n)*2.6):19;
    const table=tables.some(t=>t.key===node.key);
    const group=look.group==='none'?'':look.group==='parent'?item.parent??'':item.category??'';
    return {key:node.key,id,item:item.category??'',group,name:item.name??'Untitled',face,color:tint(item.category,face?.color),appearance,
      count:frames.has(node.key)?frames.get(node.key)?.total??undefined:children.get(id)??0,
      round:size.round,width:size.width,height:size.height,r,compact:size.compact,dot,
      fixed:!page&&node.x!==undefined&&node.y!==undefined,focus:lead,near:close,trail:past.has(id)&&node.key!==selected,
      exception:off(item),rank:ranks.get(node.key)!,
      mounted:table?<Rows parent={item.ref} client={client} onSelect={onSelect} ports={counts.get(node.id)}
        name={item.name??undefined} columns={ruleFor(settings.view,categoryOf(item,face))?.columns??layoutOf(face).columns}
        collapsed={node.collapsed??appearance.children.name==='collapsed'}
        onWindow={frame=>changeFrame(old=>new Map(old).set(node.key,frame))}/>:undefined};
  });
  const colors=new Map(nodes.map(node=>[node.key,node.color]));
  function slot(node:ScenePlacement,id:string){
    const port=ports.get(id),frame=frames.get(node.key);
    if(!port||!frame)return;
    const offset=port.slot==='header'?-14:port.slot==='top'?0:port.slot==='bottom'?140:
      frame.top+(frame.visible.findIndex(item=>sameRef(item.ref,port.ref))+.5)*rowHeight;
    return {slot:port.slot,offset:nodeSize(node.appearance,far?.4:1).height/2+30+offset};
  }
  const drawn:SceneEdge[]=edges.flatMap(edge=>{
    const a=endpoints.get(edge.source.id),b=endpoints.get(edge.target.id);
    if(!a||!b||a.key===b.key)return [];
    const weight=edge.weight??1,containment=edge.family==='containment';
    if(!showWeak&&edge.weight===1&&a.key!==peek&&b.key!==peek)return [];
    const lead=peek??focus,active=a.key===lead||b.key===lead;
    const other=a.key===lead?b.key:a.key;
    const structured=[a,b].some(node=>!nodeSize(node.appearance).round);
    const name=edge.note||(edge.type?labels.get(edge.type)??'':'');
    return [{key:edge.family+'/'+edge.source.id+'/'+edge.id,id:edge.id,family:edge.family,from:a.key,to:b.key,
      source:slot(a,edge.source.id),target:slot(b,edge.target.id),weight,
      label:(active||small&&edges.length<15)&&look.links&&!containment&&name?page?name:name+' · '+weight:'',
      color:active?colors.get(other)!:'#a6b2c7',active,muted:peek!==undefined&&!active,arrow:!containment&&(active||structured||small)}];
  });
  // Quiet lines first, so the focused ones stay on top.
  drawn.sort((a,b)=>Number(a.active)-Number(b.active));
  const groups=[...new Set(nodes.map(node=>node.group))].filter(Boolean).sort();
  const areas=look.group==='parent'?new Map([...shown.values()].map(item=>[item.ref.id,item.name??'Untitled'])):categories;
  const manual=settings.view.layout==='manual';
  const model:Model={nodes,edges:drawn,focus,selected,dense,names:look.names,zones:manual||look.group==='none'?undefined:areas};

  const input:Input={signature:'',topology:'',arrangement:JSON.stringify([look.group,look.spacing]),still,spacing:look.spacing==='compact'?.72:look.spacing==='wide'?1.45:1,aspect:Math.max(.68,Math.min(2.15,bounds.width/(bounds.height||1))),
    // A large grouped board has areas instead of one middle. A middle with
    // dozens of links would press everything they pass.
    focus:groups.length>1&&nodes.length>40?-1:nodes.findIndex(node=>node.key===middle),
    items:nodes.map((node,i)=>{
      const {x,y}=visible[i],fixed=x!==undefined&&y!==undefined?{x,y}:positions.get(node.key);
      const table=!!node.mounted;
      return {key:node.key,fixed,r:node.r,group:groups.indexOf(node.group),drop:table?110:0,pad:table?165:node.round?node.r:node.width/2+6};
    }),
    links:edges.flatMap(edge=>{
      const source=nodes.findIndex(node=>node.key===endpoints.get(edge.source.id)?.key);
      const target=nodes.findIndex(node=>node.key===endpoints.get(edge.target.id)?.key);
      return source<0||target<0||source===target?[]:[{source,target,weight:edge.weight??2}];
    }),
    ...manual&&{manual:(i:number)=>location(i,nodes.length,bounds.width,bounds.height)}};
  input.topology=JSON.stringify([input.arrangement,input.items.map(item=>item.key),input.links.map(link=>[link.source,link.target])]);
  input.signature=JSON.stringify([input.topology,input.items.map(item=>[item.fixed,item.pad]),manual&&[bounds.width<560,bounds.height],layout.resets]);
  useLayoutEffect(()=>{
    // Wait for relations and pictures. A half loaded board would jump twice.
    if((!pending||layout.ready))layout.sync(input);
  });
  useEffect(()=>()=>layout.close(),[layout]);
  const arranged=useSyncExternalStore(layout.subscribe,()=>layout.ready);
  useArriving(pending||!arranged);

  function openMenu(next:Menu){if(next.node||editable)setMenu(next)}
  function reset(){place();layout.reset();camera.set({touched:false})}
  function locate(id:string,at?:string){
    onSelect(id,here,at);
    const point=at&&layout.points.get(at),{scale}=camera.view;
    camera.set(point?{x:-point.x*scale,y:-point.y*scale,touched:true}:{touched:false});
  }
  const target=menu?.node,spot=target&&visible.find(node=>node.key===target.key);
  const movePin=async(point?:Point)=>{
    if(!spot)return;
    if(await pin(spot,point&&{x:Math.round(point.x),y:Math.round(point.y)}))place(spot.key);
  };
  const remote=spot&&spot.ref.project!==project;
  const actions=target?remote?[{label:'Open',run:()=>openWorkspace(spot.ref)},...page!.actions(spot.id)]:[
    ...editable?[{label:'Rename',run:()=>edit(target.id,'name',target.key)},{label:'Add child',run:()=>create(target.id)},
      {label:'Add relation',run:()=>addRelation(target.id,target.key)}]:[],
    {label:'Open in Wiki',run:()=>onSelect(target.id,'Wiki',target.key)},
    ...page?[{label:'Show on the graph',run:()=>onSelect(target.id,'Graph')}]:[{label:'Locate in graph',run:()=>locate(target.id,target.key)}],
    ...page&&spot?page.actions(spot.id):[],
    ...editable&&!page?[target.fixed?{label:'Unpin position',run:()=>movePin()}:
      {label:'Pin position',run:()=>movePin(layout.points.get(target.key))}]:[]
  ]:page?[{label:'Add records',run:()=>page.onAdd(undefined,menu?.point)}]:[{label:'Create entity',run:()=>create(undefined,menu?.point)},{label:'Create category',run:()=>createCategory()}];
  const zoom=(by:number)=>camera.zoom(camera.view.scale+by);
  const open=(node:SceneNode)=>onSelect(node.id,'Wiki',node.key);
  useEffect(()=>{
    function shortcut(event:globalThis.KeyboardEvent){
      if(event.metaKey||event.ctrlKey||event.altKey||event.repeat||
        (event.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),dialog,.lk-menu'))return;
      if(event.code==='KeyV')setConnecting(false);
      if(event.code==='KeyC'&&editable)setConnecting(true);
    }
    function escape(event:globalThis.KeyboardEvent){
      if(event.key!=='Escape'||!connecting)return;
      event.preventDefault();event.stopPropagation();setConnecting(false);
    }
    document.addEventListener('keydown',shortcut);
    document.addEventListener('keydown',escape,true);
    return ()=>{document.removeEventListener('keydown',shortcut);document.removeEventListener('keydown',escape,true)};
  },[editable,connecting]);
  const chosen=narrow?Object.values(asked.set).filter(as=>as==='all').length:[...categories.keys()].filter(id=>shownAs(asked,[id])==='all').length;
  // Asking for a few categories is asking to see them, wherever the camera was.
  const framed=useRef(asked);
  useEffect(()=>{
    if(framed.current===asked)return;
    framed.current=asked;
    if(asked.rest!=='all')camera.set({touched:false});
  },[asked,camera]);
  const drop=page&&editable?{
    onDragOver:(event:React.DragEvent)=>{if(event.dataTransfer.types.includes(dragType)){event.preventDefault();event.dataTransfer.dropEffect='copy'}},
    onDrop:(event:React.DragEvent)=>{
      const id=event.dataTransfer.getData(dragType),box=board.current!.getBoundingClientRect(),{x,y,scale}=camera.view;
      if(!id)return;
      event.preventDefault();
      page.onAdd([id],{x:(event.clientX-box.left-box.width/2-x)/scale,y:(event.clientY-box.top-box.height/2-y)/scale});
    }}:{};
  return <section ref={board} {...drop} className="la-board" aria-label={page?'Board':'Neighborhood'} data-nodes={visible.length} data-edges={edges.length}>
    <div className="la-rail" role="toolbar" aria-label="Board tools">
      <TooltipButton label="Pointer" aria-pressed={!connecting} onClick={()=>{setConnecting(false)}}><MousePointer2 size={18}/></TooltipButton>
      {editable&&<TooltipButton label="Connect" aria-pressed={connecting} onClick={()=>{setConnecting(!connecting)}}><Spline size={18}/></TooltipButton>}
      {editable&&<TooltipButton label={page?'Add records':'Create entity'} onClick={()=>page?page.onAdd():create()}><Plus size={19}/></TooltipButton>}
      <i/>
      {!page&&!manual&&<TooltipButton label="Arrange automatically" onClick={reset}><WandSparkles size={17}/></TooltipButton>}
      {!page&&<><Popover.Root><Popover.Trigger asChild><Button variant="icon" className="la-scope" title="Filter by category" aria-label="Graph scope"><ListFilter size={17}/>{(narrow||chosen<categories.size)&&<sub>{chosen}</sub>}</Button></Popover.Trigger>
        <Popover.Portal><Popover.Content side="right" sideOffset={12} collisionPadding={8} className="lk-kit lk-menu la-fly">
          <CategoryFilter items={[...shown.values()]} names={categories} filter={asked} change={change} onSelect={onSelect}
            colorOf={id=>nodes.find(node=>node.item===id)?.color??tint(id)}/>
        </Popover.Content></Popover.Portal>
      </Popover.Root>
      {scoped?.data&&!scoped.data.complete&&<Popover.Root><Popover.Trigger asChild><Button variant="icon" title="Graph depth" aria-label="Graph depth"><Layers size={17}/><sub>{depth}</sub></Button></Popover.Trigger>
        <Popover.Portal><Popover.Content side="right" sideOffset={12} collisionPadding={8} className="lk-kit lk-menu la-fly la-look">
          <strong>Depth</strong>
          <RadioGroup segmented label="Graph depth" value={String(depth)} onChange={n=>{setDepth(Number(n) as 1|2|3);if(anchor)setCentre({stamp,id:anchor})}}
            options={[{id:'1',name:'1 step'},{id:'2',name:'2 steps'},{id:'3',name:'3 steps'}]}/>
          <p>{['Only what is linked directly.','Links, and what they link to.','Three links away. Large projects get dense.'][depth-1]}</p>
        </Popover.Content></Popover.Portal>
      </Popover.Root>}
      </>}
      <Popover.Root><Popover.Trigger asChild><Button variant="icon" title="Graph settings" aria-label="Graph settings"><Settings2 size={18}/></Button></Popover.Trigger>
        <Popover.Portal><Popover.Content side="right" sideOffset={12} collisionPadding={8} className="lk-kit lk-menu la-fly la-look">
          <strong>Graph view</strong>
          {!page&&<><small>Group nodes by</small>
          <RadioGroup segmented label="Group nodes by" value={look.group} onChange={group=>setPreferences({group:group as typeof look.group})}
            options={[{id:'category',name:'Category'},{id:'parent',name:'Parent'},{id:'none',name:'None'}]}/>
          <small>Spacing</small>
          <RadioGroup segmented label="Spacing" value={look.spacing} onChange={spacing=>setPreferences({spacing:spacing as typeof look.spacing})}
            options={[{id:'compact',name:'Compact'},{id:'normal',name:'Normal'},{id:'wide',name:'Wide'}]}/></>}
          {/* A chosen folder stands alone or with everything tied to it. The choice stays for the next one. */}
          {!page&&<Switch label="With linked records" checked={asked.rest==='all'?look.linked:asked.rest==='linked'} onChange={linked=>{setPreferences({linked});if(asked.rest!=='all')change({...asked,rest:linked?'linked':'off'})}}/>}
          <Switch label="Show every name" checked={look.names==='all'} onChange={all=>setPreferences({names:all?'all':'auto'})}/>
          <Switch label="Show relation names" checked={look.links} onChange={links=>setPreferences({links})}/>
          {!page&&!!parts.length&&<Switch label="Show steps and skills" checked={look.parts} onChange={parts=>setPreferences({parts})}/>}
          {!page&&<Switch label="Show weak links" checked={look.weak} onChange={weak=>setPreferences({weak})}/>}
          {JSON.stringify(look)!==JSON.stringify(defaults)&&<Button onClick={()=>setPreferences(defaults)}>Reset view</Button>}
        </Popover.Content></Popover.Portal>
      </Popover.Root>
    </div>
    <Network model={model} layout={layout} camera={camera} connecting={connecting} still={still} manual={manual}
      onPeek={setPeek} onOpen={open} onMenu={openMenu} onMove={(key,point)=>{
        const moved=page&&visible.find(node=>node.key===key);
        if(page&&moved)page.onMove(moved.id,point);else place(key,point);
      }}
      onSelect={node=>{
        const away=node&&visible.find(item=>item.key===node.key&&item.ref.project!==project);
        if(away)openWorkspace(away.ref);
        else if(node)onSelect(node.id,here,node.key);
        else if(selection&&!draft)onSelect();
      }}
      onConnect={(from,to)=>{setConnecting(false);addRelation(from.id,from.key,to?.id)}}/>
    {!visible.length&&!page&&!pending&&<Button className="la-clear" variant="secondary" onClick={()=>change(everything)}>Clear category filters</Button>}
    <div className="la-stats"><span>{visible.length} {visible.length===1?'node':'nodes'} · {edges.length} {edges.length===1?'link':'links'}</span>
      {rowLinks&&!rowLinks.complete&&<small>Partial row links</small>}
      {scoped?.data&&!scoped.data.complete&&<small>Only the first {scoped.data.nodes.length} records fit. Choose a section on the left to see it whole.</small>}
    </div>
    <div className="la-zoom">
      <TooltipButton label="Zoom out" onClick={()=>zoom(-.15)}><Minus size={15}/></TooltipButton>
      <Scale camera={camera}/>
      <TooltipButton label="Zoom in" onClick={()=>zoom(.15)}><Plus size={15}/></TooltipButton>
      <i/>
      <TooltipButton label="Fit to screen" onClick={()=>camera.set({touched:false})}><Maximize size={15}/></TooltipButton>
    </div>
    {menu&&<Popover.Root open onOpenChange={open=>{if(!open)setMenu(undefined)}}>
      <Popover.Anchor style={{position:'fixed',left:menu.x,top:menu.y}}/>
      <Popover.Portal><Popover.Content role="menu" className="lk-kit lk-menu lk-commands" collisionPadding={10}
        onCloseAutoFocus={e=>{
          e.preventDefault();
          // An action may already have opened a field to type in.
          if(!document.activeElement?.closest('input,textarea,[contenteditable]:not([contenteditable=false])'))menu.trigger.focus({preventScroll:true});
        }} onKeyDown={event=>{
          const buttons=[...event.currentTarget.querySelectorAll('button')];
          const i=buttons.indexOf(document.activeElement as HTMLButtonElement);
          if(['ArrowUp','ArrowDown'].includes(event.key)){
            event.preventDefault();buttons[(buttons.length+i+(event.key==='ArrowUp'?-1:1))%buttons.length].focus();
          }
        }}>
        {actions.map(action=><Button role="menuitem" key={action.label} onClick={()=>{setMenu(undefined);void action.run()}}>{action.label}</Button>)}
      </Popover.Content></Popover.Portal>
    </Popover.Root>}
  </section>;
}
function Scale({camera}:{camera:Camera}){
  const scale=useSyncExternalStore(camera.subscribe,()=>Math.round(camera.view.scale*100));
  return <Button title="Fit to screen" onClick={()=>camera.set({touched:false,...scale===100&&{x:camera.view.x+.01}})}>{scale}%</Button>;
}
