import {address,anchor,type RowWindow} from './anchors';
import type {Graph,Ref,Summary} from '../host';
import {resolveAppearance,type Appearance,type CategoryHint,type Placement,type View} from './registry';

export type Sheet={id:string,kind?:'sheet',name?:string,view:View,placements:Placement[],links?:unknown[]};
export type Window={nodes:(Summary & {hint?:CategoryHint})[],edges:Graph['edges'],derive?:boolean,rows?:Map<string,RowWindow>};
export type Anchor={placementId:string,ref:Ref,slot:string,proxy:boolean};
export type ScenePlacement=Placement & {key:string,item:Summary,appearance:Appearance};
export type SceneModel={
  placements:ScenePlacement[],endpoints:Anchor[],proxies:Anchor[],edges:Graph['edges'],totals:{nodes:number,edges:number}
};
export const placementKey=(sheet:string,id:string)=>JSON.stringify([sheet,id]);
export function derivedPlacement(ref:Ref,reserved?:Set<string>):Placement{
  let id='d-'+ref.project.length+'-'+ref.project+'-'+ref.id;
  while(reserved?.has(id))id='d-'+id;
  return {id,ref};
}

// The caller supplies only its current, grant-filtered window. A placement,
// including one with a known ID from a previous window, never grants access.
export function project(window:Window,sheet:Sheet):SceneModel{
  const allowed=new Map(window.nodes.slice(0,800).map(item=>[address(item.ref),item]));
  const staged=new Map<string,ScenePlacement>();
  const used=new Set<string>();
  function add(placement:Placement){
    const source=address(placement.ref);
    const item=allowed.get(source);
    if(staged.size===800||!item||staged.has(placement.id))return;
    const hint=item.category?{...item.hint,id:item.category}:undefined;
    const key=placementKey(sheet.id,placement.id);
    staged.set(placement.id,{...placement,key,ref:item.ref,item,appearance:resolveAppearance(placement,sheet.view,hint)});
    used.add(source);
  }
  // A blank explicit sheet stays blank. Dynamic selections and the unsaved
  // neighborhood preserve query order even when overrides arrive later.
  if(window.derive){
    const reserved=new Set(sheet.placements.map(p=>p.id));
    const overrides=new Map<string,Placement[]>();
    for(const placement of sheet.placements){
      const key=address(placement.ref);
      if(!allowed.has(key))continue;
      const group=overrides.get(key)??[];
      group.push(placement);
      overrides.set(key,group);
    }
    for(const [key,item] of allowed){
      const group=overrides.get(key);
      if(group)group.forEach(add);else add(derivedPlacement(item.ref,reserved));
    }
  }else{
    for(const placement of sheet.placements)add(placement);
    // Rows are part of a placed table. They carry its keys, not cards.
    const open=new Set([...staged.values()].filter(item=>window.rows?.has(item.key)).map(item=>address(item.ref)));
    const reserved=new Set(sheet.placements.map(item=>item.id));
    for(const [key,item] of allowed){
      if(item.parent&&!used.has(key)&&open.has(address({project:item.ref.project,id:item.parent})))add(derivedPlacement(item.ref,reserved));
    }
  }
  const placements:ScenePlacement[]=[],endpoints:Anchor[]=[],proxies:Anchor[]=[];
  const containers=new Map<string,ScenePlacement>();
  for(const placement of staged.values()){
    if(window.rows?.has(placement.key)&&!containers.has(address(placement.ref)))containers.set(address(placement.ref),placement);
  }
  const explicit=new Set(sheet.placements.map(item=>item.id));
  for(const placement of staged.values()){
    const {ref,item}=placement;
    const owner=placement.parentPlacement?staged.get(placement.parentPlacement):
      item.parent&&!explicit.has(placement.id)?containers.get(address({project:ref.project,id:item.parent})):undefined;
    const frame=owner&&window.rows?.get(owner.key);
    if(owner&&frame&&owner.ref.project===ref.project&&item.parent===owner.ref.id){
      const endpoint=anchor(ref,frame.visible,{...frame,placementId:owner.id,order:item.order});
      (endpoint.proxy?proxies:endpoints).push(endpoint);
      continue;
    }
    let current=placement,folded:string|undefined;
    const seen=new Set([placement.id]);
    while(current.parentPlacement){
      if(seen.has(current.parentPlacement)){folded=undefined;break}
      const parent=staged.get(current.parentPlacement);
      if(!parent)break;
      current=parent;
      seen.add(parent.id);
      if(parent.collapsed??(parent.appearance.children.name==='collapsed'))folded=parent.id;
    }
    if(folded){
      proxies.push({placementId:folded,ref,slot:'header',proxy:true});
      continue;
    }
    placements.push(placement);
    endpoints.push({placementId:placement.id,ref,slot:'node',proxy:false});
  }
  const edges:Graph['edges']=[];
  const distinct=new Set<string>();
  for(const edge of window.edges){
    if(edges.length===3000)break;
    if(edge.family==='navigation'||!used.has(address(edge.source))||!used.has(address(edge.target)))continue;
    const key=JSON.stringify([edge.family,edge.source.project,edge.source.id,edge.id]);
    if(!distinct.has(key)){distinct.add(key);edges.push(edge)}
  }
  return {placements,endpoints,proxies,edges,totals:{nodes:placements.length,edges:edges.length}};
}
