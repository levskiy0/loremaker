import {convert,type At,type Corner,type Drawing,type Patch,type Shape,type Sheet,type Unit} from './model';

// The file a game reads and writes: the shapes as they are, with their units.
export const writeExchange=({unit,sheets=[],shapes=[]}:Drawing,name:string)=>JSON.stringify({format:'lore-drawing',version:1,name,unit,sheets,shapes},null,1);

export function readExchange(text:string,unit?:Unit):{unit:Unit,sheets:Sheet[],shapes:Shape[]}{
  let file:{format?:string,unit?:string,sheets?:Sheet[],shapes?:Shape[]};
  try{file=JSON.parse(text)}catch{throw Error('This is not a JSON file.')}
  if(file?.format!=='lore-drawing'||!Array.isArray(file.shapes)||typeof file.unit!=='string')throw Error('This is not a drawing. It needs "format": "lore-drawing", a unit and a list of shapes.');
  const to=unit??file.unit as Unit,by=convert(1e6,file.unit,to);
  if(by===undefined)throw Error('The unit '+file.unit+' is not known. Use mm, cm, m or km.');
  const n=(value:number)=>convert(value,file.unit!,to)!,at=(point:At):At=>[n(point[0]),n(point[1])];
  const corner=([x,y,bend]:Corner):Corner=>bend===undefined?[n(x),n(y)]:[n(x),n(y),bend];
  const sized=<T extends object>(item:T,keys:string[])=>{
    const next={...item} as Record<string,unknown>;
    for(const key of keys){
      const value=next[key];
      if(typeof value==='number')next[key]=n(value);
      else if(key==='points'||key==='line'){if(Array.isArray(value))next[key]=value.map(corner)}
      else if(Array.isArray(value))next[key]=at(value as At);
    }
    return next as T;
  };
  return {unit:to,sheets:(file.sheets??[]).map(sheet=>({...sized(sheet,['level','height','depth','line']),...sheet.base&&{base:sized(sheet.base,['at','width'])}})),
    shapes:file.shapes.map(shape=>({...sized(shape,['at','points','size','from','to','up','high','width','step','offset']),
      ...shape.to&&!Array.isArray(shape.to)&&shape.to.at&&{to:{...shape.to,at:at(shape.to.at)}}}))};
}

// The same drawing in another unit. Nothing in it gets larger or smaller.
export function inUnit(drawing:Drawing,unit:Unit):Patch{
  const {sheets,shapes}=readExchange(writeExchange(drawing,''),unit),{grid}=drawing;
  return {set:{unit,...grid&&{grid:{...grid,step:convert(grid.step,drawing.unit,unit)!}}},sheets,put:shapes};
}
