import {useLayoutEffect,useRef,useState,type CSSProperties,type RefObject} from 'react';
import {useSheet} from './sheet';

type Panel={name:string,edge:'left'|'right',initial:number,min:number,max:number};
export const panels={
  side:{name:'structure',edge:'right',initial:264,min:200,max:480},
  outline:{name:'parts of the drawing',edge:'right',initial:248,min:190,max:420},
  inspector:{name:'inspector',edge:'left',initial:456,min:340,max:860}
} satisfies Record<string,Panel>;
const key='lore.width.';
const clamp=(value:number,{min,max}:Panel)=>Math.round(Math.min(max,Math.max(min,value)));
export function readWidth(text:string|null,panel:Panel){
  const value=Number(text);
  return text&&Number.isFinite(value)?clamp(value,panel):panel.initial;
}

// The width is applied straight to the panel while dragging, so the board
// does not render on every pointer move. It is kept once the drag ends.
export function useWidth(id:keyof typeof panels){
  const panel=panels[id];
  const [width,set]=useState(()=>{try{return readWidth(localStorage.getItem(key+id),panel)}catch{return panel.initial}});
  const keep=(value:number)=>{
    const next=clamp(value,panel);
    set(next);
    try{localStorage.setItem(key+id,String(next))}catch{/* Storage can be refused. */}
  };
  return {panel,width,keep,style:{'--panel-width':width+'px'} as CSSProperties};
}
export function Resizer({target,panel,width,keep}:{target:RefObject<HTMLElement|null>}&Omit<ReturnType<typeof useWidth>,'style'>){
  // The panel gets its ref after this handle is in place, so it is found from here.
  const self=useRef<HTMLDivElement>(null);
  const drag=useRef<{x:number,from:number,now:number}>(undefined);
  // Tools of the board make way for an opened panel by its width.
  useLayoutEffect(()=>{
    const box=self.current?.parentElement;
    if(box&&panel.edge==='left')box.closest<HTMLElement>('.ls-shell')?.style.setProperty('--drawer',box.offsetWidth+'px');
  },[]);
  useSheet(self,panel.edge==='left');
  const direction=panel.edge==='right'?1:-1;
  const show=(value:number)=>target.current?.style.setProperty('--panel-width',value+'px');
  function finish(){
    const state=drag.current;
    if(!state)return;
    drag.current=undefined;
    delete document.body.dataset.resizing;
    keep(state.now);
  }
  return <div ref={self} role="separator" tabIndex={0} aria-orientation="vertical" aria-label={'Resize '+panel.name} title="Drag to resize. Double-click to reset."
    aria-valuenow={width} aria-valuemin={panel.min} aria-valuemax={panel.max} className="lk-resizer" data-edge={panel.edge}
    onPointerDown={e=>{
      if(e.button)return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      // A small window can hold the panel below its saved width.
      const from=target.current?.getBoundingClientRect().width??width;
      drag.current={x:e.clientX,from,now:from};
      document.body.dataset.resizing='';
    }}
    onPointerMove={e=>{
      const state=drag.current;
      if(!state)return;
      state.now=clamp(state.from+(e.clientX-state.x)*direction,panel);
      show(state.now);
    }}
    onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
    onDoubleClick={()=>{show(panel.initial);keep(panel.initial)}}
    onKeyDown={e=>{
      const step=e.shiftKey?48:16;
      const next=e.key==='ArrowRight'?width+step*direction:e.key==='ArrowLeft'?width-step*direction:e.key==='Home'?panel.min:e.key==='End'?panel.max:
        e.key==='Enter'?panel.initial:undefined;
      if(next===undefined)return;
      e.preventDefault();e.stopPropagation();
      show(clamp(next,panel));keep(next);
    }}/>;
}
