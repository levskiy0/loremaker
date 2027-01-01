import type {DefinitionKind,Summary} from '../host';
import {useKept,useRequest} from '../entities/data';
import {useSchema} from '../schema/controls';
import {folderTree,type Folder} from '../schema/tree';
import {childrenOf,pathOf,type Place,type PlaceKind} from '../places/model';
import {modes,usePages,type Entry as PageEntry} from '../pages/data';
import {placeKey,sectionKey,type Outline} from './outline';

// Everything in the panel that is not a record: drawings, boards and the
// definitions behind the records. Each sort stands in folders of its own.
export type SectionKind='drawings'|'pages'|'model';
export type Row=
  {kind:'part',key:string,section:SectionKind,total:number,depth:0,open:boolean}|
  {kind:'place',key:string,place:Place,total:number,depth:number,open:boolean,categories:string[]}|
  {kind:'page',key:string,entry:PageEntry,section:'drawings'|'pages',depth:number}|
  {kind:'model',key:string,item:Summary,of:DefinitionKind,depth:number,open:boolean,branch:boolean}|
  {kind:'group',key:string,of:DefinitionKind,total:number,depth:number,open:boolean};

export const modelKey=(key:string)=>'model/'+key;
export const pageKey=(id:string)=>'page/'+id;
export const sorts=['category','relation','type','field'] as const;
// A drawing that an earlier version put among the boards stays there.
export function partOf(places:Place[],entry:PageEntry){
  const kind=places.find(place=>place.id===entry.folder)?.kind;
  return kind==='pages'||kind==='drawings'?kind:entry.mode==='drawing'?'drawings' as const:'pages' as const;
}
export const shelfOf=(places:Place[],entry:PageEntry)=>places.some(place=>place.id===entry.folder)?entry.folder:undefined;
const has=(name:string|undefined,wanted:string)=>!!name?.toLowerCase().includes(wanted.toLowerCase());

export function useDefined(kind:DefinitionKind,wanted:boolean){
  const {project}=useSchema(),read=useRequest(wanted?{type:'definitions',kind,limit:100}:undefined);
  return useKept(read?.data,project+kind,read?.error)?.items;
}

export function useSections(outline:Outline,wanted:string){
  const {places,isOpen}=outline,{items,ready}=usePages(),pages=items.filter(item=>Object.hasOwn(modes,item.mode));
  const asked=isOpen(sectionKey('model'))||!!wanted||places.some(item=>item.kind==='categories');
  const category=useDefined('category',asked),relation=useDefined('relation',asked),type=useDefined('type',asked),field=useDefined('field',asked);
  const defined={category,relation,type,field},filed=(kind:DefinitionKind)=>defined[kind]??[];
  const below=(id:string):string[]=>[id,...places.filter(item=>item.parent===id).flatMap(item=>below(item.id))];

  const part=(entry:PageEntry)=>partOf(places,entry),shelf=(entry:PageEntry)=>shelfOf(places,entry);

  function leaves(section:'drawings'|'pages',folder:string|undefined,depth:number):Row[]{
    return [...childrenOf(places,folder,section).flatMap((place):Row[]=>{
      const key=placeKey(place.id),open=isOpen(key),held=below(place.id);
      return [{kind:'place',key,place,depth,open,categories:[],total:pages.filter(entry=>entry.folder&&held.includes(entry.folder)).length},
        ...open?leaves(section,place.id,depth+1):[]];
    }),...pages.filter(entry=>part(entry)===section&&shelf(entry)===folder).map((entry):Row=>({kind:'page',key:pageKey(entry.ref.id),entry,section,depth}))];
  }
  function section(section:'drawings'|'pages'):Row[]{
    const key=sectionKey(section),open=isOpen(key);
    return [{kind:'part',key,section,depth:0,open,total:pages.filter(entry=>part(entry)===section).length},...open?leaves(section,undefined,1):[]];
  }

  const definition=(item:Summary,of:DefinitionKind,depth:number):Row=>({kind:'model',key:modelKey(of+'/'+item.ref.id),item,of,depth,open:false,branch:false});
  function model():Row[]{
    const key=sectionKey('model'),open=isOpen(key),rows:Row[]=[{kind:'part',key,section:'model',depth:0,open,total:0}];
    if(!open)return rows;
    // A category in a folder stands there and no longer below its parent.
    const known=filed('category'),trees=folderTree(known.map(item=>item.folder?{...item,parent:undefined}:item),new Map(known.map(item=>[item.ref.id,0])));
    const categories=(list:Folder[],depth:number):Row[]=>list.flatMap(({id,children})=>{
      const item=known.find(item=>item.ref.id===id)!,key=modelKey('category/'+id),branch=!!children.length,open=branch&&isOpen(key);
      return [{kind:'model',key,item,of:'category',depth,open,branch},...open?categories(children,depth+1):[]];
    });
    const shelves=(parent:string|undefined,depth:number):Row[]=>childrenOf(places,parent,'categories').flatMap((place):Row[]=>{
      const key=modelKey(placeKey(place.id)),open=isOpen(key),held=below(place.id);
      return [{kind:'place',key,place,depth,open,categories:[],total:sorts.reduce((sum,kind)=>sum+filed(kind).filter(item=>item.folder&&held.includes(item.folder)).length,0)},
        ...open?[...shelves(place.id,depth+1),...categories(trees.filter(tree=>tree.folder===place.id),depth+1),
          ...sorts.slice(1).flatMap(kind=>filed(kind).filter(item=>item.folder===place.id).map(item=>definition(item,kind,depth+1)))]:[]];
    });
    rows.push(...shelves(undefined,1),...categories(trees.filter(tree=>!tree.folder),1));
    for(const of of sorts.slice(1)){
      const loose=filed(of).filter(item=>!item.folder),key=modelKey('group/'+of),open=isOpen(key);
      if(loose.length)rows.push({kind:'group',key,of,total:loose.length,depth:1,open},...open?loose.map(item=>definition(item,of,2)):[]);
    }
    return rows;
  }

  // A folder that keeps only relations or types says nothing about the lore.
  const bare=(id:string)=>{
    const held=below(id),within=(item:Summary)=>!!item.folder&&held.includes(item.folder);
    return !filed('category').some(within)&&sorts.slice(1).some(kind=>filed(kind).some(within));
  };
  return {
    ready,pages,partOf:part,shelfOf:shelf,
    // Plans have no order of their own, everything else is sorted by hand.
    sorted:pages.filter(entry=>entry.mode!=='plan'),
    rows:()=>[...section('drawings'),...section('pages')],model,
    found:(text:string):Row[]=>[...pages.filter(entry=>has(entry.name,text)).map((entry):Row=>({kind:'page',key:pageKey(entry.ref.id),entry,section:part(entry),depth:0})),
      ...sorts.flatMap(kind=>filed(kind).filter(item=>has(item.name,text)).map(item=>definition(item,kind,0)))],
    searched:sorts.every(kind=>defined[kind]),
    definition:(id:string)=>sorts.flatMap(filed).find(item=>item.ref.id===id),
    onlyModel:(place:Place)=>place.kind==='categories'&&pathOf(places,place.id).some(bare),
    // The section and the folders in which a page can be seen.
    above:(entry:PageEntry)=>[sectionKey(part(entry)),...pathOf(places,shelf(entry)).map(placeKey)]
  };
}
export type Sections=ReturnType<typeof useSections>;
export const sectionOf:Record<PlaceKind,string>={pages:'pages',drawings:'drawings',categories:'lore',records:'lore'};
