import {useEffect,useState,type ComponentType,type KeyboardEvent} from 'react';
import './plain.css';

export type PlainProps={label:string,value:string,lines?:boolean,invalid?:boolean,mono?:boolean,placeholder?:string,caret?:number,className?:string,
  onChange:(text:string)=>void,onBlur?:()=>void,onKeyDown?:(event:KeyboardEvent)=>void};
// Kept by hand: a lazy component shows its fallback once more after it has
// arrived, and the first letters would be typed into that.
let Surface:ComponentType<PlainProps>|undefined;
const load=()=>import('./PlainSurface').then(module=>{Surface=module.default});
// Text that is typed right where it is read: it wraps as before, keeps its
// size and has no frame and no styles. `lines` lets Shift and Enter break it.
export function PlainText(props:PlainProps){
  const [,arrive]=useState(!!Surface);
  useEffect(()=>{if(!Surface)void load().then(()=>arrive(true),()=>{ /* The words stay readable. */ })},[]);
  return Surface?<Surface {...props}/>:<div className={'lk-plain '+(props.className??'')} data-mono={props.mono||undefined}>{props.value||'\u00a0'}</div>;
}
// The editor is fetched ahead, so that the first click already types.
export const usePlainText=(wanted:boolean)=>useEffect(()=>{if(wanted&&!Surface)void load().catch(()=>{ /* Tried again on the click. */ })},[wanted]);
