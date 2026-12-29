import {useLayoutEffect,useState} from 'react';
import {ArrowDown,ArrowUp,Columns3,Plus,Trash2} from 'lucide-react';
import {Button,Combobox} from '../kit/Controls';
import {Checkbox} from '../kit/Inputs';
import {Sheet,Select,TextField,DefinitionPicker,useSchema} from '../schema/controls';
import {More,useFields,useRequest,useWorkspace} from '../entities/data';
import {readDocument} from '../host';
import type {Entity} from '../entities/Drafts';
import {parseRows} from '../editor/collectionModel';
import {builtin,editors,isColumns,isView,keyOf,nameColumn,orderColumn,pasteRows,rowKey,
  type Binding,type Change,type Paste,type TableView} from './rowModel';
import {EditableRows} from './EditableRows';
import type {Column} from './registry';
import {words,type Layout} from '../presentations/model';
import '../editor/collection.css';

const message=(e:unknown)=>/STALE_BASE|CONFLICT|INDEX_PENDING|UNREVIEWED_PATCH/.test(String(e))?
  'The project changed. Keep a copy of your draft and reopen the table.':(e as Error).message;

export function PasteRows({draft,parent,columns,fields,ready,update,commit}:{
  draft:Paste,parent?:string,columns:Binding[],fields:Binding[],ready:boolean,
  update:(next?:Paste)=>void,commit:(build:()=>Promise<Change>)=>Promise<void>
}){
  const {client,busy}=useWorkspace();
  const {project,base}=useSchema();
  const [issue,warn]=useState('');
  const choices=columns.flatMap(c=>{
    if(c.type==='relation')return [c];
    if(builtin(c))return c.key==='category'?[]:[c];
    const field=fields.find(f=>f.key===c.key&&(!c.origin||f.origin===c.origin));
    if(!field||!editors(field.type).includes(c.type)||['map','list','composite'].includes(c.type))return [];
    return [{...field,...c}];
  });
  let rows:string[][]=[],error='';
  try{rows=parseRows(draft.text)}catch(e){error=message(e)}
  const width=rows.reduce((n,row)=>Math.max(n,row.length),0);
  if(width>50)error='Map up to 50 columns per import.';
  const match=(text:string)=>choices.find(c=>c.label.toLowerCase()===text?.toLowerCase());
  const hasHeader=draft.header??(rows.length>1&&width>1&&rows[0].some(s=>match(s)?.key==='name'));
  const data=hasHeader?rows.slice(1):rows;
  const options=[...choices.map(c=>({id:keyOf(c),name:c.label})),{id:'skip',name:'Skip'}];
  const layout=JSON.stringify([width,hasHeader?rows[0]:null]);
  const saved=draft.mapping?.layout===layout?draft.mapping.keys:undefined;
  const keys=saved??Array.from({length:Math.min(width,50)},(_,i)=>{
    const column=hasHeader?match(rows[0][i]):width===1?nameColumn:choices[i];
    return column?keyOf(column):'';
  });
  // Freeze inferred bindings too. A different page or a hidden field must
  // never silently change the destination of a pasted column.
  useLayoutEffect(()=>{
    if(ready&&!busy&&!error&&!saved)update({...draft,mapping:{layout,keys}});
  },[ready,busy,draft,layout]);
  if(ready&&saved?.some(key=>key&&!options.some(option=>option.id===key)))
    error='Remap unavailable columns or choose Skip.';
  async function save(){
    try{
      if(keys.some(k=>!options.some(o=>o.id===k)))throw Error('Map every column or choose Skip.');
      const mapped=keys.map(k=>choices.find(c=>keyOf(c)===k));
      await commit(()=>pasteRows(client,project,draft.base,draft.category,parent,data,mapped,hasHeader));
    }catch(e){warn(message(e))}
  }
  return <section className="lc-panel lc-paste">
    <textarea autoFocus className="lk-input" aria-label="Pasted rows" rows={4} value={draft.text}
      placeholder="Paste names or tab-separated cells" readOnly={busy}
      onChange={e=>{update({...draft,text:e.target.value});warn('')}}/>
    <Checkbox label="First row contains headers" checked={hasHeader} disabled={busy}
      onChange={header=>{update({...draft,header});warn('')}}/>
    {!!width&&<div className="lc-preview">
      <table aria-label="Paste preview"><thead><tr>{keys.map((key,i)=><th key={i}>
        {hasHeader&&rows[0][i]}<Combobox label={'Map column '+(i+1)} value={key} options={options}
          disabled={busy||!ready} onChange={value=>{
            update({...draft,mapping:{layout,keys:keys.map((key,j)=>i===j?value:key)}});warn('');
          }}/>
      </th>)}</tr></thead><tbody>{data.slice(0,5).map((row,i)=><tr key={i}>
        {keys.map((key,j)=><td key={j} data-skip={key==='skip'}>{row[j]}</td>)}
      </tr>)}</tbody></table>
    </div>}
    {(error||issue||base!==draft.base)&&<div role="alert" className="lk-error">{error||issue||'The project changed. Your text is still here.'}</div>}
    <div className="lc-actions"><Button disabled={busy} onClick={()=>update()}>Cancel paste</Button>
      <Button disabled={busy||!ready||!data.length||!!error||base!==draft.base} variant="primary" onClick={save}>
        Import {data.length} {data.length===1?'row':'rows'}</Button></div>
  </section>;
}

function Configure({initial,revision,update,close,save}:{
  initial:TableView,revision:string,update:(next:TableView)=>void,close:()=>void,save:(next:TableView)=>Promise<void>
}){
  const {base}=useSchema();
  const {busy}=useWorkspace();
  const [error,warn]=useState('');
  const view=initial;
  const fields=useFields(view.category);
  const available=[nameColumn,...fields.data?.items.map(({field,ref})=>({
    key:field.key,label:field.name,type:field.type,origin:ref.id}))??[]];
  const columns=view.columns.length?view.columns:available;
  const unused=[...available,orderColumn].filter(c=>!columns.some(other=>keyOf(other)===keyOf(c)));
  function patch(next:Partial<TableView>){update({...view,...next});warn('')}
  function move(index:number,by:number){
    const next=columns.slice();next.splice(index+by,0,...next.splice(index,1));patch({columns:next});
  }
  function change(i:number,p:Partial<Column>){patch({columns:columns.map((c,j)=>j===i?{...c,...p}:c)})}
  return <Sheet title="Table view" icon={Columns3} dirty action="Save view" onClose={close}
    error={revision!==base?'The project changed. Your draft has been kept.':error}
    disabled={!view.name.trim()||!view.category||busy||revision!==base||!fields.data||columns.length>50}
    onSubmit={()=>save({...view,columns}).catch(e=>warn(message(e)))}>
    <TextField initial label="View name" value={view.name} onChange={name=>patch({name})}/>
    <Select label="Source" value={view.source} options={[
      {id:'children',name:'Children'},{id:'related',name:'Direct relations'},{id:'category',name:'Category'}]}
      onChange={source=>patch({source:source as TableView['source']})}/>
    {view.source==='related'&&<DefinitionPicker kind="relation" label="Relation for new rows" value={view.relation??''}
      onChange={relation=>patch({relation})}/>}
    <DefinitionPicker kind="category" label="Row category" value={view.category} onChange={category=>patch({category,columns:[]})}/>
    <h3>Columns</h3>
    {columns.length>50&&<small role="alert">Select up to 50 columns.</small>}
    {columns.map((c,i)=>{
      const field=[...available,orderColumn].find(f=>keyOf(f)===keyOf(c));
      const label=field?.label??c.label;
      return <div key={keyOf(c)} className="lr-config">
        <small>{label}</small>
        <input className="lk-input" aria-label={'Header for '+label} required value={c.label} onChange={e=>change(i,{label:e.target.value})}/>
        <select className="lk-input" aria-label={'Editor for '+label} value={c.type} onChange={e=>change(i,{type:e.target.value})}>
          {editors(field?.type??c.type).map(type=><option key={type} value={type}>{type==='sql'?'SQL type':type==='key'?'Primary key':type}</option>)}
        </select>
        <Button variant="icon" disabled={!i} aria-label={'Move '+label+' up'} onClick={()=>move(i,-1)}><ArrowUp size={14}/></Button>
        <Button variant="icon" disabled={i===columns.length-1} aria-label={'Move '+label+' down'} onClick={()=>move(i,1)}><ArrowDown size={14}/></Button>
        <Button variant="icon" aria-label={'Hide '+label} disabled={keyOf(c)==='name'}
          onClick={()=>patch({columns:columns.filter(col=>col!==c)})}><Trash2 size={14}/></Button>
      </div>;
    })}
    {!columns.some(c=>c.type==='relation')&&<DefinitionPicker kind="relation" label="Add relation column" value=""
      onChange={key=>patch({columns:[...columns,{key,label:'Reference',type:'relation'}]})}/>}
    <More {...fields} label="fields"/>
    {!!unused.length&&<Select label="Add column" options={unused.map(c=>({id:keyOf(c),name:c.label}))}
      onChange={key=>patch({columns:[...columns,unused.find(c=>keyOf(c)===key)!]})}/>}
  </Sheet>;
}

const plural=(noun:string)=>noun[0].toUpperCase()+noun.slice(1)+'s';
export function TableViews({doc,full,hasRows,layout}:{doc:Entity,full:boolean,hasRows:boolean,layout?:Layout}){
  const {project,base,editable}=useSchema();
  const {tableViews,chooseView,rowDrafts,stageRows,writeRows,client,canUndoRows}=useWorkspace();
  const settings=useRequest(editable?{type:'get',ref:{project,id:project}}:undefined)?.data?.header?.graph as
    {view?:{rules?:{category:string,columns?:Column[]}[]}}|undefined;
  const rules=settings?.view?.rules;
  const rule=Array.isArray(rules)?rules.find(item=>item?.category===doc.category)?.columns:undefined;
  const columns=isColumns(rule)?rule:undefined;
  const owner=doc.id;
  const key='views/'+owner;
  const config=rowDrafts.get(key)?.config;
  const selected=tableViews.get(owner);
  const choose=(id:string)=>chooseView(owner,id);
  const saved=Array.isArray(doc.tableViews)?doc.tableViews.filter(isView):[];
  // The category's table layout is the starting point for each of its pages.
  const standard=layout?.kind==='table'&&typeof layout.rows==='string'&&isColumns(layout.columns)&&layout.columns.length?
    {id:'layout',name:plural(words(layout.noun)||'row'),category:layout.rows,source:'children',columns:layout.columns} as TableView:undefined;
  const view=saved.find(v=>v.id===selected)??(selected===''?undefined:saved[0])??standard;
  const custom=view!==standard;
  function configure(view:TableView={id:'view-'+crypto.randomUUID(),name:'',category:'',source:'children',columns:[]}){
    stageRows(key,{owner,config:{base,view}});
  }
  async function save(next:TableView){
    await writeRows(key,config!.base,async()=>{
      const original=await readDocument(client,{project,id:owner},config!.base) as Entity;
      const previous=original.tableViews??[];
      if(!Array.isArray(previous))throw Error('The current view format is unavailable.');
      const views=[...previous];
      const index=views.findIndex(v=>v?.id===next.id);
      if(index<0)views.push(next);else views[index]=next;
      return {ops:[{op:'put',doc:{...original,tableViews:views}}],undo:[{op:'put',doc:original}]};
    });
    choose(next.id);stageRows(key,{config:undefined});
  }
  const grid=rowKey(project,owner,view?.id);
  const visible=view||hasRows||columns||canUndoRows(grid)||rowDrafts.has(grid);
  if(!visible&&!config)return full&&editable?<section className="li-section lr-empty" aria-label="Children"><Button onClick={()=>configure()}><Plus size={14}/>New table view</Button></section>:null;
  return <section className="li-section lr-section" aria-label="Children">
    <div className="le-heading">
      <h3>{view?.name??'Children'}</h3>
      {!!saved.length&&<Combobox label="Table view" options={[{id:'',name:standard?.name??'Children'},...saved.map(v=>({id:v.id,name:v.name}))]}
        value={custom?view?.id??'':''} onChange={choose}/>}
      {editable&&full&&<Button onClick={()=>configure()}><Plus size={14}/>New table view</Button>}
      {editable&&view&&custom&&<Button aria-label="Configure view" variant="icon" onClick={()=>configure(view)}><Columns3 size={15}/></Button>}
    </div>
    {config&&<Configure initial={config.view} revision={config.base}
      update={view=>stageRows(key,{config:{...config,view}})} save={save} close={()=>stageRows(key,{config:undefined})}/>}
    {visible&&<EditableRows key={view?.id??owner} view={view} parent={owner} columns={columns} compact={!full} noun={custom?undefined:words(layout?.noun)}/>}
  </section>;
}
