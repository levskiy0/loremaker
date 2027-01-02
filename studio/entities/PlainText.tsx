import {useEffect,useLayoutEffect,useRef,useState,type ComponentType,type KeyboardEvent} from 'react';
import './plain.css';

export type PlainProps={label:string,value:string,lines?:boolean,invalid?:boolean,mono?:boolean,placeholder?:string,caret?:number,className?:string,
  // Where typing starts once the field is there. A field that only waits for a click has `still`.
  select?:boolean,still?:boolean,textClass?:string,readOnly?:boolean,node?:(box:HTMLElement|null)=>void,
  onChange:(text:string)=>void,onFocus?:()=>void,onBlur?:(event?:FocusEvent)=>void,onKeyDown?:(event:KeyboardEvent)=>void};
// Kept by hand: a lazy component shows its fallback once more after it has
// arrived, and the first letters would be typed into that.
let Surface:ComponentType<PlainProps>|undefined;
const load=()=>import('./PlainSurface').then(module=>{Surface=module.default});
// Text that is typed right where it is read: it wraps as before, keeps its
// size and has no frame and no styles. `lines` lets Shift and Enter break it.
export function PlainText(given:PlainProps){
  // A file made elsewhere may keep a number where words belong.
  const props={...given,value:String(given.value??'')};
  const [,arrive]=useState(!!Surface),[wanted,want]=useState(false);
  useEffect(()=>{if(!Surface)void load().then(()=>arrive(true),()=>{ /* The words stay readable. */ })},[]);
  // A click that came before the editor still opens it.
  return Surface?<Surface {...props} still={props.still&&!wanted}/>:<div className={'lk-plain '+(props.className??'')} data-mono={props.mono||undefined} onClick={()=>want(true)}>
    <div tabIndex={0} aria-busy className={props.textClass} onFocus={()=>want(true)}>{props.value||(props.still?<span className="lk-plain-hint">{props.placeholder}</span>:'\u00a0')}</div></div>;
}
// The editor is fetched ahead, so that the first click already types.
export const usePlainText=(wanted:boolean)=>useEffect(()=>{if(wanted&&!Surface)void load().catch(()=>{ /* Tried again on the click. */ })},[wanted]);

// A field of a panel. It saves when it is left or with Enter, and Escape takes
// the typing back. An empty one keeps the old words unless it is `optional`.
export function Words({label,value,placeholder='',save,optional,lines,className='lk-input'}:{label:string,value:string,placeholder?:string,save:(text:string)=>void,optional?:boolean,lines?:boolean,className?:string}){
  const [text,set]=useState<string>(),typed=useRef<string>(undefined),sent=useRef<string>(undefined);
  const put=(next?:string)=>{typed.current=next;set(next)};
  // The new words stay until the project has them, so the old ones never flash.
  const known=useRef(value);
  useEffect(()=>{if(known.current===value)return;known.current=value;sent.current=undefined;put()},[value]);
  function commit(){
    const next=typed.current?.trim();
    if(next===undefined||next===sent.current)return;
    if(next===value||!next&&!optional){put();return}
    sent.current=next;put(next);save(next);
  }
  const latest=useRef(commit);
  useLayoutEffect(()=>{latest.current=commit});
  // Choosing something else can take the field away before it loses focus.
  useEffect(()=>()=>latest.current(),[]);
  return <PlainText still {...{label,placeholder,lines,className}} value={text??value} onChange={put} onBlur={commit} onKeyDown={event=>{
    if(event.nativeEvent.isComposing)return;
    if(event.key==='Enter'&&!(lines&&event.shiftKey)){event.preventDefault();(event.target as HTMLElement).blur()}
    if(event.key==='Escape'&&typed.current!==undefined){event.preventDefault();event.stopPropagation();put();(event.target as HTMLElement).blur()}
  }}/>;
}
