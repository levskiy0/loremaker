import {readDocument,type DefinitionKind,type Header,type Operation} from '../host';
import {useKept,useRequest,useWorkspace} from '../entities/data';
import type {Entity} from '../entities/Drafts';
import {useSchema} from '../schema/controls';
import {dropPlace,kindOf,movePlaces,moveRecord,type Place,type PlaceKind,type StoredPlace,type Subject,type Target} from './model';

type Doc=Header & {body:string};
export function usePlaces():Place[]{
  const {project}=useSchema(),read=useRequest({type:'folders'});
  return useKept(read?.data,project,read?.error)?.folders??[];
}
const noOrder:string[]=[];
export function useSectionOrder():string[]{
  const {project}=useSchema(),read=useRequest({type:'folders'});
  return useKept(read?.data,project,read?.error)?.sections??noOrder;
}
const stored=(doc:Doc)=>(doc.folders as StoredPlace[]|undefined)??[];
const withPlaces=(doc:Doc,folders:StoredPlace[])=>{const {folders:_,...rest}=doc;return (folders.length?{...rest,folders}:rest) as Doc};
const step=80;

export function usePlaceActions(){
  const {write,client,notice}=useWorkspace(),{project}=useSchema();
  const failed=(text:string)=>(error:Error)=>{notice(text+' '+error.message);return undefined};
  const put=(doc:Doc):Operation=>({op:'put',doc});
  const read=(id:string,base:string)=>readDocument(client,{project,id},base) as Promise<Doc>;
  async function lines(){
    const above=new Map<string,string|undefined>();
    let cursor:string|null=null;
    do{
      const page:{items:{ref:{id:string},parent?:string|null}[],next:string|null}=await client.query({type:'definitions',kind:'category',limit:100,cursor});
      for(const item of page.items)above.set(item.ref.id,item.parent??undefined);
      cursor=page.next;
    }while(cursor);
    return (category:string)=>{
      const line=[category];
      for(let up=above.get(category);up&&!line.includes(up);up=above.get(up))line.push(up);
      return line;
    };
  }
  const change=(edit:(list:StoredPlace[])=>StoredPlace[],done?:string)=>write('folders/'+project,async base=>{
    const doc=await read(project,base);
    return {ops:[put(withPlaces(doc,edit(stored(doc))))],undo:[put(doc)]};
  },done);
  const fresh=(name:string,kind:PlaceKind,of?:string,parent?:string):StoredPlace=>
    ({id:'folder-'+crypto.randomUUID(),name,kind,...of&&{of},...parent&&{parent}});

  async function create(kind:PlaceKind,of?:string,parent?:string){
    const folder=fresh('New folder',kind,of,parent);
    return change(list=>[...list,folder]).then(()=>folder.id,failed('The folder was not created.'));
  }
  const arrange=(sections:string[])=>write('folders/'+project,async base=>{
    const doc=await read(project,base);
    return {ops:[put({...doc,sections})],undo:[put(doc)]};
  });
  const rename=(id:string,name:string)=>change(list=>list.map(item=>item.id===id?{...item,name}:item)).catch(failed('Not renamed.'));
  const renameCategory=(id:string,name:string)=>write('category/'+id,async base=>{
    const doc=await read(id,base);
    return {ops:[put({...doc,name})],undo:[put(doc)]};
  }).catch(failed('Not renamed.'));

  // Everything goes into the new place in one step, and one undo brings it back.
  // `name` makes the folder first, inside the target.
  async function move(subjects:Subject[],target:Target,name?:string){
    if(subjects.length>step)return failed('Not moved.')(Error('Move at most '+step+' at once.'));
    let folder=target.folder;
    try{
      await write('move/'+subjects[0]?.id,async base=>{
        const ops:Operation[]=[],undo:Operation[]=[];
        const root=await read(project,base);
        let list=stored(root),to=target;
        const first=subjects[0],own=first&&list.find(item=>item.id===first.id);
        if(name){
          const kind:PlaceKind=own?.kind??(first&&first.type!=='folder'?kindOf[first.type]:'records');
          const made=fresh(name,kind,kind==='records'?own?.of??target.category??list.find(item=>item.id===target.folder)?.of:undefined,target.folder);
          list=[...list,made];folder=made.id;
          to={folder,name};
        }
        const folders=subjects.filter(item=>item.type==='folder').map(item=>item.id);
        if(folders.length)list=movePlaces(list,folders,to.folder);
        if(name||folders.length){ops.push(put(withPlaces(root,list)));undo.push(put(root))}
        const lineOf=subjects.some(item=>item.type==='record')&&to.folder?await lines():(category:string)=>[category];
        for(const item of subjects){
          if(item.type==='folder')continue;
          const doc=await read(item.id,base);
          let next:Doc;
          if(item.type==='record')next=moveRecord(doc as unknown as Entity,to,list,lineOf) as unknown as Doc;
          else{const {folder:_,...rest}=doc;next={...rest,...to.folder&&{folder:to.folder}} as Doc}
          ops.push(put(next));undo.push(put(doc));
        }
        return {ops,undo};
      });
      notice((subjects.length===1?'Moved':subjects.length+' moved')+' to '+(name??target.name));
      return {folder};
    }catch(error){return failed('Not moved.')(error as Error)}
  }

  // What the folder held moves up. At the top level it only loses the folder.
  async function remove(folder:Place){
    try{
      if(folder.parent)for(;;){
        const page=folder.kind==='records'?(await client.query({type:'page',folder:folder.id,parent:null,limit:step})).items.map(item=>item.ref.id):await inside(folder);
        if(!page.length)break;
        const last=page.length<step;
        await write('folders/'+folder.id,async base=>{
          const ops:Operation[]=[],undo:Operation[]=[];
          if(last){
            const root=await read(project,base);
            ops.push(put(withPlaces(root,dropPlace(stored(root),folder.id))));undo.push(put(root));
          }
          for(const id of page.slice(0,step)){
            const doc=await read(id,base);
            ops.push(put({...doc,folder:folder.parent}));undo.push(put(doc));
          }
          return {ops,undo};
        });
        if(last){notice('Folder deleted');return true}
      }
      await change(list=>dropPlace(list,folder.id),'Folder deleted');
      return true;
    }catch(error){return failed('The folder was not deleted.')(error as Error)}
  }
  async function inside(folder:Place){
    const found:string[]=[];
    const collect=async(query:{type:'definitions',kind:DefinitionKind}|{type:'plans'}|{type:'sheetPage',mode:'directory'})=>{
      let cursor:string|null=null;
      do{
        const page=await client.query({...query,limit:100,cursor}) as {items:{ref:{id:string},folder?:string}[],next:string|null};
        found.push(...page.items.filter(item=>item.folder===folder.id).map(item=>item.ref.id));
        cursor=page.next;
      }while(cursor);
    };
    if(folder.kind==='categories')for(const kind of ['category','relation','type','field'] as const)await collect({type:'definitions',kind});
    else{await collect({type:'sheetPage',mode:'directory'});await collect({type:'plans'})}
    return found;
  }
  return {create,arrange,rename,renameCategory,move,remove};
}
