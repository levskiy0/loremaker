import {useEffect,useLayoutEffect,useRef,useState,type KeyboardEvent} from 'react';
import {ArrowUpRight,ChevronDown,ChevronRight,ChevronsDownUp,ClipboardPaste,Folder,FolderOpen,FolderTree,List,ListTree,Ellipsis,KeyRound,Link2,Plus,Trash2,Undo2} from 'lucide-react';
import {Button,Combobox,MultiSelect} from '../kit/Controls';
import {Confirmation} from '../kit/Overlays';
import {Checkbox} from '../kit/Inputs';
import {SqlTypeCell,sqlIcon} from '../kit/SqlTypeCell';
import '../kit/grid.css';
import {DefinitionPicker,useNames,useSchema} from '../schema/controls';
import {optionKey,optionName} from '../schema/model';
import {readDocument,type Ref,type Summary,type ResponseFor} from '../host';
import {More,useRequest,useFaces,useWindow,useWorkspace,useLabels} from '../entities/data';
import {entity,type Entity} from '../entities/Drafts';
import {formatValue} from '../entities/Presentation';
import {Reference,resolveType} from '../entities/Fields';
import {Glyph} from '../entities/Picture';
import {keepArrange,readArrange,useOutline,type Entry} from './outline';
import {RowNavigation,useRowPage} from './Rows';
import {binding,builtin,categoryColumn,isReference,rowKey,editors,editRow,keyOf,nameColumn,newRow,orderColumn,
  type Binding,type Cell,type Paste,type TableView,type Change} from './rowModel';
import type {Column} from './registry';
import {PasteRows} from './TableViews';

type Props={folder?:string,parent?:string,view?:TableView,columns?:Column[],compact?:boolean,noun?:string};
const errorMessage=(error:unknown)=>/STALE_BASE|CONFLICT|INDEX_PENDING|UNREVIEWED_PATCH/.test(String(error))?
  'The project changed. Your edit has been kept.':(error as Error).message;
const idOf=(item:Summary)=>item.ref.id;
const text=(value:unknown)=>value===undefined?'':String(value);

function Values({item,rows,columns,fields,render}:{
  item:Summary,rows:Summary[],columns:Binding[],fields?:FieldPage,render:(data?:FieldPage)=>React.ReactNode
}){
  const owner=item.category;
  const {editable}=useSchema();
  const link=columns.find(c=>c.type==='relation')?.key;
  const keys=columns.filter(c=>!builtin(c)&&c.type!=='relation').map(c=>c.key);
  const alternate=useRequest(owner&&editable&&!fields&&(keys.length||link)?
    {type:'editFields',owner,keys,link,ids:rows.filter(r=>r.category===owner).map(idOf),compact:true}:undefined);
  return render(fields??alternate?.data);
}
// The picture request is shared by the whole page of rows.
function Face({id,peers}:{id:string,peers:Summary[]}){
  return <Glyph face={useFaces(peers.map(idOf)).faces.get(id)}/>;
}
type FieldPage=ResponseFor<{type:'editFields',owner:string}>;
type Movement={id:string,key:string};

// The input lies exactly over the text it replaces, so no cell, row or column
// changes its size when editing starts.
const over=(input:HTMLInputElement|null)=>{
  const text=input?.previousElementSibling as HTMLElement|null|undefined;
  if(input&&text)input.style.left=text.offsetLeft+'px';
};
export function EditableRows({folder,parent,view,columns:configured,compact=false,noun='row'}:Props){
  const {base,project,editable}=useSchema();
  const {selection,records,drafts,onSelect,edit,focus,busy,rowDrafts,stageRows,writeRows,canUndoRows,client,openWorkspace}=useWorkspace();
  const standalone=!parent;
  const identity=rowKey(project,parent,view?.id);
  const {cell,paste,focus:pending,category:restored}=(editable?rowDrafts.get(identity):undefined)??{};
  const stage=(patch:Parameters<typeof stageRows>[1],expected?:Cell|Paste)=>
    stageRows(identity,{owner:parent,viewId:view?.id,category:filter,...patch},expected);
  const [filter,choose]=useState(restored??folder??(standalone&&readArrange()==='list'?records.find(item=>item.ref.id===selection)?.category:undefined));
  const related=view?.source==='related'?parent:undefined;
  const container=!view||view.source==='children'?parent:undefined;
  const [arrange,setArrange]=useState(readArrange);
  const outline=useOutline(standalone&&!filter?arrange:'list',client);
  const list=useRowPage({parent:container,category:view?.category||filter||undefined,related,off:outline.enabled},client);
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
  const rows=outline.enabled?branches.map(entry=>entry.item):list.rows;
  const [fieldKey,keep]=useState(cell?.column.definition?.key);
  const [hidden,hide]=useState<string[]>([]);
  const [error,warn]=useState('');
  const [removing,remove]=useState<Summary>();
  const [expanded,expand]=useState<string>();
  const [active,activate]=useState<Movement>();
  const seen=useRef<string>(undefined);
  const ref=useRef<HTMLDivElement>(null);
  const [narrow,size]=useState(compact);
  useLayoutEffect(()=>{
    if(compact||typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(([entry])=>size(!standalone&&entry.contentRect.width<540));
    observer.observe(ref.current!);
    return ()=>observer.disconnect();
  },[compact,standalone]);
  useEffect(()=>{
    if(!standalone||page.loading||seen.current===selection)return;
    seen.current=selection;
    if(!selection)return;
    requestAnimationFrame(()=>ref.current?.querySelector('tr[aria-selected=true]')?.scrollIntoView?.({block:'nearest'}));
    if(!rows.some(row=>row.ref.id===selection)&&!drafts.all.some(d=>d.ref.id===selection&&!d.original)){
      if(!folder)choose(undefined);
      page.jump(selection);
    }
  },[selection,page.loading]);
  const bindings=view?.columns??configured;
  const owner=paste?.category||view?.category||folder||filter||outline.lead||rows[0]?.category;
  const sample=rows.filter(row=>row.category===owner).slice(0,50);
  const categories=useNames('category',[...new Set(rows.flatMap(item=>item.category?[item.category]:[]))]);
  const link=bindings?.find(c=>c.type==='relation')?.key;
  const keys=bindings?.filter(c=>!builtin(c)&&c.type!=='relation').map(c=>c.key);
  const fields=useWindow(editable&&owner?{type:'editFields',owner,ids:sample.map(idOf),
    keys,link,compact:true,seek:fieldKey??(standalone?focus:undefined)} as const:undefined);
  const options=fields.data?.items.map(binding)??[];
  const cols:Binding[]=bindings??[nameColumn,...(standalone&&!folder&&!outline.byFolder?[categoryColumn]:[]),...options,...(!standalone?[orderColumn]:[])];
  const columns=cols.filter(c=>!hidden.includes(keyOf(c)));
  const labelOf=useLabels(fields.data?.items.flatMap(({values})=>Object.values(values).map(value=>value.value))??[]);
  const main=narrow?columns.slice(0,2):columns;
  const details=narrow?columns.slice(2):[];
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
    element.focus();
    stage({focus:undefined});
  });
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
    try{
      const revision=await writeRows(identity,next.base,async()=>{
        const change=await editRow(client,project,next);
        return next.creating?addLinks(change,[next.id],next.base):change;
      });
      if(!builtin(next.column)&&fields.data?.start)keep(next.column.key);
      stage({cell:undefined,focus:{...after??{id:next.id,key:keyOf(next.column)},revision}},next);
    }catch(e){stage({cell:{...next,error:errorMessage(e)}},next)}
  }
  async function erase(item:Summary){
    remove(undefined);
    try{
      await writeRows(identity,base,async()=>({ops:[{op:'remove',id:item.ref.id}],
        undo:[{op:'put',doc:await readDocument(client,item.ref,base)}]}));
    }catch(e){warn(errorMessage(e))}
  }
  function add(category=owner,parent=container){
    if(!category||locked)return;
    const creating=newRow(category,parent);
    stage({cell:{id:creating.id,base,raw:'',creating,column:nameColumn}});
  }
  function movement(id:string,key:string,by:number):Movement|undefined{
    const index=columns.findIndex(c=>keyOf(c)===key)+by;
    const target=index<0?columns.at(-1):columns[index%columns.length];
    const row=visible[visible.findIndex(r=>idOf(r)===id)+Math.floor(index/columns.length)];
    if(target&&row)return {id:idOf(row),key:keyOf(target)};
  }
  const cursor=active&&visible.some(r=>r.ref.id===active.id)&&columns.some(c=>keyOf(c)===active.key)?
    active:{id:visible[0]?.ref.id,key:main[0]&&keyOf(main[0])};
  function showRow(item:Summary,data?:FieldPage,entry?:Entry&{kind:'row'}){
    const {id}=item.ref;
    const branch=!!entry&&!!item.children;
    const draft=editable?drafts.read(item.ref):undefined;
    const doc=draft&&entity(draft);
    const name=doc?.name??item.name??'Untitled';
    const open=expanded===id;
    function resolve(c:Binding){
      if(builtin(c))return {column:c,value:c.key==='name'?name:c.key==='order'?item.order:categories.get(item.category??'')??item.category};
      if(c.type==='relation'){
        const entry=data?.links?.rows[id];
        if(!entry||link!==c.key)return;
        return {column:c,value:entry.target,multiple:entry.locked};
      }
      const field=data?.items.find(f=>f.field.key===c.key&&(!c.origin||c.origin===f.ref.id));
      if(!field)return;
      const definition=resolveType(field.field,data!.types??{});
      const supported=editors(definition.type).includes(c.type)||field.field.type===c.type;
      if(!supported)return;
      const result=field.values[id],patch=draft?.patch.attributes;
      const changed=patch&&JSON.stringify(patch[c.key])!==JSON.stringify(draft.original?.attributes?.[c.key]);
      const fallback=field.resolvedDefault??field.field.default;
      const value=changed?Object.hasOwn(patch,c.key)?patch[c.key]:fallback:result?.shared?fallback:result?.value;
      return {column:{...c,definition:{...field.field,...definition}},value,original:field.field,
        review:!changed&&result?.state==='needs_review',truncated:result?.truncated};
    }
    const badges=columns.flatMap(c=>{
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
      function begin(){
        // A click elsewhere in the table finishes the edit, as in a spreadsheet.
        if(cell&&!busy&&!paste&&!current){void commit(cell,{id,key});return}
        if(locked)return;
        if(!editable||c.type==='category'){onSelect(id);return}
        if(!resolved)return;
        if(complex||draft||resolved.multiple){edit(id,field?.key);return}
        stage({cell:start()});
      }
      function keyDown(e:KeyboardEvent){
        if(e.defaultPrevented||e.nativeEvent.isComposing)return;
        if(current&&e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!busy)cancel();return}
        if(e.key==='Tab'){
          if(locked&&!current&&c.type==='sql')return;
          const next=movement(id,key,e.shiftKey?-1:1);
          if(next){
            e.preventDefault();
            if(current)void commit(current,next);
            else if(c.type==='sql'&&e.target instanceof HTMLInputElement&&e.target.value!==text(value))
              void commit(start(e.target.value),next);
            else stage({focus:next});
          }
          return;
        }
        if(current&&e.key==='Enter'){e.preventDefault();void commit(current);return}
        if(e.target!==e.currentTarget)return;
        if(branch&&key==='name'&&(e.key==='ArrowRight'&&!entry.open||e.key==='ArrowLeft'&&entry.open)){
          e.preventDefault();outline.toggle(entry.key);return;
        }
        const plain=!!direct&&!complex&&!isReference(c)&&!options&&!['boolean','key','sql','date','category'].includes(c.type);
        // Typing over a cell replaces it, as in any spreadsheet.
        if(plain&&!locked&&e.key.length===1&&e.key!==' '&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();stage({cell:start(e.key)});return}
        if(plain&&!locked&&(e.key==='Delete'||e.key==='Backspace')&&key!=='name'&&key!=='order'){e.preventDefault();void commit(start(''));return}
        if(e.key==='Enter'||e.key==='F2'||e.key===' '){
          e.preventDefault();
          const input=e.currentTarget.querySelector<HTMLElement>('input,[role=combobox]');
          if(input){input.focus();input.click()}else begin();
          return;
        }
        const amount={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns.length,ArrowDown:columns.length,
          Home:-columns.indexOf(c),End:columns.length-1-columns.indexOf(c)}[e.key];
        if(amount===undefined)return;
        e.preventDefault();
        const target=movement(id,key,amount);
        if(target)stage({focus:target});
      }
      const Icon=sqlIcon(text(value));
      const options=field?.options?.map(o=>({id:optionKey(o),name:optionName(o)}));
      const active=cursor.id===id&&cursor.key===key;
      const Tag=detail?'div':'td';
      const display=resolved?.multiple?'Edit multiple links':resolved?.review?'Needs review':!resolved&&data&&!builtin(c)?'':labelOf(value)??formatValue(value,resolved?.original??field,data?.types);
      return <Tag key={key} role="gridcell" aria-label={label} tabIndex={active?0:-1} data-col={key} data-id={id} data-editing={!!current||undefined}
        onKeyDown={keyDown} onFocus={()=>activate({id,key})}
        onClick={e=>{
          // A portalled option already submitted its own edit.
          if(e.currentTarget.contains(e.target as Node)&&!(e.target as Element).closest('input,button,select,label'))begin();
        }}>
        {detail&&<small>{column.label}</small>}
        {key==='name'&&entry&&<span className="lr-lead" style={{paddingLeft:20*entry.depth}}>
          {branch?<Button variant="icon" tabIndex={-1} aria-expanded={entry.open} aria-label={(entry.open?'Collapse ':'Expand ')+name}
            onClick={()=>outline.toggle(entry.key)}>{entry.open?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</Button>:<i/>}
          <Face id={id} peers={entry.peers}/></span>}
        {key==='name'&&!!badges.length&&<span className="lr-badges">{badges}</span>}
        {current&&!isReference(column)?
          <><span className="lr-value lr-under" aria-hidden="true">{display||'\u00a0'}</span><input type={column.type==='date'?'date':'text'} className="lr-type" ref={over} aria-label={column.label}
            value={current.raw} readOnly={busy} autoFocus onFocus={e=>{if(e.target.value===text(value))e.target.select()}} aria-invalid={!!current.error}
            onChange={e=>{if(!busy)stage({cell:{...current,raw:e.target.value,error:undefined}})}}/></>:
        direct&&!complex&&c.type==='sql'?<div className="lk-typed" data-type={display.toLowerCase()}>
          <Icon size={14}/><SqlTypeCell column={name} value={text(value)} commit={raw=>{if(locked)return 'Finish the active edit.';void commit(start(raw))}}/>
        </div>:
        direct&&!complex&&(c.type==='boolean'||c.type==='key')?<Checkbox hideLabel label={label} disabled={locked}
          checked={value===true} mixed={value===undefined} onChange={next=>void commit(start(String(next)))}/>:
        direct&&!complex&&isReference(c)?<Reference label={label} value={value as Ref|undefined} target={c.type==='relation'?data?.links?.target:field?.target}
          onChange={next=>{if(!locked)void commit({...start(''),value:next})}}/>:
        direct&&!complex&&options?<Combobox label={label} value={text(value)} options={options}
          onChange={next=>{if(!locked)void commit(start(next))}}/>:
        <span className="lr-value" title={display} data-entity={key==='name'?id:undefined}>{display}{draft&&key==='name'?' •':''}{key==='name'&&branch&&<small>{item.children}</small>}</span>}
        {current?.error&&<div role="alert" className="lk-error">{current.error}</div>}
      </Tag>;
    }
    return <>
      <tr data-row-id={id} aria-selected={selection===id} aria-level={entry&&entry.depth+1} aria-expanded={branch?entry.open:undefined}>
        {main.map(c=>render(c))}
        <td className="lr-actions">
          {entry&&editable&&<Button variant="icon" className="lr-hint" aria-label={'Add inside '+name} title={'Add inside '+name} disabled={locked}
            onClick={()=>{if(!entry.open)outline.toggle(entry.key,true);add(item.category,id)}}><Plus size={14}/></Button>}
          <Button variant="icon" aria-label={'Open '+name} title={'Open '+name} onClick={()=>onSelect(id)}><ArrowUpRight size={14}/></Button>
          <Button variant="icon" aria-label={'Details for '+name} aria-expanded={open} title="Row details"
            onClick={()=>expand(open?undefined:id)}><Ellipsis size={16}/></Button>
        </td>
      </tr>
      {open&&<tr><td role="presentation" colSpan={main.length+1}><div className="lr-detail">
        {details.map(c=>render(c,true))}
        {editable&&<Button disabled={locked} aria-label={'Delete row '+name} onClick={()=>remove(item)}><Trash2 size={14}/>Delete row</Button>}
      </div></td></tr>}
    </>;
  }
  function showEntry(entry:Entry){
    if(entry.kind==='row'){
      const {item,peers}=entry;
      return <Values key={entry.key} item={item} columns={columns} rows={peers}
        fields={sample.includes(item)?fields.data:undefined} render={data=>showRow(item,data,entry)}/>;
    }
    const wide=main.length+1,style={paddingLeft:20*entry.depth};
    if(entry.kind!=='folder')return <tr key={entry.key}><td role="presentation" colSpan={wide}><div className="lr-lead" style={style}>
      <Button onClick={()=>entry.kind==='more'?outline.extend(entry.branch):outline.restart(entry.branch)}>
        {entry.kind==='more'?'Show more rows':'Show earlier rows'}</Button></div></td></tr>;
    const {folder,open,total}=entry;
    return <tr key={entry.key} className="lr-folder" aria-level={entry.depth+1} aria-expanded={open}>
      <td role="gridcell" colSpan={wide}><div style={style}>
        <Button aria-expanded={open} aria-label={folder.name+', '+total+(total===1?' row':' rows')} onClick={()=>outline.toggle(entry.key)}>
          {open?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
          {open?<FolderOpen size={16}/>:<Folder size={16}/>}<span>{folder.name}</span><small>{total}</small></Button>
        {editable&&<Button variant="icon" className="lr-hint" aria-label={'Add row to '+folder.name} title={'Add row to '+folder.name} disabled={locked}
          onClick={()=>{outline.toggle(entry.key,true);add(folder.id)}}><Plus size={14}/></Button>}
      </div></td></tr>;
  }
  return <div className={'lk-grid lr-grid'+(standalone?' la-table':'')} ref={ref} data-narrow={narrow} onPaste={event=>{
    const text=event.clipboardData.getData('text/plain');
    if(editable&&!locked&&owner&&/[\n\t]/.test(text)){event.preventDefault();stage({paste:{text,base,category:owner}})}
  }}>
    {editable&&<div className="lr-actions-bar">
      {standalone&&!filter&&<div className="lr-arrange" role="group" aria-label="Arrange rows">
        {([['folders','Folders',FolderTree],['tree','Tree',ListTree],['list','List',List]] as const).map(([id,name,Icon])=>
          <Button key={id} aria-pressed={arrange===id} disabled={dirty} onClick={()=>{setArrange(id);keepArrange(id);keep(undefined)}}><Icon size={14}/>{name}</Button>)}
        {outline.enabled&&<Button variant="icon" aria-label="Collapse all" title="Collapse all" disabled={!outline.anyOpen||dirty} onClick={outline.collapse}><ChevronsDownUp size={14}/></Button>}
      </div>}
      {outline.enabled&&<RowNavigation page={{find,jump:page.jump,error:page.error}}/>}
      {standalone&&!folder&&<DefinitionPicker label="Category" kind="category" value={filter??''} options={[{id:'',name:'All categories'}]}
        onChange={id=>{if(!locked){choose(id||undefined);keep(undefined);list.reset();hide([])}}}/>}
      {standalone&&!!options.length&&<MultiSelect label="Visible columns" options={options.map(c=>({id:keyOf(c),name:c.label}))}
        value={options.map(keyOf).filter(key=>!hidden.includes(key))} onChange={keys=>hide(options.map(keyOf).filter(key=>!keys.includes(key)))}/>}
      {!owner&&parent&&<DefinitionPicker kind="category" label="Row category" value="" onChange={choose}/>}
      {!paste&&<div className="lr-verbs" data-editing={!!cell||undefined}>
        <div inert={!!cell}>
          <Button disabled={!owner||busy} onClick={()=>add()}><Plus size={15}/>Add {noun||'row'}</Button>
          <Button disabled={!owner||busy} onClick={()=>owner&&stage({paste:{base,text:'',category:owner}})}><ClipboardPaste size={15}/>Paste rows</Button>
          <Button aria-label="Undo row change" title="Undo row change" disabled={busy||!canUndoRows(identity)}
            onClick={()=>writeRows(identity,base).catch(e=>warn(errorMessage(e)))}><Undo2 size={15}/>Undo</Button>
        </div>
        {/* Takes the same place, so the table below never moves. */}
        {cell&&<div><Button disabled={busy} onClick={cancel}>Cancel edit</Button>
          <Button disabled={busy||!!conflict} onClick={()=>commit(cell)} variant="primary">Save</Button></div>}
      </div>}
    </div>}
    {paste&&editable&&<PasteRows draft={paste} parent={container} columns={columns} fields={options} ready={!!fields.data}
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
    {(error||fields.error)&&<div role="alert">{error||'Properties unavailable.'}</div>}
    {!outline.enabled&&(standalone||rows.length>12||list.seek||list.next||list.previous||list.error)&&<RowNavigation page={page}/>}
    <div className="lk-grid-scroll">
      <table role={outline.enabled?'treegrid':'grid'} aria-label={view?.name??(standalone?'Entities':'Child rows')}><thead>
        <tr>{main.map(c=><th key={keyOf(c)} data-type={c.type}>{c.label}</th>)}<th className="lr-actions"/></tr></thead>
        <tbody>{outline.enabled?entries.map(showEntry):visible.map(item=><Values key={item.ref.id} item={item} columns={columns} rows={rows}
          fields={item.category===owner?fields.data:undefined} render={data=>showRow(item,data)}/>)}</tbody>
      </table>
    </div>
    <More {...fields} previous={fields.previous??(fields.data?.start&&fieldKey?()=>keep(undefined):undefined)} label="columns"/>
    {removing&&<Confirmation title="Delete this row?" action="Delete row" onCancel={()=>remove(undefined)}
      onConfirm={()=>erase(removing)}><p>Delete {removing.name} and its outgoing relations?</p></Confirmation>}
  </div>;
}
