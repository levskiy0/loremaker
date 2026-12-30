import type {Summary} from '../host';
import type {Place} from '../places/model';

export type Folder={id:string,name:string,total:number,children:Folder[],folder?:string};
type Definition=Pick<Summary,'ref'|'name'|'parent'|'folder'>;

// The panel shows a category in the folder a person chose for it, and an
// empty category once a folder makes it a place of its own.
export function shelved(definitions:Definition[],totals:Map<string,number>,places:Place[]){
  const kept=new Map(totals);
  for(const {ref,folder} of definitions)if(!kept.has(ref.id)&&(folder||places.some(place=>place.of===ref.id)))kept.set(ref.id,0);
  return folderTree(definitions.map(item=>item.folder?{...item,parent:undefined}:item),kept);
}

// Folders follow the category hierarchy. A category without records stays
// only when a category below it has some, so no branch ends in nothing.
export function folderTree(definitions:Definition[],totals:Map<string,number>,names?:Map<string,string>):Folder[]{
  const known=new Map(definitions.map(item=>[item.ref.id,item]));
  const folders=new Map<string,Folder>(),roots:Folder[]=[];
  function place(id:string,path:Set<string>):Folder{
    const existing=folders.get(id);
    if(existing)return existing;
    const item=known.get(id);
    const folder={id,name:item?.name??names?.get(id)??'Untitled',total:totals.get(id)??0,children:[],...item?.folder&&{folder:item.folder}};
    folders.set(id,folder);
    const parent=item?.parent;
    if(parent&&known.has(parent)&&!path.has(parent))place(parent,new Set([...path,id])).children.push(folder);
    else roots.push(folder);
    return folder;
  }
  // The definition order keeps names sorted at every level.
  for(const {ref} of definitions)if(totals.has(ref.id))place(ref.id,new Set([ref.id]));
  for(const id of totals.keys())place(id,new Set([id]));
  const sort=(list:Folder[])=>{list.sort((a,b)=>a.name.localeCompare(b.name));for(const folder of list)sort(folder.children)};
  sort(roots);
  return roots;
}
export const inside=(folder:Folder):string[]=>[folder.id,...folder.children.flatMap(inside)];
export const totalOf=(folder:Folder):number=>folder.total+folder.children.reduce((sum,child)=>sum+totalOf(child),0);

// The first folders open by themselves until the screen is comfortably full.
export function firstOpen(folders:Folder[],room=40){
  const open:string[]=[];
  (function visit(list:Folder[]){
    for(const folder of list){
      if(open.length&&folder.total>room)continue;
      open.push(folder.id);room-=folder.total;
      visit(folder.children);
    }
  })(folders);
  return open;
}
