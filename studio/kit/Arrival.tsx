import {createContext,useContext,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Skeleton,type Bones} from './Skeleton';

type Mark=(token:object,busy:boolean)=>void;
const Arriving=createContext<Mark>(()=>{});
// Whoever still waits for a part of the page says so.
export function useArriving(busy:boolean){
  const mark=useContext(Arriving),[token]=useState(()=>({}));
  useLayoutEffect(()=>{
    if(!busy)return;
    mark(token,true);
    return ()=>mark(token,false);
  },[busy,mark,token]);
}

// For a part that is read by whoever draws the page around it.
export function Awaited({busy}:{busy:boolean}){useArriving(busy);return null}

// The next part may be asked for only once this one is drawn.
const gap=16,patience=150,limit=4000;
// A page appears whole. Until all its parts are there it is laid out unseen,
// and a slow one shows its outline. Later changes of the same subject are never
// hidden. The marker stands before the page, so no element is added around it.
// `rows` keeps the bar and the tabs of a table in sight and holds back its rows.
// `head` is what is known about the subject already. It stands there from the first frame.
export function Arrival({of,kind,rows,head,children}:{of:string,kind:Bones,rows?:boolean,head?:ReactNode,children:ReactNode}){
  const above=useContext(Arriving);
  const busy=useRef(new Set<object>()),timer=useRef<ReturnType<typeof setTimeout>>(undefined),now=useRef(of);
  now.current=of;
  const [shown,show]=useState<string>(),[slow,wait]=useState<string>();
  const mark=useMemo<Mark>(()=>(token,on)=>{
    above(token,on);
    if(on)busy.current.add(token);else busy.current.delete(token);
    clearTimeout(timer.current);
    if(!busy.current.size)timer.current=setTimeout(()=>show(now.current),gap);
  },[above]);
  useLayoutEffect(()=>{
    if(!busy.current.size){show(of);return}
    const late=setTimeout(()=>wait(of),patience),end=setTimeout(()=>show(of),limit);
    return ()=>{clearTimeout(late);clearTimeout(end);wait(undefined)};
  },[of]);
  useLayoutEffect(()=>()=>clearTimeout(timer.current),[]);
  return <Arriving.Provider value={mark}>
    {shown!==of&&<div className="la-arriving" data-rows={rows} data-head={!!head||undefined} aria-hidden="true">{head&&<div className="la-head">{head}</div>}{slow===of&&<Skeleton kind={kind}/>}</div>}
    {children}
  </Arriving.Provider>;
}
