import {ArrowUpDown,Boxes,BrickWall,DoorOpen,Hexagon,MapPin,MousePointer2,Route,Ruler,Slice,Spline,SquareDashed,Type,type LucideIcon} from 'lucide-react';
import type {ShapeType,SheetKind,Unit} from './model';

export type Tool='select'|ShapeType|'view';
// How a kind of shape can look. The first one is what a new shape gets.
export const looks:Partial<Record<ShapeType,[string,string][]>>={
  place:[['pin','Pin'],['number','Number']],
  line:[['road','Road'],['path','Path'],['rail','Rail'],['river','River'],['ferry','Sea way'],['edge','Edge'],['thin','Thin line'],['border','Border']],
  area:[['zone','Zone'],['land','Land'],['water','Water'],['forest','Forest'],['sand','Sand'],['rock','Rock'],['solid','Solid body'],['lava','Lava'],['acid','Acid'],['swamp','Swamp'],['oil','Oil'],['building','Building'],['steel','Steel'],['wood','Wood'],['leather','Leather'],['gold','Gold'],['glass','Glass']],
  room:[['room','Room'],['hall','Hall'],['service','Service'],['open','Open space']],
  wall:[['wall','Wall'],['glass','Glass'],['fence','Fence']],
  door:[['door','Door'],['double','Double door'],['gate','Gate'],['window','Window'],['opening','Opening']],
  item:[['item','Thing'],['shelf','Shelf'],['table','Table'],['round','Round'],['column','Column'],['plant','Plant']],
  lift:[['stairs','Stairs'],['lift','Lift'],['ramp','Ramp']]
};
export const lookOf=(type:ShapeType,look?:string)=>look??looks[type]?.[0][0]??type;
// What a shape without a name of its own is called.
export const named=(shape:{type:ShapeType,look?:string})=>looks[shape.type]?.find(([look])=>look===shape.look)?.[1]??tools[shape.type].name;
export const tools:Record<Tool,{name:string,icon:LucideIcon,key?:string,hint?:string}>={
  select:{name:'Select',icon:MousePointer2,key:'v'},
  place:{name:'Place',icon:MapPin,key:'p',hint:'Click where it is'},
  line:{name:'Line',icon:Spline,key:'l',hint:'Click from corner to corner. Enter finishes'},
  area:{name:'Area',icon:Hexagon,key:'a',hint:'Drag a rectangle, or click its corners'},
  room:{name:'Room',icon:SquareDashed,key:'r',hint:'Drag a rectangle, or click its corners'},
  wall:{name:'Wall',icon:BrickWall,key:'w',hint:'Click from corner to corner. Enter finishes'},
  door:{name:'Door or window',icon:DoorOpen,key:'d',hint:'Click on a wall, or pull along it as far as it should open'},
  item:{name:'Thing',icon:Boxes,key:'i',hint:'Drag its size, or click to stamp the last one'},
  dimension:{name:'Size',icon:Ruler,key:'m',hint:'Click both ends'},
  text:{name:'Text',icon:Type,key:'t',hint:'Click where it begins'},
  lift:{name:'Stairs or lift',icon:ArrowUpDown,key:'s',hint:'Click where it stands'},
  route:{name:'Way on foot',icon:Route,key:'f',hint:'Click from stop to stop. Open another floor below and go on there. Enter finishes'},
  view:{name:'Side view',icon:Slice,key:'x',hint:'Draw a line. You see what lies to its left'}
};
const order:Record<'territory'|'building'|'object',Tool[]>={
  territory:['place','line','area','dimension','text'],
  building:['room','wall','door','item','lift','place','dimension'],
  object:['line','area','item','dimension','text']
};
// What fits this sheet comes first, the rest waits one click away.
export function toolsFor(kind:SheetKind,inside:boolean):{main:Tool[],more:Tool[]}{
  const main=order[kind!=='plan'?'object':inside?'building':'territory'];
  const all:Tool[]=['place','line','area','room','wall','door','item','lift','route','dimension','text','view'];
  return {main,more:all.filter(tool=>!main.includes(tool)&&(kind==='plan'||!['room','wall','door','lift','route','view'].includes(tool)))};
}
export const polyline=(tool:Tool)=>tool==='line'||tool==='wall'||tool==='route'||tool==='dimension'||tool==='view';
export const outline=(tool:Tool)=>tool==='area'||tool==='room';
export const kindNames:Record<SheetKind,string>={plan:'Plan',section:'Section',facade:'Facade',wall:'Wall',view:'Drawing'};
export const unitNames:Record<Unit,string>={mm:'Millimetres',cm:'Centimetres',m:'Metres',km:'Kilometres'};
