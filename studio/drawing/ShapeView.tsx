import {memo,type ReactNode} from 'react';
import {closed,copies,dimensionLine,distance,flatten,legs,measure,metres,path,sizeOf,spanOf,type At,type Shape,type Unit} from './model';
import {lookOf} from './looks';
import {isGround,natureOf,textured,type Terrain} from './terrain';

// Stays the same size on screen, however far the sheet is. Each mark is told how
// near that is by itself: said once for the whole sheet, every shape of it would
// be asked again at each step of the wheel.
export function nearer(svg:SVGSVGElement|null,near:number){
  if(!svg||svg.dataset.near===String(near))return;
  svg.dataset.near=String(near);
  for(const mark of svg.querySelectorAll<SVGElement>('[data-fixed]'))mark.style.setProperty('--near',String(near));
}
const placed=(node:SVGElement|null)=>{const near=node?.ownerSVGElement?.dataset.near;if(near)node!.style.setProperty('--near',near)};
export const Fixed=({at:[x,y],turn=0,children}:{at:At,turn?:number,children:ReactNode})=>
  <g data-fixed ref={placed} style={{transform:'translate('+x+'px,'+y+'px) scale(var(--near,1)) rotate('+turn+'deg)'}}>{children}</g>;

type Props={shape:Shape,unit:Unit,color?:string,selected?:boolean,inner?:boolean,number?:number,trouble?:boolean,floor?:string,terrain?:Terrain,marks?:string};
export const ShapeView=memo(function ShapeView({shape,unit,color,selected,inner,number,trouble,floor,terrain,marks}:Props){
  const look=lookOf(shape.type,shape.look),own=shape.color??color;
  const frame={className:'dw-shape','data-wide':shape.width&&shape.type==='line'?'':undefined,'data-shape':shape.id,'data-type':shape.type,'data-look':look,'data-selected':selected||undefined,'data-trouble':trouble||undefined,
    style:own?{'--own':own} as React.CSSProperties:undefined};
  if(terrain&&isGround(shape)){
    const d=natureOf(shape,terrain);
    // The ground below everything is painted over the whole sheet already.
    return <g {...frame} data-own={own?'':undefined} className="dw-shape dw-ground" fill="none">{(shape.id!==terrain.base||selected)&&<path className="dw-fill" d={shape.id===terrain.base?path(shape.points!,true):d} style={shape.id===terrain.base?{fill:'none'}:undefined}/>}{marks&&textured.has(look)&&<path className="dw-texture" d={d} fill={'url(#'+marks+look+')'}/>}</g>;
  }
  if(shape.type==='area'||shape.type==='room')return <g {...frame} data-own={own?'':undefined}><path className="dw-fill" d={path(shape.points!,true)}/></g>;
  if(shape.type==='line'||shape.type==='route'){
    const {here,away}=legs(shape,floor),d=terrain&&shape.type==='line'&&!shape.sheets?natureOf(shape,terrain):here.map(leg=>path(leg)).join(''),wide=shape.width?{strokeWidth:shape.width,vectorEffect:'none' as const}:undefined;
    return <g {...frame} data-own={own?'':undefined} fill="none">{(look==='road'||look==='rail'||look==='river')&&<path className="dw-bed" d={d} style={wide}/>}<path className="dw-line" d={d} style={wide&&look==='road'&&terrain?{strokeWidth:shape.width!*.84,vectorEffect:'none'}:wide&&look!=='road'&&look!=='rail'?wide:undefined}/>
      {!!away.length&&<path className="dw-line dw-else" d={away.map(leg=>path(leg)).join('')}/>}
      {shape.type==='route'&&shape.points!.map(([x,y],i)=>(!shape.sheets||shape.sheets[i]===floor)&&<Fixed key={i} at={[x,y]}><circle r={i&&i<shape.points!.length-1?3:5} className="dw-stop"/></Fixed>)}</g>;
  }
  if(shape.type==='wall')return <g {...frame} data-own={own?'':undefined}><path className="dw-wall" d={path(shape.points!)} style={{strokeWidth:shape.width??metres(.2,unit)}}/></g>;
  if(shape.type==='dimension'){
    const [a,b]=dimensionLine(shape),turn=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI,upright=turn>=90?turn-180:turn<-90?turn+180:turn,said=measure(spanOf(shape),unit);
    const cap=(at:At)=><Fixed at={at} turn={turn}><path className="dw-tick" d="M-4 5 4 -5M0 -6V6"/></Fixed>;
    return <g {...frame}><path className="dw-lead" d={'M'+shape.from!.join(' ')+'L'+a.join(' ')+'M'+(shape.to as At).join(' ')+'L'+b.join(' ')}/><path className="dw-size" d={'M'+a.join(' ')+'L'+b.join(' ')}/>{cap(a)}{cap(b)}
      <Fixed at={[(a[0]+b[0])/2,(a[1]+b[1])/2]} turn={upright}><text y={-6} className="dw-number">{said}</text>{shape.field&&<path className="dw-tied" transform={'translate('+(-said.length*3.3-9)+' -10)'} d="M-1 2.6H-3A2.6 2.6 0 0 1 -3 -2.6H-1M1 -2.6H3A2.6 2.6 0 0 1 3 2.6H1M-2 0H2"/>}</Fixed></g>;
  }
  if(shape.type==='place')return <g {...frame} data-own={own?'':undefined}><Fixed at={shape.at!}>{inner&&<circle r="12" className="dw-ring"/>}<circle r={number===undefined?7:9} className="dw-pin"/>
    {number===undefined?<circle r="2.4" className="dw-dot"/>:<text className="dw-count" y="4">{number}</text>}</Fixed></g>;
  // The words of a text stand among the names. Here is only a hold for it.
  if(shape.type==='text')return <g {...frame}/>;
  const [w,h]=sizeOf(shape,unit);
  return <g {...frame} data-own={own?'':undefined}>{copies(shape).map((at,i)=><g key={i} transform={'translate('+at[0]+' '+at[1]+') rotate('+(shape.turn??0)+')'}>
    {shape.type==='door'?<Door look={look} w={w} h={h}/>:shape.type==='lift'?<Lift look={look} w={w} h={h}/>:
      look==='round'||look==='plant'||look==='column'?<ellipse className="dw-box" rx={w/2} ry={h/2}/>:<><rect className="dw-box" x={-w/2} y={-h/2} width={w} height={h}/>{look==='shelf'&&<path className="dw-detail" d={'M'+-w/2+' 0H'+w/2}/>}</>}</g>)}</g>;
});
function Door({look,w,h}:{look:string,w:number,h:number}){
  // The way through is lit on the wall, whatever closes it.
  const gap=<><rect className="dw-gap" x={-w/2} y={-h*.55} width={w} height={h*1.1}/><rect className="dw-pass" x={-w/2} y={-h*.55} width={w} height={h*1.1}/><path className="dw-jamb" d={'M'+-w/2+' '+-h*.7+'V'+h*.7+'M'+w/2+' '+-h*.7+'V'+h*.7}/></>;
  if(look==='opening')return <>{gap}<path className="dw-leaf" strokeDasharray="2 4" d={'M'+-w/2+' 0H'+w/2}/></>;
  if(look==='window')return <>{gap}<path className="dw-detail" d={'M'+-w/2+' '+-h/2+'H'+w/2+'M'+-w/2+' 0H'+w/2+'M'+-w/2+' '+h/2+'H'+w/2}/></>;
  if(look==='gate')return <>{gap}<path className="dw-leaf" strokeDasharray="4 3" d={'M'+-w/2+' 0H'+w/2}/></>;
  const leaf=(x:number,r:number)=>'M'+x+' 0V'+-Math.abs(r)+'A'+Math.abs(r)+' '+Math.abs(r)+' 0 0 '+Number(r>0)+' '+(x+r)+' 0';
  return <>{gap}<path className="dw-leaf" d={look==='double'?leaf(-w/2,w/2)+leaf(w/2,-w/2):leaf(-w/2,w)}/></>;
}
function Lift({look,w,h}:{look:string,w:number,h:number}){
  const steps=Array.from({length:7},(_,i)=>-h/2+h*(i+1)/8);
  return <><rect className="dw-box" x={-w/2} y={-h/2} width={w} height={h}/><path className="dw-detail" d={look==='lift'?'M'+-w/2+' '+-h/2+'L'+w/2+' '+h/2+'M'+w/2+' '+-h/2+'L'+-w/2+' '+h/2:
    look==='ramp'?'M'+-w/2+' '+h/2+'L0 '+-h/2+'L'+w/2+' '+h/2:steps.map(y=>'M'+-w/2+' '+y+'H'+w/2).join('')}/></>;
}
// What is being drawn right now, with the length of its last step.
export function Draft({points,round,unit,typed}:{points:At[],round:boolean,unit:Unit,typed?:string}){
  const a=points.at(-2),b=points.at(-1);
  return <g className="dw-draft">{points.length>1&&<path d={path(points,round&&points.length>2)}/>}
    {points.map((at,i)=><Fixed key={i} at={at}><circle r="4"/></Fixed>)}
    {a&&b&&<Fixed at={[(a[0]+b[0])/2,(a[1]+b[1])/2]}><text y={-9} className="dw-number">{typed?typed+' '+unit:measure(distance(a,b),unit)}</text></Fixed>}</g>;
}
export const cornersOf=(shape:Shape)=>closed(shape)?flatten(shape.points!,true):[];
