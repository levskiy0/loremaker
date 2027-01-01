import type {SessionClient,Summary} from '../host';
import {useKept,useRequest} from '../entities/data';
import {childrenOf,pathOf,type Place} from '../places/model';
import {folderOf} from '../views/visibility';
import {useSchema} from './controls';
import {folderTree,inside,shelved,type Folder} from './tree';

// The sections of the lore as they are read: categories inside each other,
// the folders a person made and where all of it stands. A section is named by
// its category, or by `folder/` and the folder.
export type Sections={roots:Folder[],all:Folder[],places:Place[],definitions:Summary[]};
const flatten=(list:Folder[]):Folder[]=>list.flatMap(folder=>[folder,...flatten(folder.children)]);
const plain=(name?:string)=>name||'Untitled';
const placeOf=({places}:Sections,key:string)=>places.find(place=>folderOf(place.id)===key);

function build(definitions:Summary[],totals:{category:string,total:number}[],places:Place[]):Sections{
  const roots=shelved(definitions,new Map(totals.map(item=>[item.category,item.total])),places);
  return {roots,all:flatten(roots),places,definitions};
}
export function useWikiSections():Sections|undefined{
  const {project}=useSchema();
  const totals=useRequest({type:'folders'}),names=useRequest({type:'definitions',kind:'category',limit:100});
  const found=useKept(totals?.data,project,totals?.error),known=useKept(names?.data,project,names?.error);
  return found&&known?build(known.items,found.items,found.folders??[]):undefined;
}
export const nameOf=(sections:Sections,key:string)=>plain((placeOf(sections,key)??sections.all.find(item=>item.id===key)??sections.definitions.find(item=>item.ref.id===key))?.name);

// Everything above a section and the section itself, from the top down.
export function lineTo(sections:Sections,key:string):{id:string,name:string}[]{
  const line:string[]=[],add=(id:string|undefined)=>{if(id&&!line.includes(id)){line.unshift(id);return true}};
  const folders=(id:string|undefined)=>{for(const up of pathOf(sections.places,id).reverse())add(folderOf(up))};
  const place=placeOf(sections,key);
  if(place)folders(place.id);
  for(let up=place?place.of:key;up&&add(up);){
    const item=sections.definitions.find(definition=>definition.ref.id===up);
    if(item?.folder){folders(item.folder);break}
    up=item?.parent??undefined;
  }
  return line.map(id=>({id,name:nameOf(sections,id)}));
}
// What stands right inside a section: its folders first, then its categories.
export function partsOf({roots,all,places}:Sections,key?:string):string[]{
  const place=key===undefined?undefined:places.find(item=>folderOf(item.id)===key);
  const keys=(list:Place[])=>list.map(item=>folderOf(item.id));
  if(place?.kind==='records')return keys(childrenOf(places,place.id,'records'));
  if(key===undefined||place)return [...keys(childrenOf(places,place?.id,'categories')),...roots.filter(item=>item.folder===place?.id).map(item=>item.id)];
  return [...keys(childrenOf(places,undefined,'records',key)),...all.find(item=>item.id===key)?.children.map(item=>item.id)??[]];
}
// The categories, or the one folder, that a section consists of on the graph.
export function keysOf(sections:Sections,key:string):string[]{
  const place=placeOf(sections,key);
  if(place?.kind==='records')return [key];
  if(place)return partsOf(sections,key).flatMap(part=>keysOf(sections,part));
  const own=sections.all.find(item=>item.id===key);
  return own?inside(own):[];
}
export async function sectionKeys(client:SessionClient,key:string){
  const [totals,names]=await Promise.all([client.query({type:'folders'}),client.query({type:'definitions',kind:'category',limit:100})]);
  return keysOf(build(names.items,totals.items,totals.folders??[]),key);
}
