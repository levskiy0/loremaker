import {Fragment,useEffect,useRef,useState,type CSSProperties,type MouseEvent,type KeyboardEvent} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {Hand,Layers,Maximize,Minus,MousePointer2,Plus,Settings2,SlidersHorizontal,TableOfContents} from 'lucide-react';
import {Button,MultiSelect,Pager,pageSize,pageStart} from '../kit/Controls';
import {Switch} from '../kit/Inputs';
import {TooltipButton} from '../kit/Overlays';
import {useNames,useSchema} from '../schema/controls';
import type {Summary} from '../host';
import {categoryOf,NodeContent,nodeSize,useGraphSettings} from './ViewEditor';
import {project as projectScene,type Anchor,type ScenePlacement} from './Projection';
import {Rows,rowHeight,type Port} from './Rows';
import {ruleFor} from './registry';
import {sameRef,type RowWindow} from './anchors';
import {tint} from '../entities/Picture';
import {useFaces,useRequest,useWindow,useWorkspace,type Point} from '../entities/data';
import './graph.css';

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
function boundary(shape:string|undefined,x:number,y:number){
  const a=Math.abs(x),b=Math.abs(y);
  if(shape==='square')return 31/Math.max(a,b);
  if(shape==='diamond')return 31/(a+b);
  if(shape==='hexagon')return 31/Math.max(a+b/2,b);
  return 31;
}
type MenuState={item?:ScenePlacement,point?:Point,trigger:HTMLElement,x:number,y:number};
export function Neighborhood(){
  const {selection,placementKey,client,records,drafts,onSelect,create,createCategory,edit,addRelation,positions,place}=useWorkspace();
  const {editable,project}=useSchema();
  const surface=useRef<HTMLElement>(null);
  const [bounds,setBounds]=useState({width:900,height:750});
  useEffect(()=>{
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(([entry])=>setBounds(entry.contentRect));
    observer.observe(surface.current!);
    return ()=>observer.disconnect();
  },[]);
  const [depth,setDepth]=useState<1|2|3>(2);
  const [showWeak,setWeak]=useState(false);
  const [list,setList]=useState(false);
  const [hand,setHand]=useState(false);
  const [start,setOffset]=useState(0);
  const [filters,setFilters]=useState<string[]>([]);
  const [scale,zoom]=useState(1);
  const [pan,move]=useState<Point>({x:0,y:0});
  const [hover,setHover]=useState<string>();
  const [menu,setMenu]=useState<MenuState>();
  const world=useRef<HTMLDivElement>(null);
  const drag=useRef<{id?:string,x:number,y:number,origin:Point,active:boolean}>(undefined);
  const draft=selection?drafts.read({project,id:selection}):undefined;
  const anchor=draft&&!draft.original?undefined:selection;
  const ref={project,id:anchor??records[0]?.ref.id};
  const graph=useWindow(ref.id?{type:'neighbors',ref,depth,includeContainment:true}:undefined);
  const window=graph.data;
  const settings=useGraphSettings();
  const [windows,changeFrame]=useState(new Map<string,RowWindow>());
  const placed=[...new Set(settings.placements.filter(p=>p.ref.project===project).map(p=>p.ref.id))].slice(0,50);
  const extra=useRequest(placed.length?{type:'page',ids:placed}:undefined);
  const all=new Map<string,Summary>();
  // Reserve room for saved occurrences without reordering entities
  // already in this neighborhood. Auto-layout depends on that order.
  const reserved=new Set(extra?.data?.items.map(item=>item.ref.id));
  for(const item of [...window?.nodes??[],...records,...extra?.data?.items??[]]){
    const id=item.ref.id;
    if(all.has(id)||id===project)continue;
    if(reserved.delete(id)||all.size+reserved.size<200)all.set(id,item);
  }
  const faces=useFaces([...all.keys()]);
  const categories=new Map<string,string>();
  for(const item of all.values())if(item.category)categories.set(item.category,faces.get(item.ref.id)?.categoryName??item.category);
  const nodes=[...all.values()].filter(item=>!filters.length||filters.includes(item.category??''))
    .map(item=>({...item,hint:categoryOf(item,faces.get(item.ref.id))}));
  const sheet={...settings,id:project};
  const initial=projectScene({nodes,edges:window?.edges??[],derive:true},sheet);
  const tables=initial.placements.filter(p=>['rows','collapsed'].includes(p.appearance.children.name)).slice(0,50);
  const parents=[...new Set(tables.map(p=>p.ref.id))];
  const links=useRequest(editable&&parents.length>0?{type:'rowLinks',parents}:undefined)?.data;
  const frames=new Map(tables.flatMap(t=>windows.has(t.key)?[[t.key,windows.get(t.key)!] as const]:[]));
  const merged=new Map<string,Summary>();
  for(const item of [...tables.map(t=>t.item),...links?.nodes??[],...nodes]){
    if(filters.length&&item.category&&!filters.includes(item.category))continue;
    const before=merged.get(item.ref.id);
    merged.set(item.ref.id,{...before,...item});
  }
  const scene=tables.length?projectScene({nodes:[...merged.values()],edges:[...links?.edges??[],...window?.edges??[]],
    derive:true,rows:frames},sheet):initial;
  const visible=scene.placements;
  const children=new Map<string,number>();
  for(const node of nodes)if(node.parent)children.set(node.parent,(children.get(node.parent)??0)+1);
  const offset=Math.min(start,pageStart(visible.length-1));
  const anchors=new Map(visible.map(({key,x,y},i)=>[key,x!==undefined&&y!==undefined?{x,y}:
    positions.get(key)??location(i,visible.length,bounds.width,bounds.height)]));
  for(const node of visible){
    if(node.x!==undefined||positions.has(node.key)||tables.some(t=>t.key===node.key))continue;
    const point=anchors.get(node.key)!;
    for(const table of tables){
      const center=anchors.get(table.key);
      if(center&&Math.abs(point.x-center.x)<155&&point.y>center.y-80&&point.y<center.y+315){
        anchors.set(node.key,{x:point.x,y:center.y-92});
        break;
      }
    }
  }
  const sizes=new Map(visible.map(({key,appearance})=>[key,nodeSize(appearance,scale)]));
  // Each relation is drawn once. Prefer its selected occurrence when the
  // same entity is shown in multiple positions, otherwise use the first.
  const endpoints=new Map<string,ScenePlacement>();
  for(const node of visible){
    if(!endpoints.has(node.ref.id)||node.key===placementKey)endpoints.set(node.ref.id,node);
  }
  const byId=new Map(visible.map(node=>[node.id,node]));
  const ports=new Map<string,Anchor>();
  for(const port of [...scene.endpoints,...scene.proxies]){
    if(port.slot==='node')continue;
    const node=byId.get(port.placementId);
    if(node&&!endpoints.has(port.ref.id)){endpoints.set(port.ref.id,node);ports.set(port.ref.id,port)}
  }
  function pointFor(node:ScenePlacement,id:string){
    const center=anchors.get(node.key)!;
    const port=ports.get(id),frame=frames.get(node.key);
    if(!port||!frame)return center;
    const start=center.y+sizes.get(node.key)!.height/2+30;
    const offset=port.slot==='header'?-14:port.slot==='top'?0:port.slot==='bottom'?140:
      frame.top+(frame.visible.findIndex(item=>sameRef(item.ref,port.ref))+.5)*rowHeight;
    return {x:center.x,y:start+offset};
  }
  const selected=selection?endpoints.get(selection)?.key:undefined;
  function radius(node:ScenePlacement,x:number,y:number){
    const size=sizes.get(node.key)!;
    if(size.round)return boundary(faces.get(node.ref.id)?.shape,x,y);
    return Math.min(size.width/2/Math.abs(x),size.height/2/Math.abs(y));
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
  function select(id:string,key:string){if(!drag.current?.active)onSelect(id,'Graph',key);drag.current=undefined}
  function context(event:MouseEvent<HTMLElement>|KeyboardEvent<HTMLElement>,item?:ScenePlacement){
    if(!item&&(list||!editable))return;
    event.preventDefault();
    event.stopPropagation();
    const trigger=event.currentTarget;
    trigger.focus();
    const rect=trigger.getBoundingClientRect();
    const pointer='clientX' in event;
    const x=pointer?event.clientX:rect.left+rect.width/2;
    const y=pointer?event.clientY:item?rect.bottom:rect.top+rect.height/2;
    // The world is a zero-sized origin transformed by both pan and zoom.
    // Capture it before the inspector changes the available board width.
    const origin=world.current?.getBoundingClientRect();
    const point=!item&&origin?{x:(x-origin.left)/scale,y:(y-origin.top)/scale}:undefined;
    setMenu({trigger,item,x,y,point});
  }
  function reset(){place();move({x:0,y:0});zoom(1)}
  const target=menu?.item?.ref.id,key=menu?.item?.key;
  const actions=target?[
    ...editable?[{label:'Edit',run:()=>edit(target,undefined,key)},{label:'Add child',run:()=>create(target)},
      {label:'Add relation',run:()=>addRelation(target,key)}]:[],
    {label:'Open in Wiki',run:()=>onSelect(target,'Wiki',key)},
    {label:'Locate in graph',run:()=>{
      const point=key&&anchors.get(key);
      onSelect(target,'Graph',key);
      setList(false);
      move(point?{x:-point.x*scale,y:-point.y*scale}:{x:0,y:0});
    }}
  ]:[{label:'Create entity',run:()=>create(undefined,menu?.point)},{label:'Create category',run:createCategory}];
  const step=(by:number)=>zoom(value=>Math.max(.25,Math.min(2,value+by)));
  return <section ref={surface} className="la-board" aria-label="Neighborhood">
    <div className="la-rail">
      <TooltipButton label="Pointer" aria-pressed={!hand} onClick={()=>setHand(false)}><MousePointer2 size={16}/></TooltipButton>
      <TooltipButton label="Hand" aria-pressed={hand} onClick={()=>setHand(true)}><Hand size={16}/></TooltipButton>
      {editable&&<TooltipButton label="Create entity" onClick={()=>create()}><Plus size={17}/></TooltipButton>}
      <TooltipButton label="Entity list" aria-pressed={list} onClick={()=>setList(!list)}><TableOfContents size={16}/></TooltipButton>
      <Popover.Root><Popover.Trigger asChild><Button variant="icon" aria-label="Graph scope" title="Graph scope"><SlidersHorizontal size={16}/></Button></Popover.Trigger>
        <Popover.Portal><Popover.Content side="right" sideOffset={12} collisionPadding={8} className="lk-kit lk-menu la-fly">
          <strong>Categories</strong>
          <MultiSelect label="Categories" placeholder="All categories" value={filters} onChange={setFilters}
            options={[...categories].map(([id,name])=>({id,name,color:tint(id)}))}/>
        </Popover.Content></Popover.Portal>
      </Popover.Root>
      <Popover.Root><Popover.Trigger asChild><Button variant="icon" title="Graph depth" aria-label="Graph depth"><Layers size={15}/>{depth}</Button></Popover.Trigger>
        <Popover.Portal><Popover.Content side="right" sideOffset={12} collisionPadding={8} className="lk-kit lk-menu la-fly">
          <strong>Depth</strong>
          {([1,2,3] as const).map(n=><Button key={n} aria-pressed={depth===n} onClick={()=>setDepth(n)}>{n} {n===1?'step':'steps'}</Button>)}
        </Popover.Content></Popover.Portal>
      </Popover.Root>
      <Popover.Root><Popover.Trigger asChild><Button variant="icon" title="Graph settings" aria-label="Graph settings"><Settings2 size={16}/></Button></Popover.Trigger>
        <Popover.Portal><Popover.Content side="right" sideOffset={12} collisionPadding={8} className="lk-kit lk-menu la-fly">
          <Switch label="Show weak links" checked={showWeak} onChange={setWeak}/>
        </Popover.Content></Popover.Portal>
      </Popover.Root>
    </div>
    <div className={list?'la-node-list':'la-canvas'} data-hand={hand} role="group" tabIndex={list?-1:0}
      aria-label={list?'Entity list':'Graph canvas'} onContextMenu={event=>context(event)}
      onKeyDown={event=>{if(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey)context(event)}}
      onPointerDown={event=>{
      drag.current=undefined;
      if(list||event.button!==0)return;
      const node=(event.target as HTMLElement).closest<HTMLElement>('[data-entity]');
      if(!hand&&node?.dataset.fixed)return;
      const id=hand?undefined:node?.dataset.placementKey;
      drag.current={id,x:event.clientX,y:event.clientY,origin:id?anchors.get(id)!:pan,active:false};
    }} onPointerMove={event=>{
      const state=drag.current;
      if(!state||!event.buttons)return;
      const dx=event.clientX-state.x,dy=event.clientY-state.y;
      if(!state.active&&Math.hypot(dx,dy)<5)return;
      state.active=true;event.currentTarget.setPointerCapture(event.pointerId);
      if(state.id)place(state.id,{x:state.origin.x+dx/scale,y:state.origin.y+dy/scale});
      else move({x:state.origin.x+dx,y:state.origin.y+dy});
    }} onPointerUp={()=>{drag.current=undefined}} onWheel={e=>{if(!list)step(e.deltaY>0?-.1:.1)}}>
      <div ref={world} className={list?'la-list-items':'la-world'} style={list?{}:{transform:'translate('+pan.x+'px,'+pan.y+'px) scale('+scale+')'}}>
        {!list&&<svg className="la-edges" aria-hidden="true">
          <defs><marker id="edge-tip" orient="auto" refX="7" refY="3" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="6">
            <path d="M0 0 L8 3 L0 6 L2 3 Z" fill="#88b9d1"/></marker></defs>
          {edges.map(edge=>{
            const a=endpoints.get(edge.source.id),b=endpoints.get(edge.target.id);
            if(!a||!b)return null;
            const active=[a,b].some(node=>node.key===selected||node.key===hover);
            if(!showWeak&&!active&&edge.weight===1)return null;
            const start=pointFor(a,edge.source.id),end=pointFor(b,edge.target.id);
            const source=ports.get(edge.source.id),target=ports.get(edge.target.id);
            if(source&&target&&a.key===b.key)return null;
            const dx=end.x-start.x,dy=end.y-start.y,length=Math.hypot(dx,dy);
            if(!length)return null;
            const x=dx/length,y=dy/length,r=radius(a,x,y),s=radius(b,x,y);
            if(!source&&!target&&length<r+s+3)return null;
            const label=edge.type?(labels.get(edge.type)??edge.type)+' · '+edge.weight:'Parent';
            return <g key={edge.family+'/'+edge.source.id+'/'+edge.id} data-edge-id={edge.id}
              data-source-slot={source?.slot} data-target-slot={target?.slot}>
              <line x1={source?start.x+Math.sign(dx)*109:start.x+x*r} y1={source?start.y:start.y+y*r}
                x2={target?end.x-Math.sign(dx)*109:end.x-x*s} y2={target?end.y:end.y-y*s} markerEnd="url(#edge-tip)"
                stroke={active?'#8acde4':'#59677f'} strokeWidth={.6+(edge.weight??1)*.42}/>
              {(active||edges.length<15)&&<text x={(start.x+end.x)/2} y={(start.y+end.y)/2-5}>{label.slice(0,24)}</text>}
            </g>;
          })}
        </svg>}
        {(list?visible.slice(offset,offset+pageSize):visible).map(node=>{
          const {item,key,appearance,x,y}=node;
          const id=item.ref.id,point=anchors.get(key)!,face=faces.get(id);
          const size=sizes.get(key)!;
          return <Fragment key={key}><button type="button" className={list?'la-list-row':'la-node'} data-entity={id} data-placement-key={key}
            data-renderer={appearance.renderer.name} data-fixed={x!==undefined&&y!==undefined||undefined}
            data-detail={size.compact?'compact':'detailed'} data-children={appearance.children.name}
            aria-label={item.name??id} aria-pressed={selected===key} data-shape={face?.shape??'circle'}
            onClick={()=>select(id,key)} onPointerEnter={()=>setHover(key)} onPointerLeave={()=>setHover(undefined)}
            onFocus={()=>setHover(key)} onBlur={()=>setHover(undefined)}
            onContextMenu={e=>context(e,node)} onKeyDown={e=>{
              if(e.key==='ContextMenu'||(e.key==='F10'&&e.shiftKey))context(e,node);
              if(e.key==='Enter'&&e.altKey){e.preventDefault();onSelect(id,'Wiki',key)}
            }}
            style={{'--tint':tint(item.category,face?.color),left:point.x,top:point.y,
              ...(!list&&!size.round&&{width:size.width,height:size.height})} as CSSProperties}>
            <NodeContent appearance={appearance} name={item.name??id} face={face} list={list} scale={scale} count={frames.has(key)?frames.get(key)?.total??undefined:children.get(id)??0}/>
            {list&&item.category&&<small>{face?.categoryName??item.category}</small>}
          </button>
          {!list&&tables.some(t=>t.key===key)&&<div className="lr-mounted" style={{left:point.x,top:point.y+size.height/2}}>
            <Rows parent={item.ref} client={client} onSelect={onSelect} ports={counts.get(node.id)}
              columns={ruleFor(settings.view,categoryOf(item,face))?.columns}
              collapsed={node.collapsed??appearance.children.name==='collapsed'}
              onWindow={frame=>changeFrame(old=>new Map(old).set(key,frame))}/>
          </div>}
          </Fragment>;
        })}
      </div>
      {list&&<Pager offset={offset} total={visible.length} onChange={setOffset}/>}
      {!visible.length&&<Button onClick={()=>setFilters([])}>Clear category filters</Button>}
    </div>
    <div className="la-stats"><span>{visible.length} {visible.length===1?'node':'nodes'} · {edges.length} {edges.length===1?'link':'links'}</span>
      {links&&!links.complete&&<small>Partial row links</small>}
      {window?.reason&&<small>{window.reason.replaceAll('_',' ')}</small>}
      {graph.next&&<Button onClick={graph.next}>More neighbors</Button>}
    </div>
    {!list&&<div className="la-zoom">
      <TooltipButton label="Zoom out" onClick={()=>step(-.15)}><Minus size={14}/></TooltipButton>
      <Button onClick={reset}>{Math.round(scale*100)}%</Button>
      <TooltipButton label="Zoom in" onClick={()=>step(.15)}><Plus size={14}/></TooltipButton>
      <TooltipButton label="Reset layout" onClick={reset}><Maximize size={14}/></TooltipButton>
    </div>}
    {menu&&<Popover.Root open onOpenChange={open=>{if(!open)setMenu(undefined)}}>
      <Popover.Anchor style={{position:'fixed',left:menu.x,top:menu.y}}/>
      <Popover.Portal><Popover.Content role="menu" className="lk-kit lk-menu lk-commands" collisionPadding={10}
        onCloseAutoFocus={e=>{e.preventDefault();menu.trigger.focus()}} onKeyDown={event=>{
          const buttons=[...event.currentTarget.querySelectorAll('button')];
          const i=buttons.indexOf(document.activeElement as HTMLButtonElement);
          if(['ArrowUp','ArrowDown'].includes(event.key)){
            event.preventDefault();buttons[(buttons.length+i+(event.key==='ArrowUp'?-1:1))%buttons.length].focus();
          }
        }}>
        {actions.map(action=><Button role="menuitem" key={action.label} onClick={()=>{setMenu(undefined);action.run()}}>{action.label}</Button>)}
      </Popover.Content></Popover.Portal>
    </Popover.Root>}
  </section>;
}
