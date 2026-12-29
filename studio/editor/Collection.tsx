import { useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, ArrowUpRight, ClipboardPaste, Columns3, Copy, FolderPlus,
  Link2, Plus, Table2, Trash2, Unlink, X
} from 'lucide-react';
import { Button, Combobox, type Option } from '../kit/Controls';
import { Checkbox } from '../kit/Inputs';
import { Grid, TextCell, type GridColumn } from '../kit/Grid';
import { Confirmation } from '../kit/Overlays';
import {
  addRows, ancestry, attrKey, available, builtins, choices, discardRow, editCell, editors,
  newField, parseRows, rowsFor, types, uid, type Column, type Entity, type Project, type View
} from './collectionModel';
import './collection.css';

export type CollectionProps = {
  project:Project, owner:string, validate:(next:Project)=>void,
  onSave:(next:Project,openId?:string)=>void, onClose:()=>void
};

const options = (list:string[])=>list.map(id=>({id,name:id[0].toUpperCase()+id.slice(1)}));
const message = (error:unknown)=>error instanceof Error ? error.message : String(error);
function fresh(owner:string):View {
  return {id:uid('view'),owner,name:owner?'Related entities':'All entities',
    source:owner?'related':'category',group:'',columns:builtins.slice(0,2)};
}
function initial(project:Project,owner:string) {
  const views = project.views ?? [];
  return views.some(v=>v.owner===owner) ? project : {...project,views:[...views,fresh(owner)]};
}
function targets(objects:Entity[]) {
  const seen = new Set(['None']), duplicates = new Set<string>();
  for (const {name} of objects) {
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  const used = new Set(['None']);
  return objects.map(({id,name})=>{
    if (duplicates.has(name)) name+=' · '+id;
    while (used.has(name)) name+=' · '+id;
    used.add(name);
    return {id,name};
  });
}
function ColumnSettings({p,v,change,create}:{
  p:Project,v:View,change:(columns:Column[])=>void,create:(name:string,type:string)=>boolean
}) {
  const [name,setName] = useState('');
  const [type,setType] = useState('text');
  const fields = available(p,v.group);
  const extra = fields.filter(f=>!v.columns.some(c=>c.key===f.key));
  const update = (i:number,patch:Partial<Column>)=>change(v.columns.map((c,n)=>i===n?{...c,...patch}:c));
  function move(i:number,offset:number) {
    const next = v.columns.slice();
    next.splice(i+offset,0,...next.splice(i,1));
    change(next);
  }
  return <div className="lc-panel">
    <div className="lc-subtitle"><strong>Columns</strong><span>Headers and formats apply only to this view.</span></div>
    {v.columns.map((c,i)=>{
      const f = p.fields.find(a=>attrKey(a)===c.key);
      const source = fields.find(a=>a.key===c.key)?.label ?? 'Unavailable';
      const allowed = editors(f);
      return <div className="lc-column" key={c.key}>
        <span>{source}{f && f.group!==v.group && <small>Inherited</small>}</span>
        <input className="lk-input" aria-label={'Header for '+source} value={c.label}
          onChange={e=>update(i,{label:e.target.value})}/>
        <Combobox label={'Type for '+source} options={options(allowed)} value={c.type}
          disabled={allowed.length===1} onChange={type=>update(i,{type})}/>
        <div className="lc-inline">
          <Button variant="icon" aria-label={'Move '+source+' up'} disabled={!i} onClick={()=>move(i,-1)}><ArrowUp size={15}/></Button>
          <Button variant="icon" aria-label={'Move '+source+' down'} disabled={i===v.columns.length-1} onClick={()=>move(i,1)}><ArrowDown size={15}/></Button>
          <Button variant="icon" aria-label={'Remove '+source} title="Hide column" disabled={c.key==='name'}
            onClick={()=>change(v.columns.filter(a=>a.key!==c.key))}><X size={16}/></Button>
        </div>
      </div>;
    })}
    <div className="lc-column-add">
      <Combobox label="Add column" value="" placeholder="Add existing field…" disabled={!extra.length}
        options={extra.map(f=>({id:f.key,name:f.label}))}
        onChange={key=>change([...v.columns,extra.find(c=>c.key===key)!])}/>
      {v.group && <>
        <input className="lk-input" placeholder="New attribute name" aria-label="New attribute name"
          data-draft={!!name || type!=='text' || undefined}
          value={name} onChange={e=>setName(e.target.value)}/>
        <Combobox label="New attribute type" options={options(types)} value={type} onChange={setType}/>
        <Button variant="secondary" disabled={!name.trim()} onClick={()=>{if (create(name,type)) {setName('');setType('text')}}}>
          <Plus size={15}/>Create attribute</Button>
      </>}
    </div>
    <small>{v.group?'New attributes are added to the category. Removing a column keeps its values.':
      'Choose a category to include its attributes.'}</small>
  </div>;
}

function PasteRows({p,v,text,setText,commit,cancel}:{
  p:Project,v:View,text:string,setText:(text:string)=>void,commit:(next:Project)=>void,cancel:()=>void
}) {
  const [header,setHeader] = useState<boolean>();
  const [mapped,map] = useState<Record<number,string>>({});
  let rows:string[][] = [], error='';
  try { rows=parseRows(text) } catch (e) { error=message(e) }
  const width = rows.reduce((n,row)=>Math.max(n,row.length),0);
  const match = (label:string)=>v.columns.find(c=>c.label.toLowerCase()===label?.toLowerCase());
  const hasHeader = header ?? (rows.length>1 && width>1 && rows[0].some(s=>match(s)?.key==='name'));
  const data = hasHeader ? rows.slice(1) : rows;
  const keys = Array.from({length:width},(_,i)=>{
    const key=mapped[i];
    if(key!==undefined)return key==='skip'||v.columns.some(c=>c.key===key)?key:'';
    return (hasHeader ? match(rows[0][i])?.key : width===1?'name':v.columns[i]?.key) ?? '';
  });
  const options = [...v.columns.map(c=>({id:c.key,name:c.label})),{id:'skip',name:'Skip'}];
  const [issue,setIssue] = useState('');
  // Only a new source layout resets assignments. An unfinished quoted
  // cell has no layout yet, and changing an editor keeps its field ID.
  const layout = error ? null : JSON.stringify([v.group,width,hasHeader ? rows[0] : null]);
  const previousLayout=useRef(layout);
  useLayoutEffect(()=>{
    if(layout!==null&&layout!==previousLayout.current){
      previousLayout.current=layout;
      map({});
    }
    setIssue('');
  },[layout,v.columns]);
  function add() {
    try { commit(addRows(p,v,data,keys,hasHeader)) } catch (e) { setIssue(message(e)) }
  }
  return <div className="lc-panel lc-paste">
    <label htmlFor="lc-data">Paste one name per line or tab-separated cells from Excel. Each row creates a new entity.</label>
    <textarea id="lc-data" className="lk-input" aria-label="Pasted rows" rows={4} autoFocus spellCheck={false}
      placeholder={'Name\tDescription\nAda\tDesigner\nLin\tEngineer'} value={text}
      onChange={e=>{setText(e.target.value);setIssue('')}}/>
    <div className="lc-subtitle">
      <Checkbox label="First row contains headers" checked={hasHeader} onChange={setHeader}/>
      <span>{data.length} new {data.length===1?'row':'rows'}{data.length>5?' · showing the first 5':''}</span>
    </div>
    {!!width && <div className="lc-preview">
      <table aria-label="Paste preview"><thead><tr>
        {keys.map((key,i)=><th key={i}>
          <div>{hasHeader && rows[0][i] || 'Column '+(i+1)}</div>
          <Combobox label={'Map column '+(i+1)} value={key} options={options} placeholder="Map field…"
            onChange={value=>{map({...mapped,[i]:value});setIssue('')}}/>
        </th>)}
      </tr></thead><tbody>
        {data.slice(0,5).map((row,i)=><tr key={i}>
          {keys.map((key,j)=><td key={j} data-skip={key==='skip'}>{row[j]}</td>)}
        </tr>)}
      </tbody></table>
    </div>}
    {(error||issue) && <div role="alert" className="lk-error">{error||issue}</div>}
    <div className="lc-actions">
      <Button onClick={cancel}>Cancel paste</Button>
      <Button variant="primary" disabled={!data.length || !!error || !v.group} onClick={add}>
        Add {data.length} {data.length===1?'row':'rows'}</Button>
    </div>
  </div>;
}

export function Collection({project,owner,validate,onSave,onClose}:CollectionProps) {
  const [initialProject] = useState(()=>initial(project,owner));
  const [p,setProject] = useState(initialProject);
  const [existing] = useState(()=>new Set(project.objects.map(o=>o.id)));
  const layouts = useRef(new Map<string,Column[]>());
  const all = p.views ?? [];
  const views = all.filter(v=>v.owner===owner);
  const [id,select] = useState(views[0]?.id);
  const v = views.find(view=>view.id===id) ?? views[0];
  const [error,warn] = useState('');
  const [columns,configure] = useState(false);
  const [paste,setPaste] = useState<string>();
  const [groupName,addCategory] = useState<string|undefined>(p.groups.length?undefined:'');
  const [link,linkExisting] = useState(false);
  const [removing,remove] = useState(false);
  const [discarding,discard] = useState(false);
  const [editing,setEditing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const categories = p.groups.map(g=>({id:g.id,name:ancestry(p,g.id).map(a=>a.name).join(' › '),color:g.color}));
  const references = targets(p.objects);
  const rows = v ? rowsFor(p,v) : [];
  const fields = new Map(p.fields.map(f=>[attrKey(f),f]));
  const values = new Map(p.values.map(a=>[a.owner+'/'+a.key,a.value]));
  const dirty = p!==initialProject || !!paste || !!groupName || editing;
  const name = p.objects.find(o=>o.id===owner)?.name ?? p.title;

  // Kit cells hold their text until Enter or blur. Mirror unfinished edits
  // to the root as well, so reload protection works before the first commit.
  useLayoutEffect(()=>{
    const el = root.current!;
    const observer = new MutationObserver(()=>setEditing(!!el.querySelector('[data-draft]')));
    observer.observe(el,{subtree:true,childList:true,attributes:true,attributeFilter:['data-draft']});
    return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    const dialog = root.current?.closest('dialog');
    if (!dialog || !dirty) return;
    const cancel = (event:Event)=>{
      if (event.target!==dialog) return;
      event.preventDefault();
      discard(true);
    };
    dialog.addEventListener('cancel',cancel);
    return ()=>dialog.removeEventListener('cancel',cancel);
  },[dirty]);

  function attempt(action:()=>void) {
    warn('');
    try { action() } catch (e) { warn(message(e)) }
  }
  function apply(next:Project) {
    warn('');
    setProject(next);
  }
  function update(patch:Partial<View>,next=p) {
    apply({...next,views:all.map(item=>item.id===v.id?{...v,...patch}:item)});
  }
  function changeGroup(group:string,next=p) {
    // Keep shared columns live across categories. Restore only columns that
    // were unavailable in the previous category, in their original order.
    layouts.current.set(v.id+'/'+v.group,v.columns);
    const prior = layouts.current.get(v.id+'/'+group) ?? [];
    const visible = new Set(available(p,v.group).map(f=>f.key));
    const fields = available(next,group);
    const columns = v.columns.filter(c=>fields.some(f=>f.key===c.key));
    prior.forEach((c,i)=>{if (!visible.has(c.key)) columns.splice(i,0,c)});
    update({group,columns},next);
  }
  function switchView(id:string) {
    select(id);warn('');configure(false);setPaste(undefined);linkExisting(false);
    addCategory(!id || p.groups.length?undefined:'');
  }
  function newView(copy:boolean) {
    const base = copy?v.name+' copy':'New view';
    let name=base, n=2;
    while (views.some(v=>v.name===name)) name=base+' '+n++;
    const view = copy?{...v,id:uid('view'),name}:{...fresh(owner),name};
    apply({...p,views:[...all,view]});
    switchView(view.id);
    requestAnimationFrame(()=>root.current?.querySelector<HTMLInputElement>('#lc-name')?.select());
  }
  function createGroup() {
    const name = groupName!.trim();
    const group = {name,id:uid('category'),parent:'',single:name,color:'#84c1f3'};
    const next = {...p,groups:[...p.groups,group]};
    attempt(()=>{validate(next);changeGroup(group.id,next);addCategory(undefined)});
  }
  function createField(name:string,type:string) {
    const f = newField(v.group,name,type);
    const next = {...p,fields:[...p.fields,f]};
    try { validate(next) } catch (e) { warn(message(e)); return false }
    update({columns:[...v.columns,{key:attrKey(f),label:f.name,type}]},next);
    return true;
  }
  function save(openId?:string) {
    attempt(()=>{
      const invalid = views.find(a=>!a.name.trim() || a.columns.some(c=>!c.label.trim()));
      if (invalid) {
        switchView(invalid.id);configure(true);
        throw Error('Enter a view name and a header for every column.');
      }
      onSave(p,openId);
    });
  }
  function addRow() {
    try {
      const next = addRows(p,v,[['New entity']],['name']);
      apply(next);
      return next.objects.at(-1)!.id;
    } catch (e) { warn(message(e)) }
  }
  function discardNewRow(id:string) {
    attempt(()=>{
      const next = discardRow(project,p,id);
      validate(next);
      apply(next);
      requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('.lk-grid-bar .lk-primary')?.focus());
    });
  }
  function cell(row:Entity,c:Column) {
    const f = fields.get(c.key);
    const value = f ? values.get(row.id+'/'+f.key) ?? f.initial :
      c.key==='name'||c.key==='tags'||c.key==='description' ? row[c.key] : '';
    const label = c.label+' for '+row.name;
    function edit(raw:string) {
      try { apply(editCell(p,row,c,raw)) } catch (e) { return message(e) }
    }
    const change = (value:string)=>warn(edit(value) ?? '');
    if (c.type==='checkbox') return <Checkbox label={label} hideLabel checked={value==='да'}
      onChange={flag=>change(flag?'да':'нет')}/>;
    if (c.type==='choice' && f || c.type==='reference') {
      const items = c.type==='reference' ? references : [...new Set([...choices(f!),value])].filter(Boolean).map(id=>({id,name:id}));
      return <Combobox label={label} value={value} options={[{id:'',name:'None'},...items]} onChange={change}/>;
    }
    // HTML text inputs strip line breaks. Keep authored Markdown and JSON
    // intact even when only one character of a multiline value is edited.
    const editor = c.type==='text' && /[\r\n]/.test(value) ?
      <textarea className="lk-input lc-multiline" aria-label={label} defaultValue={value} rows={2}
        onInput={e=>e.currentTarget.toggleAttribute('data-draft',e.currentTarget.value!==value)}
        onBlur={e=>{
          e.currentTarget.removeAttribute('data-draft');
          if (e.target.value!==value) change(e.target.value);
        }}
        onKeyDown={e=>{
          if (e.key==='Escape' && e.currentTarget.value!==value) {
            e.preventDefault();e.stopPropagation();e.currentTarget.value=value;
            e.currentTarget.removeAttribute('data-draft');
          }
        }}/> :
      <TextCell label={label} value={value} placeholder={c.type==='date'?'YYYY-MM-DD':'—'} commit={edit}/>;
    if (c.key!=='name') return editor;
    return <div className="lc-name">
      <Button variant="icon" title="Save and open in Wiki" aria-label={'Save and open '+row.name} disabled={busy} onClick={()=>save(row.id)}>
        <ArrowUpRight size={15}/>
      </Button>
      {editor}
      {!existing.has(row.id) && <Button variant="icon" data-discard-row={row.id} title="Discard new row"
        aria-label={'Discard row '+row.name} onClick={()=>discardNewRow(row.id)}><Trash2 size={14}/></Button>}
    </div>;
  }
  function rowActions(row:Entity) {
    const child = row.parent===owner;
    const direct = p.links.filter(l=>l.from===owner&&l.to===row.id || l.to===owner&&l.from===row.id);
    return <div className="lc-links">
      <span>Unlinking keeps the entity in the project.</span>
      {child && <Button onClick={()=>apply({...p,objects:p.objects.map(o=>o===row?{...o,parent:undefined}:o)})}>
        <Unlink size={14}/>Remove parent</Button>}
      {v.source==='related' && direct.map((l,i)=><Button key={i} onClick={()=>apply({...p,links:p.links.filter(item=>item!==l)})}>
        <Unlink size={14}/>Unlink {l.from===owner?name:row.name} → {l.verb || 'related to'} → {l.to===owner?name:row.name}
      </Button>)}
    </div>;
  }
  const gridColumns:GridColumn<Entity>[] = v?.columns.map(c=>({id:c.key,label:c.label,render:row=>cell(row,c)})) ?? [];
  // Category identifies mixed rows without changing saved columns or paste order.
  if (v && !v.group) {
    const nameIndex = gridColumns.findIndex(c=>c.id==='name');
    gridColumns.splice(nameIndex+1,0,{id:'category',label:'Category',
      render:row=><small>{p.groups.find(g=>g.id===row.group)?.name}</small>});
  }
  const sources:Option[] = [
    ...(owner?[{id:'related',name:'Related'},{id:'children',name:'Children'}]:[]),
    {id:'category',name:'Category'}
  ];
  const visible = new Set(rows);
  const candidates = v?.source==='related' ?
    p.objects.filter(o=>o.id!==owner && (!v.group || o.group===v.group) && !visible.has(o)) : [];
  const busy = paste!==undefined || groupName!==undefined;
  return <div className="lk-kit lc-root" ref={root} data-draft={dirty||undefined} onClickCapture={e=>{
    // A failed blur in the kit grid leaves a draft. Keep it reachable until
    // corrected or cancelled, even when a view switch would unmount the cell.
    const bad = root.current?.querySelector<HTMLInputElement>('.lk-grid input[aria-invalid=true]');
    const target = e.target as HTMLElement;
    if (bad && target!==bad && !target.closest('[data-close],.lk-modal') &&
        target.closest('[data-discard-row]')?.getAttribute('data-discard-row')!==bad.closest('tr')?.dataset.row) {
      e.stopPropagation();e.preventDefault();bad.focus();
    }
  }}>
    <header><Table2 size={18}/><h2 id="dialogTitle">Table views</h2><span>{name}</span>
      <Button variant="icon" aria-label="Close" data-close onClick={()=>dirty?discard(true):onClose()}><X size={18}/></Button>
    </header>
    <div className="lc-body">
      <div className="lc-views">
        {!!v && <Combobox label="Saved views" value={v.id} options={views} disabled={busy || views.length===1} onChange={switchView}/>}
        <Button disabled={busy} onClick={()=>newView(false)}><Plus size={15}/>New view</Button>
        {v && <>
          <Button disabled={busy} onClick={()=>newView(true)}><Copy size={15}/>Save as</Button>
          <Button variant="icon" aria-label="Delete view" title="Delete view" disabled={busy} onClick={()=>remove(true)}><Trash2 size={15}/></Button>
        </>}
      </div>
      {v ? <>
        <div className="lc-options">
          <label>View name<input id="lc-name" className="lk-input" value={v.name} data-initial-focus={p.groups.length?true:undefined}
            onChange={e=>update({name:e.target.value})}/></label>
          <label>Source<Combobox label="Source" options={sources} value={v.source} disabled={!owner}
            onChange={source=>update({source:source as View['source']})}/></label>
          <div><label htmlFor="lc-group">Category</label><div className="lc-inline">
            <Combobox label="Category" id="lc-group" value={v.group} disabled={!p.groups.length}
              options={[{id:'',name:'All categories'},...categories]} onChange={id=>changeGroup(id)}/>
            <Button variant="icon" title="New category" aria-label="New category" aria-expanded={groupName!==undefined}
              onClick={()=>addCategory(groupName===undefined?'':undefined)}><FolderPlus size={17}/></Button>
          </div></div>
        </div>
        {groupName!==undefined && <div className="lc-group">
          <input className="lk-input" autoFocus data-initial-focus aria-label="Category name" placeholder="Category name"
            value={groupName} onChange={e=>addCategory(e.target.value)}
            onKeyDown={e=>{if (e.key==='Enter' && groupName.trim() && !e.nativeEvent.isComposing) createGroup()}}/>
          <Button variant="secondary" disabled={!groupName.trim()} onClick={createGroup}>Create category</Button>
          <Button variant="icon" aria-label="Cancel category" onClick={()=>addCategory(undefined)}><X size={15}/></Button>
        </div>}
        <div className="lc-tools">
          <Button aria-expanded={columns} onClick={()=>configure(!columns)}><Columns3 size={15}/>Columns</Button>
          {v.source==='related' && <Button disabled={!candidates.length || busy} aria-expanded={link}
            onClick={()=>linkExisting(!link)}><Link2 size={15}/>Link existing</Button>}
          <Button variant="secondary" disabled={busy} onClick={()=>setPaste('')}><ClipboardPaste size={15}/>Paste rows</Button>
        </div>
        {columns && <ColumnSettings p={p} v={v} change={columns=>update({columns})} create={createField}/>}
        {link && v.source==='related' && !!candidates.length && <Combobox label="Link existing entity" value=""
          placeholder="Choose an entity to link…" options={targets(candidates)}
          onChange={to=>{apply({...p,links:[...p.links,{from:owner,to,verb:'related to',weight:'2'}]});linkExisting(false)}}/>}
        {!v.group && <small>Choose or create a category to add rows.</small>}
        {paste!==undefined ? <PasteRows p={p} v={v} text={paste} setText={setPaste}
          commit={next=>{validate(next);apply(next);setPaste(undefined)}} cancel={()=>setPaste(undefined)}/> :
          <div onPaste={e=>{
            const text = e.clipboardData.getData('text/plain');
            if (!(e.target instanceof HTMLInputElement) || !/[\t\r\n]/.test(text.trimEnd())) return;
            e.preventDefault();
            if (root.current?.querySelector('.lk-grid [data-draft]')) warn('Finish the cell edit before pasting rows.');
            else setPaste(text);
          }}>
            <Grid<Entity> key={[v.id,v.group,v.source].join('/')} label={rows.length===1?'row':'rows'} rows={rows} onAdd={v.group?addRow:undefined}
              rowActions={v.source!=='category'?rowActions:undefined}
              title={<strong>{v.source==='related'?'Links and children':v.source==='children'?'Children':categories.find(g=>g.id===v.group)?.name ?? 'All entities'}</strong>}
              columns={gridColumns}/>
          </div>}
      </> : <div className="lk-empty">No table views. Create a view or save to finish.</div>}
    </div>
    {error && <div role="alert" className="lk-warning">{error}</div>}
    <footer><span>{dirty?'Save applies all row and view changes.':'Changes apply when you save.'}</span>
      <Button data-close onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={busy} onClick={()=>save()}>Save</Button>
    </footer>
    {discarding && <Confirmation title="Discard table changes?" action="Discard changes" onCancel={()=>discard(false)}
      onConfirm={onClose}><p>Unsaved rows, views and category changes will be lost.</p></Confirmation>}
    {removing && <Confirmation title="Delete view?" action="Delete view" onCancel={()=>remove(false)} onConfirm={()=>{
      apply({...p,views:all.filter(a=>a.id!==v.id)});
      switchView(views.find(a=>a.id!==v.id)?.id ?? '');
      remove(false);
    }}><p>Remove “{v.name}” from the available views? Entities, attributes and relations stay in the project.</p></Confirmation>}
  </div>;
}
