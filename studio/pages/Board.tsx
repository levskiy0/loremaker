import {useEffect,useMemo,useState} from 'react';
import {CornerUpRight,Link2,Plus,Unlink,X} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Dialog} from '../kit/Overlays';
import {AssetPicker} from '../entities/AssetPicker';
import {useKept,useRequest,useWorkspace,type Point,useSteady} from '../entities/data';
import {useSchema} from '../schema/controls';
import {Neighborhood} from '../views/Neighborhood';
import {Camera,Layout} from '../views/layout';
import {graphView,type Placement} from '../views/registry';
import type {Ref} from '../host';
import {newId,usePageEdit,usePages,entryOf} from './data';
import {PageHead} from './PageHead';
import {PagePicker,RecordPicker} from './Pickers';
import type {SheetLink} from './types';

// Going back to a board shows it exactly where the reader left it.
const scenes=new WeakMap<object,Map<string,{layout:Layout,camera:Camera}>>();
function sceneOf(owner:object,id:string){
  let known=scenes.get(owner);
  if(!known)scenes.set(owner,known=new Map());
  let scene=known.get(id);
  if(!scene){
    scene={layout:new Layout(),camera:new Camera()};
    known.set(id,scene);
    if(known.size>50)known.delete(known.keys().next().value!);
  }
  return scene;
}
// The nearest free place around a point, so new cards never cover old ones.
export function freeSpots(taken:Point[],count:number,from:Point,step={x:190,y:130}):Point[]{
  const found:Point[]=[];
  const free=(at:Point)=>[...taken,...found].every(other=>Math.abs(other.x-at.x)>=step.x*.8||Math.abs(other.y-at.y)>=step.y*.8);
  for(let ring=0;found.length<count&&ring<60;ring++)for(let y=-ring;y<=ring;y++)for(let x=-ring;x<=ring;x++){
    if(Math.max(Math.abs(x),Math.abs(y))!==ring||found.length===count)continue;
    const at={x:Math.round(from.x+x*step.x),y:Math.round(from.y+y*step.y)};
    if(free(at))found.push(at);
  }
  return found;
}

export function Missing({kind='page'}:{kind?:string}){
  const {onSelect}=useWorkspace();
  return <div className="ls-empty"><h1>This {kind} is not available</h1><p>It was deleted, or you have no access to it.</p>
    <Button variant="secondary" onClick={()=>onSelect(undefined,'Graph')}>Open the graph</Button></div>;
}

export function Board({id}:{id:string}){
  const {client,openPage,notice,written}=useWorkspace();
  const {project,editable:now}=useSchema(),editable=useSteady(now);
  const query=useRequest({type:'sheet',ref:{project,id}});
  const sheet=useKept(query?.data,project+'/'+id,query?.error)?.sheet;
  const edit=usePageEdit(id);
  const {items:pages}=usePages();
  const [early,setEarly]=useState(new Map<string,Point>());
  const [adding,setAdding]=useState<{at?:Point}>();
  const [picturing,setPicturing]=useState<string>();
  const [linking,setLinking]=useState<{from?:string}>();
  const {layout,camera}=useMemo(()=>sceneOf(client,project+'/'+id),[client,project,id]);
  // A stored position replaces the one that was only dropped.
  useEffect(()=>{setEarly(new Map())},[query?.data]);
  const outgoing=useRequest(sheet?.links.length?{type:'sheetPage',mode:'outgoing',ref:{project,id},limit:100}:undefined);
  const targets=useKept(outgoing?.data,project+'/'+id,outgoing?.error);
  if(query?.error&&!sheet&&/NOT_FOUND/.test(query.error))return <Missing/>;
  if(!sheet)return <div className="ls-empty" aria-busy="true"/>;
  const placements=sheet.placements.map(item=>({...item,...early.get(item.id)}));
  const center=():Point=>{const {x,y,scale}=camera.view;return {x:-x/scale,y:-y/scale}};
  const local=placements.filter(item=>item.ref.project===project).map(item=>item.ref.id);
  function add(wanted:string[],at=center()){
    // A change is made again on every newer text, so what it adds is named once.
    const names=new Map(wanted.map(id=>[id,newId('at')]));
    if(wanted.every(id=>placements.some(item=>item.ref.project===project&&item.ref.id===id))){notice('It is on this board already.');return}
    void edit(doc=>{
      // A record stands on a board once. The saved board decides, the one on screen may be older.
      const old=doc.placements as Placement[]??[],ids=wanted.filter(id=>!old.some(item=>item.ref.project===project&&item.ref.id===id));
      if(!ids.length)return doc;
      const spots=freeSpots(old.map((item,i)=>({x:item.x??i*190,y:item.y??0})),ids.length,at);
      return {...doc,placements:[...old,...ids.map((entity,i)=>({id:names.get(entity)!,ref:{project,id:entity},...spots[i]}))]};
    });
  }
  function move(placement:string,point:Point){
    setEarly(old=>new Map(old).set(placement,point));
    void edit(doc=>({...doc,placements:(doc.placements as Placement[]).map(item=>item.id===placement?{...item,...point}:item)}))
      .then(done=>{if(!done)setEarly(old=>{const next=new Map(old);next.delete(placement);return next})});
  }
  const remove=(placement:string)=>edit(doc=>({...doc,placements:(doc.placements as Placement[]).filter(item=>item.id!==placement)
    .map(item=>{if(item.parentPlacement!==placement)return item;const {parentPlacement,...rest}=item;return rest}),
    links:(doc.links as SheetLink[]??[]).filter(link=>link.fromPlacement!==placement)}),'Removed from this page');
  const picture=(placement:string,asset?:Placement['asset'])=>edit(doc=>({...doc,placements:(doc.placements as Placement[]).map(item=>{
    if(item.id!==placement)return item;
    const {asset:_,...rest}=item;
    return asset?{...rest,asset}:rest;
  })}));
  const link=(to:Ref,label:string,from?:string,id=newId('link'))=>edit(doc=>({...doc,links:[...doc.links as SheetLink[]??[],
    {id,label,to,...from&&{fromPlacement:from}}]}));
  const unlink=(target:string)=>edit(doc=>({...doc,links:(doc.links as SheetLink[]).filter(item=>item.id!==target)}));
  async function follow(item:SheetLink){
    try{
      // A link is on screen before it is in the file that is asked about it.
      await written();
      const result=await client.query({type:'sheetFollow',sheet:{project,id},link:item.id});
      if(result.state!=='ready'||!result.sheetRef){notice(result.state==='denied'?'You have no access to that page.':'That page is not available.');return}
      if(result.sheetRef.project!==project){notice('That page belongs to another project.');return}
      const target=pages.find(entry=>entry.ref.id===result.sheetRef!.id)??
        entryOf({...(await client.query({type:'sheet',ref:result.sheetRef})).sheet,ref:result.sheetRef});
      openPage(target.page,result.focus?.id);
      if(result.focusState==='unavailable')notice('The linked record is no longer there.');
    }catch{notice('That page is not available.')}
  }
  const name=(ref:Ref)=>pages.find(entry=>entry.ref.id===ref.id)?.name;
  return <div className="lp-canvas" key={id}>
    <Neighborhood sheet={{id,view:sheet.view??graphView,placements,layout,camera,onMove:move,
      onAdd:(ids,at)=>ids?add(ids,at):setAdding({at}),
      actions:placement=>[...sheet.links.filter(item=>item.fromPlacement===placement).map(item=>({label:'Go to '+(name(item.to)??item.label??'page'),run:()=>void follow(item)})),
        ...editable?[{label:'Picture on this page',run:()=>setPicturing(placement)},{label:'Link to a page',run:()=>setLinking({from:placement})},{label:'Remove from this page',run:()=>void remove(placement)}]:[]]}}/>
    <PageHead id={id} name={sheet.name??'Untitled'} mode="graph" floating>
      {editable&&<><Button onClick={()=>setAdding({})}><Plus size={15}/>Add records</Button>
        <Button variant="icon" aria-label="Link to a page" title="Link to a page" onClick={()=>setLinking({})}><Link2 size={15}/></Button></>}
    </PageHead>
    {!placements.length&&<div className="lp-note"><h2>An empty board</h2><p>{editable?'Add records, or drag them here from the panel on the left.':'Nothing was placed here yet.'}</p>
      {editable&&<Button variant="primary" onClick={()=>setAdding({})}><Plus size={15}/>Add records</Button>}</div>}
    {!!sheet.links.length&&<nav className="lp-links" aria-label="Linked pages">
      {sheet.links.map(item=>{
        const state=targets?.items.find(row=>row.link?.id===item.id)?.target;
        const missing=item.to.project===project&&(state?state.state!=='ready':targets&&!name(item.to));
        return <span key={item.id} data-missing={missing||undefined}>
          {missing?<em title={item.label}><Unlink size={13}/>Page deleted</em>:
            <Button onClick={()=>void follow(item)}><CornerUpRight size={14}/>{name(item.to)??state?.name??item.label??'Page'}</Button>}
          {editable&&<Button variant="icon" aria-label={'Remove link to '+(name(item.to)??item.label??'page')} title="Remove link" onClick={()=>void unlink(item.id)}><X size={13}/></Button>}
        </span>;
      })}</nav>}
    {picturing&&<Dialog open title="Picture on this page" onOpenChange={()=>setPicturing(undefined)}>
      <p>Only this page changes. Everywhere else the record keeps its own picture.</p>
      <AssetPicker value={placements.find(item=>item.id===picturing)?.asset} onChange={asset=>void picture(picturing,asset)}/></Dialog>}
    {adding&&<RecordPicker present={local} onPick={ids=>add(ids,adding.at)} close={()=>setAdding(undefined)}/>}
    {linking&&<PagePicker exclude={id} onPick={entry=>void link(entry.ref,entry.name,linking.from)} close={()=>setLinking(undefined)}/>}
  </div>;
}
