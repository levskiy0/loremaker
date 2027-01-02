import type {Point} from '../entities/data';
import type {Body,Command,Frame,Link} from './layout.worker';

type Listener=()=>void;
export class Signal{
  private listeners=new Set<Listener>();
  subscribe=(listener:Listener)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener)}};
  protected emit(){for(const listener of [...this.listeners])listener()}
}

export const minScale=.2,maxScale=2.5;
export type View={x:number,y:number,scale:number,touched:boolean};
// The camera never enters React state or the simulation. Until a person moves
// it, the scene keeps itself in frame.
// How much of a board the bar with the page name covers, down to its last row.
export function below(surface:HTMLElement,least:number){
  const bar=surface.closest('.la-main')?.querySelector('.lp-head[data-floating]');
  return bar?Math.max(least,bar.getBoundingClientRect().bottom-surface.getBoundingClientRect().top+18):least;
}
// How far to move so that a spot outside of ±half stands inside again, with room for a whole card.
export function nudge(at:number,half:number,room=80){
  const inside=Math.max(0,half-room);
  return at>half?inside-at:at<-half?-inside-at:0;
}
export class Camera extends Signal{
  view:View={x:0,y:0,scale:1,touched:false};
  private size?:{width:number,height:number};
  private kept=false;
  // A map in kilometres and a sword in millimetres need their own limits.
  least=minScale;most=maxScale;
  // Going back returns to the very view a person left.
  restore(view:View){this.set(view);this.kept=true}
  // True once, for the selection that came with the restored view.
  takeKept(){const kept=this.kept;this.kept=false;return kept}
  // An opened inspector covers part of the board. Keep the rest where it was.
  // A scene that frames itself starts its own easing from the same spot.
  resize(width:number,height:number,hold=true){
    const old=this.size;
    this.size={width,height};
    if(!hold||!old?.width||!old.height)return;
    this.set({x:this.view.x+(old.width-width)/2,y:this.view.y+(old.height-height)/2});
  }
  set(next:Partial<View>){
    const view={...this.view,...next};
    if(![view.x,view.y,view.scale].every(Number.isFinite))return;
    view.scale=Math.max(this.least,Math.min(this.most,view.scale));
    const old=this.view;
    if(view.x===old.x&&view.y===old.y&&view.scale===old.scale&&view.touched===old.touched)return;
    this.view=view;
    this.emit();
  }
  // Coordinates are measured from the middle of the board.
  zoom(scale:number,at:Point={x:0,y:0}){
    const {x,y,scale:old}=this.view;
    const next=Math.max(this.least,Math.min(this.most,scale));
    this.set({scale:next,x:at.x-(at.x-x)*next/old,y:at.y-(at.y-y)*next/old,touched:true});
  }
}

// Wheels zoom at the pointer. Trackpads pan, and pinch to zoom. Every canvas
// answers alike.
export function wheelCamera(camera:Camera,event:WheelEvent,at:Point){
  event.preventDefault();
  const raw=Math.abs((event as WheelEvent & {wheelDeltaY?:number}).wheelDeltaY??0);
  const trackpad=event.deltaMode===0&&(event.deltaX!==0||raw===3*Math.abs(event.deltaY)&&raw%120!==0);
  const {x,y,scale}=camera.view;
  if(trackpad&&!event.ctrlKey&&!event.metaKey)camera.set({x:x-event.deltaX,y:y-event.deltaY,touched:true});
  else{
    const by=Math.max(-240,Math.min(240,event.deltaY*(event.deltaMode===1?30:1)));
    camera.zoom(scale*Math.exp(-by*(event.ctrlKey?.01:.0018)),at);
  }
}

export type Item={key:string,r:number,pad:number,drop:number,group:number,fixed?:Point};
export type Input={signature:string,topology:string,arrangement:string,items:Item[],links:Link[],focus:number,
  manual?:(index:number)=>Point,still:boolean,aspect:number,spacing?:number};

// Session coordinates of one board. The worker owns the physics, this class
// owns the last positions, so a changed view or a pan never restarts it.
export class Layout extends Signal{
  readonly points=new Map<string,Point>();
  epoch=0;frameEpoch=0;runs=0;frames=0;resets=0;
  settled=true;
  ready=false;
  held?:string;
  private still=false;
  private worker?:Worker;
  private signature?:string;
  private topology?:string;
  private items:Item[]=[];
  private fixed=new Set<string>();
  private frame?:Frame;
  private request=0;
  private arrangement?:string;
  // The node the picture was built around. Choosing another one later leads
  // the eye, not the layout.
  private center?:string;
  // Nodes still on their way. News in the middle of it does not freeze them.
  private loose=new Set<string>();

  sync({signature,topology,arrangement,items,links,focus,manual,still,aspect,spacing=1}:Input){
    if(signature===this.signature)return;
    const same=topology===this.topology;
    const pads=new Map(this.items.map(item=>[item.key,item.pad]));
    this.signature=signature;this.topology=topology;this.items=items;this.still=still;
    this.epoch++;
    this.frame=undefined;
    this.fixed=new Set(items.filter(item=>item.fixed).map(item=>item.key));
    const known=items.filter(item=>this.points.has(item.key)).length;
    if(this.points.size>600){
      const current=new Set(items.map(item=>item.key));
      for(const key of this.points.keys())if(!current.has(key))this.points.delete(key);
    }
    const linked=new Map<number,number[]>();
    for(const {source,target} of links){
      linked.set(source,[...linked.get(source)??[],target]);
      linked.set(target,[...linked.get(target)??[],source]);
    }
    const fresh=new Set(items.filter(item=>!this.points.has(item.key)));
    items.forEach((item,i)=>{
      if(item.fixed){this.points.set(item.key,item.fixed);return}
      if(manual){this.points.set(item.key,manual(i));return}
      if(!fresh.has(item))return;
      // A new node grows out of a neighbor that is already on the board.
      const near=known?linked.get(i)?.find(n=>!fresh.has(items[n])):undefined;
      const origin=near===undefined?undefined:this.points.get(items[near].key);
      // Everything else starts on its group's side of the board.
      const angle=origin||item.group<0?i*2.39996:item.group*2.39996+i%7*.13;
      const distance=origin?34:i===focus?0:item.group<0?46*Math.sqrt(i+1):220+i%5*40;
      this.points.set(item.key,{x:(origin?.x??0)+Math.cos(angle)*distance,y:(origin?.y??0)+Math.sin(angle)*distance});
    });
    const free=items.length-this.fixed.size;
    if(manual||!free||items.length<2&&!known){
      if(items.length===1&&!manual&&free)this.points.set(items[0].key,{x:0,y:0});
      this.post({type:'stop'});
      this.finish();
      return;
    }
    if(typeof Worker==='undefined'){this.finish();return}
    if(!this.worker){
      this.worker=new Worker(new URL('./layout.worker.ts',import.meta.url));
      this.worker.onmessage=({data}:MessageEvent<Frame>)=>this.receive(data);
      // Keep the board usable if the worker cannot start.
      this.worker.onerror=()=>this.finish();
      document.addEventListener('visibilitychange',this.visibility);
    }
    const cold=known<items.length/2,again=cold||arrangement!==this.arrangement;
    this.arrangement=arrangement;
    if(again)this.center=items[focus]?.key;
    // What a person already sees keeps its place. Only new nodes look for
    // one, unless a table opened and its neighbors have to make room. A node
    // that got a picture is larger now: its own group moves apart for it.
    const more=(item:Item)=>item.pad-(pads.get(item.key)??item.pad),grown=items.some(item=>more(item)>60),hold=!again&&!grown;
    const larger=new Set(items.filter(item=>more(item)>4)),crowded=new Set([...larger].map(item=>item.group).filter(group=>group>=0));
    const onTheWay=this.settled?new Set<string>():this.loose;
    const settles=(item:Item)=>fresh.has(item)||larger.has(item)||crowded.has(item.group)||onTheWay.has(item.key);
    const rest=hold&&!items.some(item=>settles(item)&&!item.fixed);
    // A picture nobody has seen yet is arranged before it is shown. So are the
    // new nodes of a chosen record: everything else stands still around them.
    this.post({type:'start',epoch:this.epoch,links,focus:items.findIndex(item=>item.key===this.center),still:still||cold||hold,aspect,spacing,rest,
      alpha:cold?1:same?.2:.43,lead:cold?45:0,
      bodies:items.map(item=>({...this.points.get(item.key)!,r:item.r,pad:item.pad,drop:item.drop,group:item.group,
        fixed:!!item.fixed,held:hold&&!settles(item)}))});
    if(rest){this.finish();return}
    this.loose=new Set(items.filter(item=>!hold||settles(item)).map(item=>item.key));
    this.runs++;
    this.settled=false;
    this.emit();
  }
  private post(command:Command){this.worker?.postMessage(command)}
  private finish(){this.frameEpoch=this.epoch;this.settled=true;this.ready=true;this.emit()}
  private visibility=()=>this.post({type:document.hidden?'pause':'resume'});
  private receive(frame:Frame){
    if(frame.epoch!==this.epoch)return;
    this.frame=frame;
    this.request||=requestAnimationFrame(()=>{
      this.request=0;
      const next=this.frame;
      this.frame=undefined;
      if(!next)return;
      this.items.forEach(({key},i)=>{
        if(key!==this.held&&!this.fixed.has(key))this.points.set(key,{x:next.positions[i*2],y:next.positions[i*2+1]});
      });
      this.frames++;
      this.frameEpoch=next.epoch;
      this.settled=next.settled;
      this.ready=true;
      this.emit();
    });
  }
  drag(key:string,point:Point){
    this.held=key;
    this.points.set(key,point);
    const index=this.items.findIndex(item=>item.key===key);
    // Reduced motion moves the node itself. Its neighbors stay in place.
    if(this.worker&&!this.still&&index>=0&&this.items.length>this.fixed.size){
      this.settled=false;
      this.post({type:'drag',epoch:this.epoch,index,...point});
    }
    this.emit();
  }
  release(){
    if(this.held===undefined)return;
    this.held=undefined;
    this.post({type:'release',epoch:this.epoch});
  }
  reset(){this.points.clear();this.resets++;this.signature=undefined;this.arrangement=undefined}
  // Called when the board leaves the screen. Finished positions are kept.
  close(){
    this.held=undefined;
    this.settled=true;
    cancelAnimationFrame(this.request);
    this.request=0;
    document.removeEventListener('visibilitychange',this.visibility);
    this.worker?.terminate();
    this.worker=undefined;
    // A later drag must start a new worker with the same bodies.
    this.signature=undefined;
  }
}
