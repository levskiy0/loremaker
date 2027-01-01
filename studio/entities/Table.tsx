import {TabLine,type LineTab} from '../kit/TabLine';
import {useMemo} from 'react';
import {Arrival} from '../kit/Arrival';
import {EditableRows} from '../views/EditableRows';
import {useKept,useRequest,useWorkspace} from './data';
import {useSchema} from '../schema/controls';
import {folderTree,inside,totalOf,type Folder} from '../schema/tree';

const flatten=(list:Folder[]):Folder[]=>list.flatMap(folder=>[folder,...flatten(folder.children)]);
// Every record of the project as a database. A tab is one category with its
// own columns, and the first tab holds all of them in groups.
export function Table(){
  const {folder,openFolder}=useWorkspace();
  const {project}=useSchema();
  const counts=useRequest({type:'folders'});
  const names=useRequest({type:'definitions',kind:'category',limit:100});
  const found=useKept(counts?.data,project,counts?.error);
  const known=useKept(names?.data,project,names?.error);
  const roots=useMemo(()=>found?folderTree(known?.items??[],new Map(found.items.map(item=>[item.category,item.total]))):[],[found,known]);
  const all=useMemo(()=>flatten(roots),[roots]);
  const kinds=useMemo(()=>all.filter(item=>item.total).slice(0,40),[all]);
  const total=roots.reduce((sum,item)=>sum+totalOf(item),0);
  // Subcategories follow their open parent, so the line stays short.
  const shown=roots.flatMap(root=>folder&&inside(root).includes(folder)?flatten([root]):[root]);
  const tab=(id:string|undefined,name:string,count:number,child?:boolean):LineTab=>({id:id??'',name,count,child,label:name+', '+count+(count===1?' record':' records')});
  const line=[tab(undefined,'All',total),...folder&&!all.some(item=>item.id===folder)?[tab(folder,known?.items.find(item=>item.ref.id===folder)?.name??'…',0)]:[],
    ...shown.map(item=>tab(item.id,item.name,item.id===folder||!roots.includes(item)?item.total:totalOf(item),!roots.includes(item)))];
  return <section className="lr-main lr-page" aria-label="Table">
    <Arrival of={folder??''} kind="table" rows><EditableRows key={folder??''} folder={folder} title="Knowledge base" kinds={kinds}
      tabs={roots.length?<TabLine label="Categories" tabs={line} active={folder??''} onOpen={id=>openFolder(id||undefined)}/>:undefined}/></Arrival>
  </section>;
}
