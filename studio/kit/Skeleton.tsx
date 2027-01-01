import './skeleton.css';

export type Bones='page'|'table'|'canvas'|'cards'|'side'|'form';
const rows=(count:number)=>Array.from({length:count},(_,i)=><i key={i}/>);
// The outline of what is about to appear, in the places where it will stand.
export function Skeleton({kind}:{kind:Bones}){
  return <div className="la-bones" data-kind={kind} aria-hidden="true">{rows({page:9,table:13,canvas:7,cards:7,side:12,form:9}[kind])}</div>;
}
