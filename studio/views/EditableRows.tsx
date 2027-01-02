import {FileValue,isFile} from '../entities/FileValue';
import type {Asset} from '../pages/types';
import {caretAt} from '../entities/inline';
import {PlainText,usePlainText} from '../entities/PlainText';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {ArrowUpRight,ChevronDown,ChevronRight,ClipboardPaste,Folder,FolderOpen,Ellipsis,Search,KeyRound,Link2,Plus,Trash2,Undo2} from 'lucide-react';
import {Button,Combobox} from '../kit/Controls';
import {Menu} from '../kit/Patterns';
import {Confirmation} from '../kit/Overlays';
import {Checkbox,Stepper} from '../kit/Inputs';
import {SqlTypeCell,sqlIcon} from '../kit/SqlTypeCell';
import '../kit/grid.css';
import {DefinitionPicker,useNames,useReadable,useSchema} from '../schema/controls';
import {optionKey,optionName} from '../schema/model';
import {readDocument,type Predicate,type Ref,type Summary,type ResponseFor} from '../host';
import {lasting,More,useKept,useRequest,useFaces,useSteady,useWindow,useWorkspace,useLabels} from '../entities/data';
import {entity,type Entity} from '../entities/Drafts';
import {formatValue} from '../entities/Presentation';
import {Reference,resolveType} from '../entities/Fields';
import {Glyph} from '../entities/Picture';
import {keepArrange,readArrange,useOutline,type Arrange,type Entry} from './outline';
import {ColumnPicker,ContextMenu,Filters,Grip,actionsWidth,useSheetDrag,type MenuItem} from './TableTools';
import {filterOf,naturalWidth,sharedColumns,useTableConfig,type Rule} from './tableConfig';
import {RowNavigation,useRowPage} from './Rows';
import {binding,builtin,categoryColumn,isReference,rowKey,editors,editRow,keyOf,nameColumn,newRow,orderColumn,
  type Binding,type Cell,type Paste,type TableView,type Change,withValue} from './rowModel';
import type {Column} from './registry';
import {PasteRows} from './TableViews';

export type Kind={id:string,name:string};
const none:Kind[]=[];
type Props={folder?:string,within?:Predicate,shelf?:string,title?:string,tabs?:ReactNode,kinds?:Kind[],parent?:string,view?:TableView,columns?:Column[],compact?:boolean,noun?:string};
const errorMessage=(error:unknown)=>/STALE_BASE|CONFLICT|INDEX_PENDING|UNREVIEWED_PATCH/.test(String(error))?
  'The project changed. Your edit has been kept.':(error as Error).message;
const idOf=(item:Summary)=>item.ref.id;
const text=(value:unknown)=>value===undefined?'':String(value);

// A save is read again for a moment. What the table shows stays for as long as that takes.
function useReadableRows(){const {refreshing}=useSchema();return useReadable()||!!refreshing}
// `late` says that the values shown are of the revision before, so nothing is edited over them.
function Values({item,rows,columns,fields,render}:{
  item:Summary,rows:Summary[],columns:Binding[],fields?:{data?:FieldPage,error?:string},render:(data:FieldPage|undefined,labelOf:LabelOf,late:boolean)=>ReactNode
}){
  const owner=item.category;
  const readable=useReadableRows(),{project}=useSchema();
  const link=columns.find(c=>c.type==='relation')?.key;
  const keys=columns.filter(c=>!builtin(c)&&c.type!=='relation').map(c=>c.key);
  const asks=!!owner&&(!!keys.length||!!link);
  const alternate=useRequest(asks&&readable&&!fields?
    {type:'editFields',owner,keys,link,ids:rows.filter(r=>r.category===owner).map(idOf),compact:true}:undefined);
  const answer=fields??alternate,kept=useKept(answer?.data,project+'/'+owner,answer?.error),data=readable?kept:undefined;
  return render(data,useLabels([...data?.items.flatMap(({values})=>Object.values(values).map(value=>value.value))??[],
    ...Object.values(data?.links?.rows??{}).map(row=>row.target)]),(asks||!!fields)&&!answer?.data);
}
type LabelOf=ReturnType<typeof useLabels>;
// Reports which properties a category has, before any of its rows is read.
function Properties({category,found}:{category:string,found:(category:string,columns:Binding[])=>void}){
  const {project}=useSchema();
  const read=useRequest({type:'editFields',owner:category,ids:[],compact:true});
  const kept=useKept(read?.data,project+'/'+category,read?.error);
  useEffect(()=>{if(kept)found(category,kept.items.map(binding))},[kept]);
  return null;
}
const groupings:Record<Arrange,string>={folders:'Category',tree:'Parent record',list:'None'};
// The picture request is shared by the whole page of rows.
function Face({id,peers}:{id:string,peers:Summary[]}){
  return <Glyph face={useFaces(peers.map(idOf)).faces.get(id)}/>;
}
type FieldPage=ResponseFor<{type:'editFields',owner:string}>;
type Movement={id:string,key:string};

// The input lies exactly over the text it replaces, so no cell, row or column
// changes its size when editing starts.
const over=(input?:HTMLElement|null)=>{
  const text=input?.previousElementSibling as HTMLElement|null|undefined;
  if(!input||!text)return;
  input.style.left=text.offsetLeft+'px';
  if(input.tagName!=='INPUT')input.style.top=text.offsetTop+'px';
};
const isLink=(value:unknown):value is Ref=>!!value&&typeof value==='object'&&'id' in value&&'project' in value;
// The field gives way to its text while saving. The keyboard stays in the cell.
const hold=(el:HTMLElement|null)=>{if(el&&document.activeElement===document.body)el.closest<HTMLElement>('[role=gridcell]')?.focus({preventScroll:true})};
function Arrived({run}:{run:()=>void}){
  useEffect(run);
  return null;
}
export function EditableRows({folder,within,shelf,title,tabs,kinds=none,parent,view,columns:configured,compact=false,noun='row'}:Props){
  const {base,project,editable,refreshing}=useSchema(),readable=useReadableRows(),tools=useSteady(editable);
  usePlainText(editable);
  const opening=useRef<number>(undefined);
  useEffect(()=>()=>clearTimeout(opening.current),[]);
  const {selection,records,drafts,onSelect,edit,focus,busy,rowDrafts,stageRows,writeRows,canUndoRows,client,openWorkspace,update,notice}=useWorkspace();
  const standalone=!parent;
  const identity=rowKey(project,parent,view?.id);
  const {cell,paste,focus:pending,category:restored}=(editable?rowDrafts.get(identity):undefined)??{};
  const stage=(patch:Parameters<typeof stageRows>[1],expected?:Cell|Paste)=>
    stageRows(identity,{owner:parent,viewId:view?.id,category:filter,...patch},expected);
  const [filter,choose]=useState(folder??(standalone?undefined:restored));
  const related=view?.source==='related'?parent:undefined;
  const container=!view||view.source==='children'?parent:undefined;
  const [arrange,setArrange]=useState(readArrange);
  const {config,show:showColumn,resize}=useTableConfig(project);
  const [typed,setTyped]=useState(''),[rules,setRules]=useState<Rule[]>([]);
  const wanted=standalone?typed.trim():'';
  const predicate=standalone?filterOf(rules,filter,wanted,within):undefined;
  // Matches are one flat list. The groups come back when nothing is searched.
  const flat=!!wanted||!!predicate;
  const hits=useWindow(!flat?undefined:predicate?{type:'members',cohort:{filter:predicate},limit:50} as const:
    {type:'search',text:wanted,category:filter,limit:50} as const);
  const matches=useKept(flat?hits.data:undefined,project+flat,hits.error);
  const outline=useOutline(standalone&&!filter&&!flat?arrange:'list',client);
  const grouped=outline.byFolder,mixed=standalone&&!filter&&!grouped;
  const list=useRowPage({parent:container,category:view?.category||filter||undefined,related,off:outline.enabled||flat},client);
  const page=outline.enabled?{find,jump:(id?:string)=>{if(id)void outline.reveal(id)},seek:outline.sought,loading:outline.loading,
    error:outline.failed?'Some rows are unavailable. Open their folder again.':undefined}:list;
  async function find(text:string){
    const wanted=text.trim();
    if(!wanted)return;
    const found=await client.query({type:'search',text:wanted,limit:20}).catch(()=>undefined);
    const item=found?.items.find(item=>item.name?.toLowerCase().includes(wanted.toLowerCase()))??found?.items[0];
    if(item)await outline.reveal(item.ref.id);
    warn(item?'':'No row matches “'+wanted+'”.');
  }
  const branches=outline.entries.flatMap(entry=>entry.kind==='row'?[entry]:[]);
  const rows:Summary[]=outline.enabled?branches.map(entry=>entry.item):flat?matches?.items??[]:list.rows;
  const [fieldKey,keep]=useState(cell?.column.definition?.key);
  const [known,setKnown]=useState(new Map<string,Binding[]>());
  const learn=(category:string,columns:Binding[])=>setKnown(old=>JSON.stringify(old.get(category))===JSON.stringify(columns)?old:new Map(old).set(category,columns));
  const [picking,pick]=useState<Movement>();
  const [menu,setMenu]=useState<{at:{x:number,y:number},label:string,items:MenuItem[]}>();
  const table=useRef<HTMLTableElement>(null),sheet=useRef<HTMLDivElement>(null);
  const [tight,setTight]=useState(false);
  const [error,warn]=useState('');
  const [removing,remove]=useState<Summary>();
  const [expanded,expand]=useState<string>();
  const [active,activate]=useState<Movement>();
  const seen=useRef<string>(undefined),caret=useRef<number>(undefined);
  const ref=useRef<HTMLDivElement>(null);
  const [narrow,size]=useState(compact);
  useLayoutEffect(()=>{
    if(compact||typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(([entry])=>{size(!standalone&&entry.contentRect.width<540);setTight(entry.contentRect.width<620)});
    observer.observe(ref.current!);
    return ()=>observer.disconnect();
  },[compact,standalone]);
  useEffect(()=>{
    if(!standalone||flat||page.loading||seen.current===selection)return;
    seen.current=selection;
    if(!selection)return;
    requestAnimationFrame(()=>ref.current?.querySelector('tr[aria-selected=true]')?.scrollIntoView?.({block:'nearest'}));
    if(!rows.some(row=>row.ref.id===selection)&&!drafts.all.some(d=>d.ref.id===selection&&!d.original)){
      page.jump(selection);
    }
  },[selection,page.loading]);
  const bindings=view?.columns??configured;
  const owner=paste?.category||view?.category||folder||filter||outline.lead||rows[0]?.category;
  const sample=rows.filter(row=>row.category===owner).slice(0,50);
  const categories=useNames('category',[...new Set(rows.flatMap(item=>item.category?[item.category]:[]))]);
  const link=bindings?.find(c=>c.type==='relation')?.key;
  const keys=bindings?.filter(c=>!builtin(c)&&c.type!=='relation').map(c=>c.key);
  const fields=useWindow(readable&&owner&&(!standalone||filter||paste)?{type:'editFields',owner,ids:sample.map(idOf),
    keys,link,compact:true,seek:fieldKey??(standalone?focus:undefined)} as const:undefined);
  const laid=useKept(fields.data,project+'/'+owner,fields.error);
  const options=(readable?laid:undefined)?.items.map(binding)??[];
  // One category shows its own properties. A mixed list starts with those that
  // several of its categories share. The person can add or hide any of them.
  const scope=filter??'*';
  const shared=useMemo(()=>sharedColumns(kinds.flatMap(kind=>known.get(kind.id)??[])[0]?kinds.map(kind=>known.get(kind.id)??[]):[]),[kinds,known]);
  const visibleIn=(scope:string,c:Binding,fallback=true)=>config.shown[scope]?.[keyOf(c)]??fallback;
  const cols:Binding[]=bindings??(!standalone?[nameColumn,...options,orderColumn]:
    mixed?[nameColumn,categoryColumn,...shared.filter(({column,count})=>visibleIn('*',column,count>1)).map(({column})=>column).slice(0,24)]:
    [nameColumn,...options.filter(c=>visibleIn(scope,c))]);
  const columns=cols;
  const columnsOf=(category?:string)=>grouped?[nameColumn,...(known.get(category??'')??[]).filter(c=>visibleIn(category!,c)).slice(0,24)]:columns;
  const slots=grouped?Math.max(1,...outline.entries.map(entry=>entry.kind==='row'?columnsOf(entry.item.category).length:entry.kind==='folder'&&entry.open?columnsOf(entry.folder.id).length:1)):columns.length;
  const widthKey=(i:number)=>!i?'name':grouped?'#'+i:scope+'/'+keyOf(columns[i]);
  const widthAt=(i:number)=>config.widths[widthKey(i)]??(!i?tight?200:300:grouped?180:naturalWidth(columns[i]));
  const main=narrow?columns.slice(0,2):columns;
  const details=narrow?columns.slice(2):[];
  const groups=grouped?kinds.map(kind=>({scope:kind.id,name:kind.name,columns:known.get(kind.id)??[],shown:(c:Binding)=>visibleIn(kind.id,c)})).filter(group=>group.columns.length):
    mixed?[{scope:'*',columns:shared.map(item=>item.column),shown:(c:Binding)=>visibleIn('*',c,shared.find(item=>item.column===c)!.count>1)}]:
    [{scope,columns:options,shown:(c:Binding)=>visibleIn(scope,c)}];
  const dirty=!!(cell||paste);
  const locked=busy||dirty;
  const fresh:Summary|undefined=cell?.creating&&{ref:{project,id:cell.id},category:cell.creating.category,name:''};
  const entries=outline.enabled?place(outline.entries):[];
  const visible=outline.enabled?entries.flatMap(entry=>entry.kind==='row'?[entry.item]:[]):fresh?[fresh,...rows.slice(0,49)]:rows;
  // A new row starts where it is going to live.
  function place(entries:Entry[]):Entry[]{
    if(!fresh)return entries;
    const at=entries.findIndex(entry=>cell?.creating?.parent?entry.key==='record/'+cell.creating.parent:entry.key==='category/'+fresh.category);
    return [...entries.slice(0,at+1),{kind:'row',key:'record/'+fresh.ref.id,item:fresh,peers:[],depth:at<0?0:entries[at].depth+1,open:false},...entries.slice(at+1)];
  }
  const folds=useRef(0);
  // `text` is what was typed before the cell could take it, `done` that Enter followed.
  const later=useRef<{at:string,press:string,text?:string,done?:boolean}>(undefined),ahead=useRef<{text:string,done?:boolean}>(undefined);
  // Every row reads its own values, so each one answers for its own cells.
  function replay(id:string){
    const waiting=later.current,at=document.activeElement;
    if(!waiting||locked||!editable||!waiting.at.startsWith(id+'/'))return;
    const cell=Array.from(ref.current?.querySelectorAll<HTMLElement>('[data-col]')??[]).find(node=>waiting.at===node.dataset.id+'/'+node.dataset.col);
    if(!cell)return;
    later.current=undefined;
    const {press,text}=waiting,away=!!at&&at!==document.body&&at!==cell;
    // Words typed before the person went elsewhere are saved, as leaving a cell does.
    if(away&&!text)return;
    const done=waiting.done||away;
    // Rows that were read again are new ones, and the focus went with the old cell.
    if(!away)cell.focus();
    ahead.current=text?{text,done}:undefined;
    cell.dispatchEvent(new KeyboardEvent('keydown',{key:press,bubbles:true,cancelable:true}));
    ahead.current=undefined;
  }
  const conflict=cell&&cell.base!==base;
  const absent=cell&&!page.loading&&!visible.some(item=>idOf(item)===cell.id);
  const recovering=useRef<string>(undefined);
  useEffect(()=>{
    if(cell&&!cell.creating&&absent&&recovering.current!==cell.id){
      recovering.current=cell.id;
      page.jump(cell.id);
    }
  },[cell?.id,absent]);
  useLayoutEffect(()=>{
    if(!pending||busy||page.loading||cell||!ref.current||pending.revision&&pending.revision!==base)return;
    if(document.activeElement?.closest('.lr-nav')){
      stage({focus:undefined});
      return;
    }
    if(!visible.some(row=>row.ref.id===pending.id)){
      if(page.seek!==pending.id)page.jump(pending.id);
      else stage({focus:undefined});
      return;
    }
    if(details.some(c=>keyOf(c)===pending.key)&&expanded!==pending.id){expand(pending.id);return}
    const element=Array.from(ref.current.querySelectorAll<HTMLElement>('[data-col]')).find(node=>
      node.dataset.id===pending.id&&node.dataset.col===pending.key);
    if(!element)return;
    // A person who has already gone on to a menu or a folder keeps their place.
    const at=document.activeElement;
    // Nor is a field of the panel taken from under the hands that opened it.
    if(at&&!ref.current.contains(at)&&at.closest('input,textarea,[contenteditable=true],.li-inspector')){stage({focus:undefined});return}
    if(!at||at===document.body||at.closest('[role=gridcell],.lr-verbs,.lr-actions,.lk-menu [cmdk-root]')||!ref.current.contains(at)&&!at.closest('[role=menu],.lk-menu'))element.focus();
    stage({focus:undefined});
  });
  // Closing a folder is a newer wish than returning to the cell saved inside it.
  function fold(key:string){
    folds.current++;recovering.current=cell?.id;
    if(pending)stage({focus:undefined});
    outline.toggle(key);
  }
  function cancel(){
    if(cell)stage({cell:undefined,focus:cell.creating?undefined:{id:cell.id,key:keyOf(cell.column)}});
    warn('');
  }
  async function addLinks(change:Change,ids:string[],revision:string){
    if(!related)return change;
    if(!view?.relation)throw Error('Choose a relation for inserted rows in the view settings.');
    const original=await readDocument(client,{project,id:related},revision) as Entity;
    const added=ids.map(id=>({id:'edge-'+crypto.randomUUID(),type:view.relation,target:{project,id},weight:3}));
    const doc={...original,relations:[...original.relations??[],...added]};
    change.ops.push({op:'put',doc});change.undo.push({op:'put',doc:original});
    return change;
  }
  async function commit(next:Cell,after?:Movement){
    if(busy||paste||cell&&cell!==next)return;
    stage({cell:next});warn('');
    const place=folds.current;
    try{
      const revision=await writeRows(identity,next.base,async()=>{
        const change=await editRow(client,project,next);
        return next.creating?addLinks(change,[next.id],next.base):change;
      });
      if(!builtin(next.column)&&fields.data?.start)keep(next.column.key);
      stage({cell:undefined,focus:folds.current===place?{...after??{id:next.id,key:keyOf(next.column)},revision}:undefined},next);
    }catch(e){later.current=undefined;stage({cell:{...next,error:errorMessage(e)}},next)}
  }
  // The upload has changed the project by now, so the value goes in as a new edit.
  const putFile=(id:string,column:Column,value?:unknown)=>update('attributes/'+id,[{id,change:doc=>withValue(doc,column,value)}]).catch((e:Error)=>notice(e.message));
  async function erase(item:Summary){
    remove(undefined);
    try{
      await writeRows(identity,base,async()=>({ops:[{op:'remove',id:item.ref.id}],
        undo:[{op:'put',doc:await readDocument(client,item.ref,base)}]}));
    }catch(e){warn(errorMessage(e))}
  }
  function add(category=owner,parent=container){
    if(!category||locked)return;
    const creating={...newRow(category,parent),...shelf&&!parent&&{folder:shelf}} as Entity;
    stage({cell:{id:creating.id,base,raw:'',creating,column:nameColumn}});
  }
  // Groups can have different columns, so a step down keeps the place in line.
  function movement(id:string,key:string,by:number,down=0):Movement|undefined{
    const at=visible.findIndex(r=>idOf(r)===id);
    let row=visible[at+down];
    if(at<0||!row)return;
    const from=columnsOf(visible[at].category);
    let line=down?columnsOf(row.category):from,index=from.findIndex(c=>keyOf(c)===key)+by;
    if(down)index=Math.min(index,line.length-1);
    else if(index<0||index>=line.length){
      row=visible[at+(index<0?-1:1)];
      if(!row)return;
      line=columnsOf(row.category);index=index<0?line.length-1:0;
    }
    return {id:idOf(row),key:keyOf(line[index])};
  }
  const cursor=active&&visible.some(r=>r.ref.id===active.id&&columnsOf(r.category).some(c=>keyOf(c)===active.key))?
    active:{id:visible[0]?.ref.id,key:main[0]&&keyOf(main[0])};
  function rowMenu(id:string,name:string,cell?:HTMLElement):MenuItem[]{
    const item=visible.find(row=>idOf(row)===id)!,entry=branches.find(entry=>entry.item===item);
    return [{label:'Open in Wiki',run:()=>onSelect(id,'Wiki')},{label:'Show on the graph',run:()=>onSelect(id,'Graph')},
      ...editable&&!locked?[...cell?[{label:'Edit this cell',run:()=>requestAnimationFrame(()=>{
        cell.focus();cell.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
      })}]:[],...entry?[{label:'Add inside '+name,run:()=>{outline.toggle(entry.key,true);add(item.category,id)}}]:[],
        {label:'Delete',run:()=>remove(item)}]:[]];
  }
  useSheetDrag(sheet,(target,at)=>{
    const row=standalone?target.closest<HTMLElement>('tr[data-row-id]'):null,id=row?.dataset.rowId;
    const item=visible.find(item=>idOf(item)===id);
    if(!item)return;
    const label=item.name??'Untitled';
    setMenu({at,label:'Actions for '+label,items:rowMenu(id!,label,target.closest<HTMLElement>('[data-col]')??undefined)});
  });
  function showRow(item:Summary,data:FieldPage|undefined,labelOf:LabelOf,late:boolean,entry?:Entry&{kind:'row'}){
    const {id}=item.ref,locked=busy||dirty||late;
    const columns=columnsOf(item.category),line=grouped?columns:main;
    const branch=!!entry&&!!item.children;
    const draft=editable?drafts.read(item.ref):undefined;
    const doc=draft&&entity(draft);
    const name=doc?.name??item.name??'Untitled';
    const open=expanded===id;
    function resolve(c:Binding){
      if(builtin(c))return {column:c,value:c.key==='name'?name:c.key==='order'?item.order:categories.get(item.category??'')??'…'};
      if(c.type==='relation'){
        const entry=data?.links?.rows[id];
        if(!entry||link!==c.key)return;
        return {column:c,value:entry.target,multiple:entry.locked};
      }
      const field=data?.items.find(f=>f.field.key===c.key&&(c.any||!c.origin||c.origin===f.ref.id));
      if(!field)return;
      const definition=resolveType(field.field,data!.types??{});
      if(c.any&&field.field.type!==c.type)return;
      const supported=editors(definition.type).includes(c.type)||field.field.type===c.type;
      if(!supported)return;
      const result=field.values[id],patch=draft?.patch.attributes;
      const changed=patch&&JSON.stringify(patch[c.key])!==JSON.stringify(draft.original?.attributes?.[c.key]);
      const fallback=field.resolvedDefault??field.field.default;
      const value=changed?Object.hasOwn(patch,c.key)?patch[c.key]:fallback:result?.shared?fallback:result?.value;
      return {column:{...c,definition:{...field.field,...definition}},value,original:field.field,
        review:!changed&&result?.state==='needs_review',truncated:result?.truncated};
    }
    // PK and FK are words for columns of a database, not for swords and people.
    // Elsewhere a link is followed from its own cell.
    const badges=(columns.some(c=>c.type==='key')?columns:[]).flatMap(c=>{
      if(c.type!=='key'&&!isReference(c))return [];
      const value=resolve(c)?.value;
      if(!value)return [];
      if(c.type==='key')return [<span key={keyOf(c)} className="lk-pk"><KeyRound size={12}/>PK</span>];
      const ref=value as Ref;
      if(!ref.id||!ref.project)return [];
      return [<Button key={keyOf(c)} className="lk-fk" aria-label={'Open reference of '+name}
        onClick={e=>{e.stopPropagation();ref.project===project?onSelect(ref.id,'Wiki'):openWorkspace(ref)}}><Link2 size={12}/>FK</Button>];
    });
    function render(c:Binding,detail=false){
      const key=keyOf(c);
      const current=cell?.id===id&&keyOf(cell.column)===key?cell:undefined;
      const resolved=resolve(c);
      const column=resolved?.column??c;
      const field=column.definition;
      const value=resolved?.value;
      const direct=editable&&!draft&&!!resolved&&!resolved.multiple;
      const complex=!!field&&(['composite','map','list','markdown'].includes(field.type)||resolved?.review||resolved?.truncated);
      const label=name+' · '+column.label;
      const start=(raw=text(value)):Cell=>({id,base,column,raw});
      const options=field?.options?.map(o=>({id:optionKey(o),name:optionName(o)}));
      const sql=!standalone&&c.type==='sql';
      // Lists open on a double click. Until then the cell is text.
      const choosing=picking?.id===id&&picking.key===key;
      // While its value is being written the cell is plain text again. What is
      // typed into it then is a new edit and waits for its turn.
      const open=current&&(!busy||current.error)?current:undefined;
      function begin(){
        // A click elsewhere in the table finishes the edit, as in a spreadsheet.
        if(cell&&!busy&&!paste&&!open){void commit(cell,{id,key});return}
        // The first click may still be saving the cell that was left.
        if((busy||(editable?late:refreshing))&&!open){later.current={at:id+'/'+key,press:'Enter'};return}
        if(locked)return;
        if(!editable||c.type==='category'){onSelect(id);return}
        if(!resolved)return;
        if(complex||draft||resolved.multiple){edit(id,field?.key);return}
        if(isFile(field?.type??''))return;
        if(c.type==='boolean'||c.type==='key'){void commit(start(String(value!==true)));return}
        if(isReference(c)||options||sql){pick({id,key});return}
        stage({cell:start()});
      }
      // A number is stepped where it is typed.
      const limit=(value?:string|number)=>value===undefined?undefined:Number(value);
      const counted=key==='order'||['integer','number','decimal'].includes(field?.type??''),words=!counted&&column.type!=='date';
      const framed=(input:ReactNode)=>current&&counted?
        <Stepper label={column.label} min={limit(field?.min)} max={limit(field?.max)} value={current.raw} onStep={raw=>{if(!busy)stage({cell:{...current,raw,error:undefined}})}}>{input}</Stepper>:input;
      function keyDown(e:KeyboardEvent){
        if(e.defaultPrevented||e.nativeEvent.isComposing)return;
        if(open&&e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!busy)cancel();return}
        if(e.key==='Tab'){
          if(locked&&!open&&c.type==='sql')return;
          const next=movement(id,key,e.shiftKey?-1:1);
          if(choosing&&next)pick(undefined);
          if(next){
            e.preventDefault();
            if(open)void commit(open,next);
            else if(c.type==='sql'&&e.target instanceof HTMLInputElement&&e.target.value!==text(value))
              void commit(start(e.target.value),next);
            else stage({focus:next});
          }
          return;
        }
        if(open&&e.key==='Enter'){e.preventDefault();void commit(open);return}
        if(e.target!==e.currentTarget)return;
        if(branch&&key==='name'&&(e.key==='ArrowRight'&&!entry.open||e.key==='ArrowLeft'&&entry.open)){
          e.preventDefault();fold(entry.key);return;
        }
        const typed=!complex&&!isReference(c)&&!options&&!['boolean','key','sql','date','category','image','file'].includes(c.type),plain=!!direct&&typed;
        // Typing over a cell replaces it, as in any spreadsheet.
        const letter=e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey,at=id+'/'+key,queued=later.current?.at===at?later.current.text:undefined;
        // The value is still being read, or another one saved. What is typed waits
        // for the cell instead of getting lost.
        if(typed&&!open&&(busy||!editable||late)){
          if(letter&&(queued||e.key!==' ')){e.preventDefault();const text=(queued??'')+e.key;later.current={at,press:text[0],text};return}
          if(queued){
            if(e.key==='Backspace'){e.preventDefault();const text=queued.slice(0,-1);later.current=text?{at,press:text[0],text}:undefined;return}
            if(e.key==='Enter'){e.preventDefault();later.current={at,press:queued[0],text:queued,done:true};return}
            if(e.key==='Escape'){e.preventDefault();e.stopPropagation();later.current=undefined;return}
          }
        }
        if(plain&&!locked&&letter&&e.key!==' '){
          e.preventDefault();
          const next=start(ahead.current?.text??e.key);
          if(ahead.current?.done)void commit(next);else stage({cell:next});
          return;
        }
        if((e.key==='Delete'||e.key==='Backspace')&&key!=='name'&&key!=='order'){
          // Pressed while the last value is still being saved: it takes its turn.
          if(plain&&!locked){e.preventDefault();void commit(start(''));return}
          if(typed&&(busy||late||!dirty&&!draft)){e.preventDefault();later.current={at:id+'/'+key,press:'Delete'};return}
        }
        if(e.key==='Enter'||e.key==='F2'||e.key===' '){
          e.preventDefault();
          const input=e.currentTarget.querySelector<HTMLElement>('input,[role=combobox]');
          if(input){input.focus();input.click()}else begin();
          return;
        }
        const amount={ArrowLeft:-1,ArrowRight:1,ArrowUp:0,ArrowDown:0,Home:-columns.indexOf(c),End:columns.length-1-columns.indexOf(c)}[e.key];
        if(amount===undefined)return;
        e.preventDefault();
        const target=movement(id,key,amount,e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0);
        if(target)stage({focus:target});
      }
      const Icon=sqlIcon(text(value));
      const active=cursor.id===id&&cursor.key===key;
      const closePicker=()=>{pick(undefined);stage({focus:{id,key}})};
      const Tag=detail?'div':'td';
      const display=resolved?.multiple?'Edit multiple links':resolved?.review?'Needs review':!resolved&&data&&!builtin(c)?'':labelOf(value)??formatValue(value,resolved?.original??field,data?.types);
      return <Tag key={key} role="gridcell" aria-label={label} tabIndex={active?0:-1} data-col={key} data-id={id} data-editing={!!current||undefined}
        onKeyDown={keyDown} onFocus={()=>activate({id,key})}
        onClick={e=>{
          // A portalled option already submitted its own edit.
          if(!e.currentTarget.contains(e.target as Node)||(e.target as Element).closest('input,button,select,label,.lk-plain'))return;
          // A cell that is being written is already plain text, so it is clicked like any other.
          if(current&&(!busy||current.error))return;
          if(cell&&!busy&&!paste)void commit(cell,{id,key});
          if(!standalone&&editable)return;
          // The panel takes its column from the table. Opened by the first of
          // two clicks, it would pull the cell from under the pointer.
          clearTimeout(opening.current);
          if(selection||!editable)onSelect(id);else opening.current=window.setTimeout(()=>onSelect(id),240);
        }} onDoubleClick={e=>{
          clearTimeout(opening.current);
          caret.current=caretAt(e.currentTarget,e.clientX,e.clientY);
          if(e.currentTarget.contains(e.target as Node)&&!(e.target as Element).closest('input,button,select,label,.lk-plain'))begin();
        }}>
        {detail&&<small>{column.label}</small>}
        {key==='name'&&entry&&<span className="lr-lead" style={{paddingLeft:(tight?12:20)*entry.depth}}>
          {branch?<Button variant="icon" tabIndex={-1} aria-expanded={entry.open} aria-label={(entry.open?'Collapse ':'Expand ')+name}
            onClick={()=>fold(entry.key)}>{entry.open?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</Button>:<i/>}
          <Face id={id} peers={entry.peers}/></span>}
        {key==='name'&&!!badges.length&&<span className="lr-badges">{badges}</span>}
        {current&&busy&&!isReference(column)&&!current.error?<span className="lr-value" ref={hold}>{current.raw?options?.find(option=>option.id===current.raw)?.name??current.raw:'—'}</span>:
        current&&!isReference(column)?
          <><span className="lr-value lr-under" aria-hidden="true">{display||'\u00a0'}</span>{words?<PlainText className="lr-type" node={node=>over(node?.closest<HTMLElement>('.lr-type'))} label={column.label} value={current.raw} readOnly={busy} invalid={!!current.error} caret={current.raw===display?caret.current:undefined}
            onChange={raw=>{caret.current=undefined;if(!busy)stage({cell:{...current,raw,error:undefined}})}}
            onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();void commit(current)}}}/>:framed(<input type={column.type==='date'?'date':'text'} className="lr-type" ref={over} aria-label={column.label}
            value={current.raw} readOnly={busy} autoFocus placeholder="—" onFocus={e=>{
              // The caret lands where the pointer was, so the text does not flash.
              if(e.target.type!=='text'||e.target.value!==text(value))return;
              const at=e.target.value===display?caret.current??e.target.value.length:e.target.value.length;
              caret.current=undefined;e.target.setSelectionRange(at,at)}} aria-invalid={!!current.error}
            onChange={e=>{if(!busy)stage({cell:{...current,raw:e.target.value,error:undefined}})}}/>)}</>:
        direct&&!complex&&sql?<div className="lk-typed" data-type={display.toLowerCase()}>
          <Icon size={14}/>{choosing?<SqlTypeCell initialOpen onClose={back=>back?closePicker():pick(undefined)} column={name} value={text(value)} commit={raw=>{if(locked)return 'Finish the active edit.';void commit(start(raw))}}/>:
            <span className="lr-value" title={display}>{display||'—'}</span>}
        </div>:
        direct&&!complex&&(c.type==='boolean'||c.type==='key')?<Checkbox hideLabel label={label} disabled={locked}
          checked={value===true} mixed={value===undefined} onChange={next=>void commit(start(String(next)))}/>:
        direct&&!complex&&choosing&&isReference(c)?<Reference initialOpen onClose={closePicker} label={label} value={typeof value==='string'?undefined:value as Ref|undefined} words={typeof value==='string'?value:undefined}
          own={field?.open?{use:next=>{pick(undefined);if(!locked)void commit({...start(''),value:next})}}:undefined} target={c.type==='relation'?data?.links?.target:field?.target}
          onChange={next=>{pick(undefined);if(!locked)void commit({...start(''),value:next})}}/>:
        direct&&!complex&&options&&choosing?<Combobox label={label} value={text(value)} options={options} own={field?.open?{use:next=>{pick(undefined);if(!locked)void commit(start(next))}}:undefined}
          open onOpenChange={open=>{if(!open)closePicker()}}
          onChange={next=>{pick(undefined);if(!locked)void commit(start(next))}}/>:
        isFile(field?.type??'')&&!resolved?.review&&(value||direct)?<FileValue small label={label} type={field!.type as 'image'|'file'} value={value as Asset|undefined}
          change={direct&&!locked?next=>void putFile(id,c,next):undefined} required={field?.required}/>:
        <><span className="lr-value" title={display} data-entity={key==='name'?id:undefined}>{display}{draft&&key==='name'?' •':''}{key==='name'&&branch&&<small>{item.children}</small>}</span>{!!field?.unit&&value!==undefined&&value!==null&&value!==''&&!complex&&typeof value!=='object'&&<span className="lk-unit">{field.unit}</span>}</>}
        {isReference(c)&&!badges.length&&isLink(value)&&<Button variant="icon" className="lr-go" tabIndex={-1} aria-label={'Open '+column.label+' of '+name} title="Open"
          onClick={e=>{e.stopPropagation();value.project===project?onSelect(value.id,'Wiki'):openWorkspace(value)}}><ArrowUpRight size={14}/></Button>}
        {current?.error&&<div role="alert" className="lk-error">{current.error}</div>}
      </Tag>;
    }
    return <>
      <tr data-row-id={id} style={entry&&{'--lead':(tight?12:20)*entry.depth+60+'px'} as React.CSSProperties} aria-selected={selection===id} aria-level={entry&&entry.depth+1} aria-expanded={branch?entry.open:undefined}>
        {!late&&<Arrived run={()=>replay(id)}/>}{line.map(c=>render(c))}{slots>line.length&&!narrow&&<td role="presentation" colSpan={slots-line.length}/>}
        <td className="lr-actions">
          {entry&&tools&&<Button variant="icon" className="lr-hint" aria-label={'Add inside '+name} title={'Add inside '+name} disabled={locked||!editable}
            onClick={()=>{if(!entry.open)outline.toggle(entry.key,true);add(item.category,id)}}><Plus size={14}/></Button>}
          {standalone?<Button variant="icon" aria-label={'Actions for '+name} title="Actions" aria-haspopup="menu" onClick={event=>{
            const box=event.currentTarget.getBoundingClientRect();
            setMenu({at:{x:box.left,y:box.bottom},label:'Actions for '+name,items:rowMenu(id,name)});
          }}><Ellipsis size={16}/></Button>:<>
          <Button variant="icon" aria-label={'Open '+name} title={'Open '+name} onClick={()=>onSelect(id)}><ArrowUpRight size={14}/></Button>
          <Button variant="icon" aria-label={'Details for '+name} aria-expanded={open} title="Row details"
            onClick={()=>expand(open?undefined:id)}><Ellipsis size={16}/></Button></>}
        </td>
      </tr>
      {open&&<tr><td role="presentation" colSpan={main.length+1}><div className="lr-detail">
        {details.map(c=>render(c,true))}
        {tools&&<Button disabled={locked||!editable} aria-label={'Delete row '+name} onClick={()=>remove(item)}><Trash2 size={14}/>Delete row</Button>}
      </div></td></tr>}
    </>;
  }
  function showEntry(entry:Entry){
    if(entry.kind==='row'){
      const {item,peers}=entry;
      return <Values key={entry.key} item={item} columns={columnsOf(item.category)} rows={peers} render={(data,labels,late)=>showRow(item,data,labels,late,entry)}/>;
    }
    const wide=slots+1,style={paddingLeft:20*entry.depth};
    if(entry.kind==='place'||entry.kind==='section')return null;
    if(entry.kind!=='folder')return <tr key={entry.key}><td role="presentation" colSpan={wide}><div className="lr-lead" style={style}>
      <Button onClick={()=>entry.kind==='more'?outline.extend(entry.branch):outline.restart(entry.branch)}>
        {entry.kind==='more'?'Show more rows':'Show earlier rows'}</Button></div></td></tr>;
    const {folder,open,total}=entry;
    return <tr key={entry.key} className="lr-folder" aria-level={entry.depth+1} aria-expanded={open}>
      <td role="gridcell"><div style={style}>
        <Button aria-expanded={open} aria-label={folder.name+', '+total+(total===1?' row':' rows')} onClick={()=>fold(entry.key)}>
          {open?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
          {open?<FolderOpen size={16}/>:<Folder size={16}/>}<span>{folder.name}</span><small>{total}</small></Button>
        {tools&&<Button variant="icon" className="lr-hint" aria-label={'Add row to '+folder.name} title={'Add row to '+folder.name} disabled={locked||!editable}
          onClick={()=>{outline.toggle(entry.key,true);add(folder.id)}}><Plus size={14}/></Button>}
      </div><Grip table={table} index={0} label={'Name in '+folder.name} width={widthAt(0)} focusable={false} keep={value=>resize('name',value)}/></td>
      {open?columnsOf(folder.id).slice(1).map((c,i)=><td role="columnheader" key={keyOf(c)}><span className="lr-label" title={c.label}>{c.label}</span>
        <Grip table={table} index={i+1} label={c.label} width={widthAt(i+1)} keep={value=>resize('#'+(i+1),value)}/></td>):null}
      <td role="presentation" colSpan={wide-(open?columnsOf(folder.id).length:1)}/></tr>;
  }
  const verbs=!paste&&<div className="lr-verbs" data-editing={!!cell||undefined}>
    <div inert={!!cell}>
      <Button aria-label={'Add '+(noun||'row')} title={standalone?'Add '+(noun||'row'):undefined} disabled={!owner||busy} onClick={()=>add()}><Plus size={15}/><span>Add {noun||'row'}</span></Button>
      {!standalone&&<><Button disabled={!owner||busy} onClick={()=>owner&&stage({paste:{base,text:'',category:owner}})}><ClipboardPaste size={15}/>Paste rows</Button>
      <Button aria-label="Undo row change" title="Undo row change" disabled={busy||!canUndoRows(identity)}
        onClick={()=>writeRows(identity,base).catch(e=>warn(errorMessage(e)))}><Undo2 size={15}/>Undo</Button></>}
    </div>
    {/* Takes the same place, so the table below never moves. The table of all
        records saves by itself: buttons appear there only when it could not. */}
    {cell&&(!standalone||conflict||absent||!!cell.error||!!error)&&<div><Button disabled={busy} onClick={cancel}>Cancel edit</Button>
      <Button disabled={busy||!!conflict} onClick={()=>commit(cell)} variant="primary">Save</Button></div>}
  </div>;
  const more=[...outline.enabled&&outline.anyOpen?[{name:'Collapse all',run:outline.collapse}]:[],
    ...tools&&owner?[{name:'Paste rows',run:()=>stage({paste:{base,text:'',category:owner}})}]:[]];
  return <div className={'lk-grid lr-grid'+(standalone?' la-table':'')} ref={ref} data-narrow={narrow} onPaste={event=>{
    const text=event.clipboardData.getData('text/plain');
    if(editable&&!locked&&owner&&/[\n\t]/.test(text)){event.preventDefault();stage({paste:{text,base,category:owner}})}
  }}>
    {standalone&&readable&&!filter&&kinds.map(kind=><Properties key={kind.id} category={kind.id} found={learn}/>)}
    {standalone?<><header className="lr-top">
      <h1>{title}</h1>
      <label className="lr-search"><Search size={15}/><input type="search" aria-label="Find row by name" placeholder="Search" value={typed}
        onChange={event=>setTyped(event.target.value)} onKeyDown={event=>{if(event.key==='Escape'&&typed){event.stopPropagation();setTyped('')}}}/></label>
      {(!!wanted||!!rules.length)&&matches&&<small role="status">{matches.next?'50+':matches.items.length} {matches.items.length===1?'match':'matches'}</small>}
      <div className="lr-tools">
        {!filter&&!flat&&<Menu label={'Group: '+groupings[arrange]} disabled={dirty} commands={(Object.keys(groupings) as Arrange[]).map(id=>({name:groupings[id],
          run:()=>{setArrange(id);keepArrange(id);keep(undefined)}}))}/>}
        {readable&&<Filters fields={filter?options:shared.map(item=>item.column)} rules={rules} change={setRules}/>}
        {tools&&<ColumnPicker groups={groups} show={showColumn}/>}
        {tools&&verbs}
        {!!more.length&&<Menu label="More table actions" disabled={locked} icon={<Ellipsis size={16}/>} commands={more}/>}
      </div>
    </header>{tabs}</>:tools&&<div className="lr-actions-bar">
      {!owner&&parent&&<DefinitionPicker kind="category" label="Row category" value="" onChange={choose}/>}
      {verbs}
    </div>}
    {paste&&editable&&<PasteRows draft={paste} parent={container} columns={standalone&&!filter?[nameColumn,...options.filter(c=>visibleIn(owner!,c))]:columns} fields={options} ready={!!fields.data}
      update={next=>stage({paste:next},paste)} commit={async build=>{
        await writeRows(identity,paste.base,async()=>{
          const change=await build();
          return addLinks(change,change.ops.map(op=>op.op==='put'?op.doc.id:''),paste.base);
        });
        stage({paste:undefined},paste);
      }}/>}
    {cell&&editable&&(conflict||absent)&&<div role="alert">
      {conflict?'The project changed. Copy your draft before cancelling.':'Editing '+(rows.find(row=>idOf(row)===cell.id)?.name??'a row on another page')+' · '+cell.column.label}
      <code>{cell.raw}</code>
      {absent&&<Button onClick={()=>page.jump(cell.id)}>Show row</Button>}
    </div>}
    {(error||lasting(fields.error))&&<div role="alert">{error||'Properties unavailable.'}</div>}
    {!outline.enabled&&!standalone&&(rows.length>12||list.seek||list.next||list.previous||list.error)&&<RowNavigation page={page}/>}
    <div className="lk-grid-scroll" ref={sheet}>
      <table ref={table} style={standalone?{minWidth:Array.from({length:slots},(_,i)=>widthAt(i)).reduce((a,b)=>a+b,actionsWidth)}:undefined}
        role={outline.enabled?'treegrid':'grid'} aria-label={view?.name??(standalone?'Entities':'Child rows')}>
        {standalone&&<colgroup>{Array.from({length:slots},(_,i)=><col key={i} style={{width:widthAt(i)}}/>)}<col/></colgroup>}
        {!grouped&&<thead><tr>{main.map((c,i)=><th key={keyOf(c)} data-type={c.type}><span className="lr-label" title={c.label}>{c.label}</span>
          {standalone&&<Grip table={table} index={i} label={c.label} width={widthAt(i)} keep={value=>resize(widthKey(i),value)}/>}</th>)}<th className="lr-actions"/></tr></thead>}
        <tbody>{outline.enabled?entries.map(showEntry):visible.map(item=><Values key={item.ref.id} item={item} columns={columns} rows={rows}
          fields={!mixed&&item.category===owner?fields:undefined} render={(data,labels,late)=>showRow(item,data,labels,late)}/>)}</tbody>
      </table>
      {flat&&matches&&!matches.items.length&&<p className="lr-none">{wanted||rules.length?'Nothing matches. Change the search or the filters.':'Nothing here yet.'}</p>}
    </div>
    {standalone&&!outline.enabled&&<More {...flat?hits:list} label="rows"/>}
    {menu&&<ContextMenu {...menu} close={()=>setMenu(undefined)}/>}
    <More {...fields} previous={fields.previous??(fields.data?.start&&fieldKey?()=>keep(undefined):undefined)} label="columns"/>
    {removing&&<Confirmation title="Delete this row?" action="Delete row" onCancel={()=>remove(undefined)}
      onConfirm={()=>erase(removing)}><p>Delete {removing.name} and its outgoing relations?</p></Confirmation>}
  </div>;
}
