import {TabLine,type LineTab} from '../kit/TabLine';
import {useMemo} from 'react';
import {Arrival} from '../kit/Arrival';
import {EditableRows} from '../views/EditableRows';
import {useKept,useRequest,useWorkspace} from './data';
import {useSchema} from '../schema/controls';
import {folderTree,inside,totalOf,type Folder} from '../schema/tree';
import {childrenOf,pathOf,type Place} from '../places/model';
import type {Predicate} from '../host';

const flatten=(list:Folder[]):Folder[]=>list.flatMap(folder=>[folder,...flatten(folder.children)]);
const nowhere:Place[]=[];
const placed='folder/';
const anyOf=(clauses:Predicate[]):Predicate=>clauses.length===1?clauses[0]:{op:'any',clauses};
// Every record of the project as a database. A tab is one category with its
// own columns, or a folder of it. The first tab holds everything in groups.
export function Table(){
  const {folder:opened,openFolder}=useWorkspace();
  const {project}=useSchema();
  const counts=useRequest({type:'folders'});
  const names=useRequest({type:'definitions',kind:'category',limit:100});
  const found=useKept(counts?.data,project,counts?.error);
  const known=useKept(names?.data,project,names?.error);
  const places=found?.folders??nowhere;
  const roots=useMemo(()=>found?folderTree(known?.items??[],new Map(found.items.map(item=>[item.category,item.total]))):[],[found,known]);
  const all=useMemo(()=>flatten(roots),[roots]);
  const total=roots.reduce((sum,item)=>sum+totalOf(item),0);
  const place=opened?.startsWith(placed)?places.find(item=>placed+item.id===opened):undefined;
  const below=(id:string):string[]=>[id,...places.filter(item=>item.parent===id).flatMap(item=>below(item.id))];
  // A folder of categories, and a category that only holds narrower ones, show all of those together.
  const held=place?.kind==='categories'?all.filter(item=>item.folder&&below(place.id).includes(item.folder)):[];
  const folder=place?place.of:opened?.startsWith(placed)?undefined:opened;
  const own=all.find(item=>item.id===folder),gathers=!place&&!!own&&!own.total&&!!own.children.length;
  const groups=place?held:gathers?[own!]:[];
  const within=useMemo<Predicate|undefined>(()=>place?.of?{op:'in-folder',folder:place.id}:groups.length?anyOf(groups.map(item=>({op:'descendant-of',category:item.id}))):undefined,[place?.id,groups.map(item=>item.id).join()]);
  const kinds=useMemo(()=>(groups.length?[...new Set(groups.flatMap(item=>flatten([item])))]:all).filter(item=>item.total).slice(0,40),[all,within]);
  const tab=(id:string|undefined,name:string,count:number,child?:boolean):LineTab=>({id:id??'',name,count,child,label:name+', '+count+(count===1?' record':' records')});
  const size=(item:Place)=>below(item.id).reduce((sum,id)=>sum+(places.find(other=>other.id===id)?.total??0),0);
  const shelf=(parent:string|undefined,of?:string):LineTab[]=>childrenOf(places,parent,'records',of).flatMap(item=>[tab(placed+item.id,item.name||'Untitled',size(item),true),...shelf(item.id,of)]);
  // Folders and subcategories follow their open parent, so the line stays short.
  const open=(item:Folder,top:boolean):LineTab[]=>[tab(item.id,item.name,item.total||totalOf(item),!top),...shelf(undefined,item.id),...item.children.flatMap(child=>open(child,false))];
  const line=[tab(undefined,'All',total),
    ...place?.kind==='categories'?[tab(opened,pathOf(places,place.id).map(id=>places.find(item=>item.id===id)?.name||'Untitled').join(' / '),held.reduce((sum,item)=>sum+totalOf(item),0))]:[],
    ...folder&&!own?[tab(folder,known?.items.find(item=>item.ref.id===folder)?.name??'…',0),...shelf(undefined,folder)]:[],
    ...roots.flatMap(root=>folder&&inside(root).includes(folder)?open(root,true):[tab(root.id,root.name,totalOf(root))])];
  return <section className="lr-main lr-page" aria-label="Table">
    {opened?.startsWith(placed)&&!found?<div className="ls-empty" aria-busy="true"/>:
    <Arrival of={opened??''} kind="table" rows><EditableRows key={(opened??'')+gathers} folder={gathers?undefined:folder} within={within??(place?nothing:undefined)} shelf={place?.of?place.id:undefined} title={place?place.name||'Untitled':folder?own?.name??known?.items.find(item=>item.ref.id===folder)?.name??'…':'Knowledge base'} kinds={kinds}
      tabs={roots.length?<TabLine label="Categories" tabs={line} active={opened??''} onOpen={id=>openFolder(id||undefined)}/>:undefined}/></Arrival>}
  </section>;
}
// An empty folder of categories selects no records at all.
const nothing:Predicate={op:'eq',field:'category',value:''};
