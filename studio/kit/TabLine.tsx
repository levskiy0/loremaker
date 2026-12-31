import {useLayoutEffect,useRef,useState} from 'react';
import {Ellipsis} from 'lucide-react';
import {Menu} from './Patterns';

export type LineTab={id:string,name:string,label:string,count?:number,child?:boolean};
// Tabs keep their order. The open one always has a place, even when it comes last.
export function fitting(widths:number[],room:number,active:number,more:number,gap=2):number[]{
  const size=(list:number[])=>list.reduce((sum,i)=>sum+widths[i]+gap,0);
  const all=widths.map((_,i)=>i);
  if(size(all)-gap<=room)return all;
  const shown=active>=0?[active]:[];
  for(const i of all){
    if(i===active)continue;
    if(size([...shown,i])+more>room)break;
    shown.push(i);
  }
  return shown.sort((a,b)=>a-b);
}
// A snug line is as wide as its tabs, and only as long as there is room.
export function TabLine({label,tabs,active,onOpen,snug}:{snug?:boolean,label:string,tabs:LineTab[],active:string,onOpen:(id:string)=>void}){
  const line=useRef<HTMLElement>(null),at=tabs.findIndex(tab=>tab.id===active);
  const [shown,setShown]=useState<number[]>();
  const key=JSON.stringify(tabs);
  useLayoutEffect(()=>{
    const box=line.current;
    if(!box)return;
    function measure(){
      const widths=[...box!.querySelectorAll<HTMLElement>('[data-tab]')].map(tab=>tab.offsetWidth);
      if(snug)box!.style.width=widths.reduce((sum,width)=>sum+width+2,0)+'px';
      const style=getComputedStyle(box!),room=box!.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      if(room<=0)return;
      const next=fitting(widths,room,at,44);
      setShown(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);
    }
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(box);
    // Names get their real width only when the font is there.
    void document.fonts?.ready.then(measure);
    return ()=>observer.disconnect();
  },[key,at,snug]);
  const seen=new Set(shown??tabs.map((_,i)=>i)),rest=tabs.filter((_,i)=>!seen.has(i));
  return <nav ref={line} className="lr-tabs" aria-label={label}>
    {tabs.map((tab,i)=><button type="button" key={tab.id} data-tab data-child={tab.child||undefined} data-away={!seen.has(i)||undefined} aria-hidden={!seen.has(i)||undefined} tabIndex={seen.has(i)?undefined:-1}
      aria-current={i===at?'page':undefined} aria-label={tab.label} onClick={()=>onOpen(tab.id)}>{tab.name}{tab.count!==undefined&&<small>{tab.count}</small>}</button>)}
    {!!rest.length&&<span className="lr-more"><Menu label={rest.length+' more '+label.toLowerCase()} icon={<Ellipsis size={16}/>} commands={rest.map(tab=>({name:tab.name,hint:tab.count===undefined?undefined:String(tab.count),run:()=>onOpen(tab.id)}))}/></span>}
  </nav>;
}
