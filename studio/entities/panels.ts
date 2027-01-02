import {useLayoutEffect,useRef,useState,useSyncExternalStore,type RefObject} from 'react';

// There is one place on the right. What is opened from inside a panel takes
// it over and leads back. What is opened on the page starts anew.
type Panel={close:()=>void,frame:RefObject<HTMLElement|null>};
let stack:Panel[]=[],inside=false;
const listeners=new Set<()=>void>();
const put=(next:Panel[])=>{stack=next;for(const listener of listeners)listener()};
const watch=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener)}};
// A window lies over the page with its panel, so what is picked there leads
// back to it as well. Lists and menus say nothing new about where the person is.
const look=(event:Event)=>{
  const target=event.target as Element|null;
  if(target?.closest?.('.la-inspector,dialog'))inside=true;
  else if(target?.closest?.('.ls-shell')&&!target.closest('dialog,[role=dialog],[role=menu],[role=listbox]'))inside=false;
};
if(typeof document!=='undefined')for(const type of ['pointerdown','keydown'])document.addEventListener(type,look,true);

const words=(panel?:Panel)=>{
  const box=panel?.frame.current,kind=box?.querySelector('header strong')?.textContent,name=box?.querySelector('h2')?.textContent;
  return [kind,name].filter(Boolean).join(': ')||'the previous panel';
};
// The page keeps this much beside a panel. A wide panel gives way to it, down
// to its own least width, and never lies over the page.
export const room=520,least=340;
export function usePanel(frame:RefObject<HTMLElement|null>,close:()=>void,active=true,drawn=true){
  const [self]=useState<Panel>(()=>({close,frame}));
  self.close=close;
  const now=useSyncExternalStore(watch,()=>stack),at=now.indexOf(self),hidden=at>=0&&at<now.length-1,below=at>0?now[at-1]:undefined;
  useLayoutEffect(()=>{
    if(!active)return;
    const others=inside?[]:stack;
    put([...stack.filter(panel=>!others.includes(panel)),self]);
    for(const panel of others)panel.close();
    return ()=>put(stack.filter(panel=>panel!==self));
  },[active]);
  // A panel that waits below comes back as it was left.
  const left=useRef<{top:number,focus:Element|null}>(undefined);
  useLayoutEffect(()=>{
    const body=frame.current?.querySelector('.lk-body');
    if(hidden||!body)return;
    if(left.current){body.scrollTop=left.current.top;(left.current.focus as HTMLElement|null)?.focus?.({preventScroll:true});left.current=undefined}
    const keep=()=>{left.current={top:body.scrollTop,focus:frame.current?.contains(document.activeElement)?document.activeElement:left.current?.focus??null}};
    const box=frame.current!;
    box.addEventListener('click',keep,true);body.addEventListener('scroll',keep);
    return ()=>{box.removeEventListener('click',keep,true);body.removeEventListener('scroll',keep)};
  },[hidden,drawn]);
  useLayoutEffect(()=>{
    const box=frame.current,shell=box?.closest<HTMLElement>('.ls-shell'),main=shell?.querySelector<HTMLElement>(':scope>.la-main');
    if(!active||hidden||!shell||!main||!box||typeof ResizeObserver==='undefined')return;
    const fit=()=>{
      const free=shell.getBoundingClientRect().right-main.getBoundingClientRect().left;
      // A list beside a drawing is not the drawing, so it does not count as room for it.
      const list=main.querySelector<HTMLElement>('.dw-outline')?.offsetWidth??0;
      shell.style.setProperty('--panel-room',Math.max(least,free-room-list)+'px');
      shell.style.setProperty('--drawer',box.offsetWidth+'px');
    };
    const size=new ResizeObserver(fit);
    size.observe(shell);size.observe(box);size.observe(main);fit();
    return ()=>{size.disconnect()};
  },[active,hidden,drawn]);
  return {hidden,back:below&&{name:words(below),go:()=>self.close()},closeAll:()=>{for(const panel of [...stack].reverse())panel.close()}};
}
