import {ChevronRight,Folder} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Breadcrumb} from '../kit/Patterns';
import {EditableRows} from '../views/EditableRows';
import {useKept,useRequest,useWorkspace} from './data';
import {useSchema} from '../schema/controls';
import {folderTree,type Folder as Branch} from '../schema/tree';

function pathTo(folders:Branch[],id:string):Branch[]|undefined{
  for(const folder of folders){
    if(folder.id===id)return [folder];
    const below=pathTo(folder.children,id);
    if(below)return [folder,...below];
  }
}
// One category as a page: where it sits, what is below it, and its records
// as rows that edit in place. Without a category it lists every record.
export function Table(){
  const {folder,openFolder}=useWorkspace();
  const {project}=useSchema();
  const counts=useRequest(folder?{type:'folders'}:undefined);
  const names=useRequest(folder?{type:'definitions',kind:'category',limit:100}:undefined);
  const found=useKept(counts?.data,project,counts?.error);
  const known=useKept(names?.data,project,names?.error);
  const path=folder&&found&&known?pathTo(folderTree(known.items,new Map(found.items.map(item=>[item.category,item.total]))),folder):undefined;
  const here=path?.at(-1);
  const name=here?.name??known?.items.find(item=>item.ref.id===folder)?.name??(folder?'…':'All records');
  return <section className="lr-main lr-page" aria-label="Table">
    <header>{path&&path.length>1&&<Breadcrumb path={path} onChange={id=>openFolder(id)}/>}
      <h1>{name}</h1>
      {!!here?.children.length&&<nav aria-label="Folders inside">{here.children.map(child=><Button key={child.id} variant="secondary" onClick={()=>openFolder(child.id)}>
        <Folder size={15}/>{child.name}<ChevronRight size={14}/></Button>)}</nav>}</header>
    <EditableRows key={folder??''} folder={folder}/>
  </section>;
}
