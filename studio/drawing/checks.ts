import {isSolid,away,boundsOf,footprints,inside,measure,metres,spanOf,touching,type At,type Drawing,type FieldLink,type Shape} from './model';

export type Issue={code:'in-wall'|'overlap'|'closed'|'narrow'|'size',shapes:string[],sheet?:string,where?:string,text:string};
// What stops the plan from working comes before what only makes it tight.
export const troubles:[Issue['code'],string][]=[['size','Differs from its record'],['in-wall','Stands in a wall'],['overlap','In the same place'],['closed','No way in'],['narrow','Tight passages']];

// How deep two convex outlines lie in each other, or minus the gap.
function depth(a:At[],b:At[]):number{
  let least=Infinity;
  for(const outline of [a,b])outline.forEach((from,i)=>{
    const to=outline[(i+1)%outline.length],size=Math.hypot(to[0]-from[0],to[1]-from[1]);
    if(!size)return;
    const n=[(to[1]-from[1])/size,-(to[0]-from[0])/size],reach=(list:At[])=>{const all=list.map(([x,y])=>x*n[0]+y*n[1]);return [Math.min(...all),Math.max(...all)]};
    const [p,q]=reach(a),[r,s]=reach(b);
    least=Math.min(least,Math.min(q,s)-Math.max(p,r));
  });
  return least;
}
const gap=(a:At[],b:At[])=>Math.min(...a.map(point=>away(point,b,true)),...b.map(point=>away(point,a,true)));
// Two things meet only where their heights do.
const level=(a:Shape,b:Shape)=>{const [p,q]=[a.up??0,b.up??0];return (a.high===undefined||p+a.high>q)&&(b.high===undefined||q+b.high>p)};

export function findIssues({unit,sheets=[],shapes=[]}:Drawing,value?:(field:FieldLink)=>number|undefined,name:(shape:Shape)=>string=shape=>shape.name??shape.type):Issue[]{
  const found:Issue[]=[],slack=metres(.02,unit),narrow=metres(.8,unit),row=metres(.4,unit);
  for(const sheet of sheets.filter(sheet=>sheet.kind==='plan')){
    const here=shapes.filter(shape=>shape.sheet===undefined||shape.sheet===sheet.id),rooms=here.filter(shape=>shape.type==='room').map(shape=>({shape,box:boundsOf(shape,unit),outline:footprints(shape,unit)[0]}));
    const add=(code:Issue['code'],list:Shape[],text:string)=>{
      const at=list[0].at,room=at&&rooms.find(({box,outline})=>touching(box,{x:at[0],y:at[1],width:0,height:0})&&inside(outline,at));
      found.push({code,shapes:list.map(shape=>shape.id),sheet:sheet.id,...room&&{where:name(room.shape)},text});
    };
    const place=(shape:Shape)=>({shape,box:boundsOf(shape,unit),outlines:footprints(shape,unit)});
    const items=here.filter(shape=>shape.type==='item').map(place),walls=here.filter(shape=>shape.type==='wall').map(place);
    for(const {shape,box,outlines} of items)for(const wall of walls)
      if(level(shape,wall.shape)&&touching(box,wall.box)&&outlines.some(a=>wall.outlines.some(b=>depth(a,b)>slack))){add('in-wall',[shape,wall.shape],name(shape)+' stands in a wall');break}
    for(const body of here.filter(isSolid).map(place))for(const {shape,box} of items)
      if(level(shape,body.shape)&&touching(box,body.box)&&inside(body.outlines[0],shape.at!))add('in-wall',[shape,body.shape],name(shape)+' stands in '+name(body.shape));
    items.sort((a,b)=>a.box.x-b.box.x);
    items.forEach((a,i)=>{
      for(let k=i+1;k<items.length&&items[k].box.x<=a.box.x+a.box.width+narrow;k++){
        const b=items[k];
        if(!level(a.shape,b.shape)||!touching({x:a.box.x-narrow,y:a.box.y-narrow,width:a.box.width+2*narrow,height:a.box.height+2*narrow},b.box))continue;
        if(a.outlines.some(p=>b.outlines.some(q=>depth(p,q)>slack)))add('overlap',[a.shape,b.shape],name(a.shape)+' and '+name(b.shape)+' stand in the same place');
        else{
          const free=Math.min(...a.outlines.flatMap(p=>b.outlines.map(q=>gap(p,q))));
          if(free>row&&free<narrow-slack)add('narrow',[a.shape,b.shape],'Only '+measure(free,unit)+' between '+name(a.shape)+' and '+name(b.shape));
        }
      }
    });
    const ways=here.filter(shape=>shape.type==='door'&&shape.look!=='window'||shape.type==='lift');
    // A plan without any doors says nothing about ways in.
    if(ways.length)for(const room of here.filter(shape=>shape.type==='room')){
      const [outline]=footprints(room,unit),reach=metres(.35,unit);
      if(!ways.some(way=>away(way.at!,outline,true)<=reach||way.type==='lift'&&inside(outline,way.at!)))add('closed',[room],name(room)+' has no way in');
    }
  }
  if(value)for(const shape of shapes)if(shape.type==='dimension'&&shape.field){
    const wanted=value(shape.field),drawn=spanOf(shape);
    if(wanted!==undefined&&Math.abs(wanted-drawn)>Math.max(wanted*1e-3,metres(.001,unit)*.5))found.push({code:'size',shapes:[shape.id],sheet:shape.sheet,text:'Drawn '+measure(drawn,unit)+', the record says '+measure(wanted,unit)});
  }
  const rank=(issue:Issue)=>troubles.findIndex(([code])=>code===issue.code);
  return found.sort((a,b)=>rank(a)-rank(b));
}
