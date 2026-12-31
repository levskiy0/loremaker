import {useLayoutEffect,type RefObject} from 'react';

// On a phone a panel is a sheet that comes from below. It moves with the finger:
// down puts it away, up by its header gives it almost the whole screen.
export const phone='(max-width:770px)';
const ease='cubic-bezier(.32,.72,0,1)',tall=.92,quick=.5;
export type Rest='closed'|'rest'|'tall';
// Where a released sheet settles. `shown` is its visible height and `speed` is
// in pixels per millisecond, down is positive.
export function settle(shown:number,speed:number,rest:number,full:number):Rest{
  if(speed>quick)return shown>rest?'rest':'closed';
  if(speed< -quick)return 'tall';
  if(shown<rest*.6)return 'closed';
  return shown>(rest+full)/2?'tall':'rest';
}

// Another record in the same sheet is not a new sheet, so it does not come in again.
let left=-Infinity;
const still=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
const field='input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=slider],[role=separator]';

// `inside` is an element that stands right in the panel.
export function useSheet(inside:RefObject<HTMLElement|null>,enabled:boolean){
  useLayoutEffect(()=>{
    const sheet=inside.current?.parentElement,shell=sheet?.closest<HTMLElement>('.ls-shell');
    if(!enabled||!sheet||!shell||typeof matchMedia!=='function')return;
    const narrow=matchMedia(phone);
    if(narrow.matches&&!still()&&performance.now()-left>100)sheet.animate([{translate:'0 100%'},{translate:'0 0'}],{duration:280,easing:ease});
    let rest=0,drag:{y:number,x:number,from:number,shown:number,last:number,time:number,speed:number,moving:boolean,head:boolean}|undefined;
    // A slide under way, and what is left to do once it has landed.
    let slide:Animation|undefined,landing:(()=>void)|undefined,leaving=false;
    const full=()=>shell.clientHeight*tall;
    function forget(){
      shell!.style.removeProperty('--sheet-row');
      sheet!.style.removeProperty('height');sheet!.style.removeProperty('max-height');sheet!.style.removeProperty('translate');
      delete sheet!.dataset.tall;rest=0;
    }
    function show(shown:number){
      // The view behind keeps its size while the sheet moves over it.
      sheet!.style.maxHeight='none';sheet!.style.height=Math.max(rest,shown)+'px';
      sheet!.style.translate='0 '+Math.max(0,rest-shown)+'px';
    }
    function glide(from:number,to:number,done:()=>void){
      show(to);
      if(still())return done();
      const base=Math.max(rest,from,to);
      sheet!.style.height=base+'px';
      const motion=sheet!.animate([{translate:'0 '+(base-from)+'px'},{translate:'0 '+(base-to)+'px'}],{duration:220,easing:ease,fill:'forwards'});
      slide=motion;landing=done;
      // The end of a slide can still be reported after it was cancelled.
      motion.onfinish=()=>{if(slide!==motion)return;slide=landing=undefined;show(to);done();motion.cancel()};
    }
    function close(from:number){
      leaving=true;
      glide(from,0,()=>{
        sheet!.querySelector<HTMLElement>('[data-close],[aria-label="Close inspector"]')?.click();
        // Unsaved text asks first, and then the sheet is still needed.
        setTimeout(()=>{leaving=false;if(sheet!.isConnected)forget()},60);
      });
    }
    function start(x:number,y:number,head:boolean,time:number){
      if(leaving)return;
      // A caught sheet stops where it was going, or the end of the old slide
      // would reset its size under the finger.
      slide?.cancel();slide=undefined;
      const shown=sheet!.getBoundingClientRect().height;
      drag={x,y,from:shown,shown,last:y,time,speed:0,moving:false,head};
    }
    function move(x:number,y:number,time:number):boolean{
      if(!drag)return false;
      const by=y-drag.y;
      if(!drag.moving){
        if(Math.hypot(by,x-drag.x)<6)return false;
        // The text scrolls up and tables scroll sideways as they always do.
        if(Math.abs(by)<Math.abs(x-drag.x)||!drag.head&&by<0){drag=undefined;return false}
        drag.moving=true;
        if(!rest){rest=drag.from;shell!.style.setProperty('--sheet-row',rest+'px')}
      }
      drag.speed=(y-drag.last)/Math.max(1,time-drag.time);drag.last=y;drag.time=time;
      drag.shown=Math.min(full(),Math.max(0,drag.from-by));
      show(drag.shown);
      return true;
    }
    function finish(time:number){
      const state=drag,land=slide?undefined:landing;drag=undefined;
      if(!slide)landing=undefined;
      if(!state?.moving)return land?.();
      const to=settle(state.shown,time-state.time>80?0:state.speed,rest,full());
      if(to==='closed')return close(state.shown);
      sheet!.toggleAttribute('data-tall',to==='tall');
      glide(state.shown,to==='tall'?full():rest,()=>{if(to==='rest')forget()});
    }
    // A text that is scrolled down goes back to its beginning first.
    const atTop=(node:Element)=>{for(let at:Element|null=node;at&&at!==sheet;at=at.parentElement)if(at.scrollTop>0)return false;return true};
    const touchStart=(event:TouchEvent)=>{
      const node=event.target as Element,point=event.touches[0],head=!!node.closest('header');
      if(!narrow.matches||event.touches.length>1||node.closest('dialog')||node.closest(field)&&node.closest(field)!.contains(document.activeElement)||!head&&!atTop(node)){drag=undefined;return}
      start(point.clientX,point.clientY,head,event.timeStamp);
    };
    const touchMove=(event:TouchEvent)=>{if(move(event.touches[0].clientX,event.touches[0].clientY,event.timeStamp)&&event.cancelable)event.preventDefault()};
    const touchEnd=(event:TouchEvent)=>finish(event.timeStamp);
    // A mouse in a narrow window holds the sheet by its header.
    const mouseDown=(event:PointerEvent)=>{
      if(event.pointerType==='touch'||event.button||!narrow.matches||!(event.target as Element).closest('header')||(event.target as Element).closest('button,'+field))return;
      start(event.clientX,event.clientY,true,event.timeStamp);
      const go=(next:PointerEvent)=>{if(next.buttons)move(next.clientX,next.clientY,next.timeStamp);else end(next)};
      const end=(next:PointerEvent)=>{window.removeEventListener('pointermove',go);window.removeEventListener('pointerup',end);finish(next.timeStamp)};
      window.addEventListener('pointermove',go);window.addEventListener('pointerup',end);
    };
    sheet.addEventListener('touchstart',touchStart,{passive:true});
    sheet.addEventListener('touchmove',touchMove,{passive:false});
    sheet.addEventListener('touchend',touchEnd);sheet.addEventListener('touchcancel',touchEnd);
    sheet.addEventListener('pointerdown',mouseDown);
    narrow.addEventListener('change',forget);
    return ()=>{
      left=performance.now();
      narrow.removeEventListener('change',forget);
      sheet.removeEventListener('touchstart',touchStart);sheet.removeEventListener('touchmove',touchMove);
      sheet.removeEventListener('touchend',touchEnd);sheet.removeEventListener('touchcancel',touchEnd);
      sheet.removeEventListener('pointerdown',mouseDown);
      shell.style.removeProperty('--sheet-row');
    };
  },[]);
}
