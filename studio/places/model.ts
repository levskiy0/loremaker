import type {Entity} from '../entities/Drafts';

// A folder says where something stands and nothing else. Its content keeps
// the fields of its category wherever it goes.
export type PlaceKind='pages'|'drawings'|'categories'|'records';
export const kindOf={record:'records',category:'categories',page:'pages',drawing:'drawings'} as const;
export type StoredPlace={id:string,name:string,kind:PlaceKind,of?:string,parent?:string};
export type Place=StoredPlace & {total:number};
// A definition of any sort counts as a category: both stand in the same folders.
export type Subject={type:'record'|'category'|'page'|'drawing'|'folder',id:string,name:string,category?:string};
// Without a folder it is the top level of a section (`top`) or of a category.
export type Target={top?:PlaceKind,folder?:string,category?:string,record?:string,name:string};

const byName=(a:{name:string},b:{name:string})=>a.name.localeCompare(b.name,undefined,{numeric:true});
export const childrenOf=<T extends StoredPlace>(all:T[],parent:string|undefined,kind:PlaceKind,of?:string)=>
  all.filter(item=>item.kind===kind&&item.parent===parent&&(parent!==undefined||item.of===of)).sort(byName);
export function pathOf(all:StoredPlace[],id:string|undefined):string[]{
  const path:string[]=[];
  for(let up=id;up!==undefined&&!path.includes(up);up=all.find(item=>item.id===up)?.parent)path.unshift(up);
  return path;
}
export const within=(all:StoredPlace[],id:string,folder:string)=>pathOf(all,id).includes(folder);

// The list after folders move into another one. A folder never goes into
// itself or into something it holds.
export function movePlaces(all:StoredPlace[],ids:string[],parent:string|undefined):StoredPlace[]{
  const above=all.find(item=>item.id===parent);
  return all.map(item=>{
    if(!ids.includes(item.id))return item;
    if(parent!==undefined&&(!above||above.kind!==item.kind||above.of!==item.of||within(all,parent,item.id)))throw Error(item.name+' cannot go there.');
    const {parent:_,...rest}=item;
    return parent===undefined?rest:{...rest,parent};
  });
}
// Without a folder what it held moves up one level.
export function dropPlace(all:StoredPlace[],id:string):StoredPlace[]{
  const gone=all.find(item=>item.id===id);
  return all.filter(item=>item.id!==id).map(item=>{
    if(item.parent!==id)return item;
    const {parent:_,...rest}=item;
    return gone?.parent===undefined?rest:{...rest,parent:gone.parent};
  });
}
// A record keeps its category when the folder belongs to a category above it.
export function moveRecord(doc:Entity,target:Target,places:StoredPlace[],lineOf:(category:string)=>string[]):Entity{
  const {parent:_,folder:__,...rest}=doc as Entity & {folder?:string};
  if(target.record)return {...rest,parent:target.record};
  const wanted=target.folder?places.find(item=>item.id===target.folder)?.of:target.category;
  if(!wanted)throw Error('There is no such place.');
  return {...rest,category:target.folder&&lineOf(doc.category).includes(wanted)?doc.category:wanted,...target.folder&&{folder:target.folder}} as Entity;
}
export function accepts(places:StoredPlace[],subject:Subject,target:Target):boolean{
  const folder=target.folder?places.find(item=>item.id===target.folder):undefined;
  if(target.folder&&!folder)return false;
  if(subject.type==='record')return target.record?target.record!==subject.id:folder?folder.kind==='records':!!target.category;
  if(target.record)return false;
  if(subject.type!=='folder'){const kind=kindOf[subject.type];return folder?folder.kind===kind:!target.category&&(target.top??kind)===kind}
  const own=places.find(item=>item.id===subject.id);
  if(!own)return false;
  return folder?folder.kind===own.kind&&folder.of===own.of&&!within(places,folder.id,own.id):target.category===own.of&&(target.top??own.kind)===own.kind;
}

// Sections stand as a person has put them. A new one keeps its usual neighbour.
export function arranged(usual:string[],order:string[]):string[]{
  const next=order.filter(key=>usual.includes(key));
  usual.forEach((key,i)=>{if(!next.includes(key))next.splice(i?next.indexOf(usual[i-1])+1:0,0,key)});
  return next;
}
// One section takes the place of another, and the rest close up.
export function replaced(list:string[],key:string,to:string):string[]{
  const at=list.indexOf(to);
  if(key===to||at<0||!list.includes(key))return list;
  const next=list.filter(item=>item!==key);
  next.splice(at,0,key);
  return next;
}
