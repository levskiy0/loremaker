import {useId,useMemo} from 'react';
import {MapPin} from 'lucide-react';
import {Button} from '../kit/Controls';
import {useKept,useRequest,useWorkspace} from '../entities/data';
import {useSchema} from '../schema/controls';
import {bounds,boundsOf,fitted,type At,type Shape,type Unit} from './model';
import {ShapeView} from './ShapeView';
import {sideView} from './section';
import {Ground,layered,terrainOf,Textures} from './terrain';
import './drawing.css';

// The first sheet of a drawing as a small picture, and the way into it.
export function DrawingOf({id}:{id:string}){
  const {openPage,page}=useWorkspace(),{project}=useSchema(),read=useRequest({type:'drawings',ref:{project,id}});
  const found=useKept(read?.data,project+'/'+id,read?.error),own=found?.own?.id,marked=!own&&found?.focus?.id===id?found.drawing?.id:undefined;
  if(own)return <Mini id={own} open={()=>openPage({kind:'drawing',id:own})}/>;
  if(!marked||page?.id===marked||page?.kind==='drawing'&&!page.id)return null;
  const name=found!.items.find(item=>item.ref.id===marked)?.name??'a drawing';
  return <Button className="dw-marked" onClick={()=>openPage({kind:'drawing',id:marked,focus:id})}><MapPin size={14}/>Marked on {name}</Button>;
}
export function Mini({id,open}:{id:string,open:()=>void}){
  const {project}=useSchema(),read=useRequest({type:'sheet',ref:{project,id}}),sheet=useKept(read?.data,project+'/'+id,read?.error)?.sheet,drawing=sheet?.drawing;
  const seen=useMemo(()=>{
    if(!drawing)return;
    const unit=drawing.unit,sheets=drawing.sheets??[],all=drawing.shapes??[],on=(at?:string):Shape[]=>all.filter(shape=>shape.sheets?shape.sheets.includes(at!):shape.sheet===at||shape.sheet===undefined);
    const first=sheets.find(item=>on(item.id).length)??sheets[0];
    if(!first)return;
    // A picture this small says nothing more with thousands of things on it.
    const ground=(shape:Shape)=>Number(shape.type==='item'||shape.type==='door'),list=fitted(on(first.id).filter(shape=>shape.type!=='dimension'&&shape.type!=='text'),unit).sort((a,b)=>ground(a)-ground(b)).slice(0,500),parts=sideView(all,first,sheets,unit).slice(-500);
    const boxes=[...list.map(shape=>boundsOf(shape,unit)),...parts];
    if(!boxes.length)return;
    const box=bounds(boxes.flatMap(({x,y,width,height}):At[]=>[[x,y],[x+width,y+height]])),edge=Math.max(box.width,box.height)*.05||1;
    const terrain=terrainOf(first,list,unit);
    return {terrain,floor:first.id,unit,list:terrain?layered(list):list,parts,near:Math.max((box.width+edge*2)/420,(box.height+edge*2)/170),view:[box.x-edge,box.y-edge,box.width+edge*2,box.height+edge*2].join(' ')};
  },[drawing]);
  if(!sheet)return null;
  const name=sheet.name??'Drawing';
  return <button type="button" className="dw-mini" aria-label={'Open the drawing '+name} title="Open the drawing" onClick={open}>
    {seen?<svg className="dw-svg" viewBox={seen.view} aria-hidden="true" key={seen.near} data-near={seen.near}><Picture {...seen}/></svg>:<span>{name}</span>}</button>;
}
function Picture({floor,unit,list,parts,terrain,near}:{floor:string,unit:Unit,list:Shape[],parts:ReturnType<typeof sideView>,terrain?:ReturnType<typeof terrainOf>,near:number}){
  const marks='dm'+useId().replace(/\W/g,'');
  return <>{terrain&&<Textures id={marks} near={near}/>}<g data-map={terrain?'':undefined}>{terrain&&<Ground shapes={list} terrain={terrain}/>}
  {parts.map((part,i)=><rect key={i} className="dw-part" data-kind={part.kind} data-cut={part.cut||undefined} data-look={part.look} x={part.x} y={part.y} width={part.width} height={part.height}/>)}
  {list.map(shape=><ShapeView key={shape.id} shape={shape} unit={unit} floor={shape.sheets&&floor} terrain={terrain} marks={marks}/>)}</g></>;
}
