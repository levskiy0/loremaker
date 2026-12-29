import { useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight, ChevronRight, CirclePlus, CornerLeftUp, FilePenLine, History, Layers3, Link2,
  Plus, SlidersHorizontal, Tags, Trash2, ImagePlus
} from 'lucide-react';
import { Button, Combobox, Field, Pager, TagInput, Weight, numberError, pageSize, pageStart, type Option } from '../kit/Controls';
import { Drawer } from '../kit/Overlays';
import { JsonEditor, jsonError } from '../kit/JsonEditor';
import { WikiForm } from './WikiForm';
import { ImagePicker, type Library, type Selection, type Shape } from './Appearance';
import './editor.css';

type Relation = { verb:string, to:string, weight:string };
type Attribute = {
  key:string, group:string, name:string, hint:string, value:string, options?:Option[],
  numeric:boolean, min:string, max:string, integer:boolean
};
type Draft = {
  name:string, group:string, parent:string, description:string, history:string, tags:string[],
  relations:Relation[], picture?:Selection
};
export type EntityDrawerProps = {
  wiki?:boolean,
  title:string, create:boolean, initial:Draft, addRelation?:boolean,
  categories:(Option & { ancestry:string[], effective?:Shape })[], targets:Option[], fields:Attribute[], library?:Library,
  onSave:(draft:Draft, values:Record<string,string>)=>void, onClose:()=>void, onCustomize:(id:string)=>void
};

// Siblings can use the same key. Inherited fields keep the scope of the defining category.
const scope = (f:Attribute)=>f.group+'/'+f.key;
const isJson=(f:Attribute)=>!f.options&&!f.numeric&&(
  f.group==='methods'&&['parameters','requestBody','responses'].includes(f.key)||
  /\bjson\b/i.test(f.name)
);
function validate(f:Attribute, value:string) {
  if (f.numeric) return numberError(value,f.min,f.max,f.integer);
  if (isJson(f)&&value!==f.value) return jsonError(value);
}

export function EntityDrawer({ title, create, initial, addRelation, categories, targets, fields,
  onSave, onCustomize, onClose, wiki, library }:EntityDrawerProps) {
  const [pictures,setPictures]=useState(false);
  const [busy,setBusy]=useState(false);
  const [draft,setDraft] = useState(initial);
  const [tagDraft,setTagDraft] = useState('');
  // A partial number ('-', '1e') has an empty DOM value. Keep it distinct from a deliberate clear.
  const [values,setValues] = useState<Record<string,string|null>>({});
  const [error,setError] = useState('');
  const [history,setHistory] = useState(false);
  const [editedName,setEditedName] = useState(false);
  const [links,setLinks] = useState(()=>initial.relations.map((l,id)=>({...l,id})));
  const nextId = useRef(links.length);
  const [fieldOffset,setFieldOffset] = useState(0);
  const focusField = useRef('');
  useLayoutEffect(()=>{
    if (focusField.current) document.getElementById(focusField.current)?.focus();
    focusField.current = '';
  },[fieldOffset]);
  const [linkOffset,setLinkOffset] = useState(addRelation ? pageStart(links.length-1) : 0);
  const category = categories.find(c=>c.id===draft.group)!;
  const active = category.ancestry.flatMap(id=>fields.filter(f=>f.group===id));
  const visibleFields = active.slice(fieldOffset,fieldOffset+pageSize);
  const value = (f:Attribute)=>values[scope(f)]===undefined ? f.value : values[scope(f)]??'';
  const issue = (f:Attribute)=>values[scope(f)]===null ? 'Enter a number.' : validate(f,value(f));
  const nameError = editedName && !draft.name.trim() ? 'Enter a name.' : '';
  const hiddenIndex = active.findIndex((f,i)=>pageStart(i)!==fieldOffset && issue(f));
  const hiddenField = active[hiddenIndex];
  const invalid = busy || !draft.name.trim() || !!hiddenField || visibleFields.some(issue);
  const warning = hiddenField ? <>
    {error && <div>{error}</div>}
    {hiddenField.name} · {issue(hiddenField)}{' '}
    <Button className="le-jump" onClick={()=>{
      focusField.current = 'attribute-'+scope(hiddenField);
      setFieldOffset(pageStart(hiddenIndex));
    }}>Go to page {Math.floor(hiddenIndex/pageSize)+1}</Button>
  </> : error;
  const current = ()=>({...draft,
    tags:tagDraft.trim()?[...draft.tags,tagDraft]:draft.tags,
    relations:links.map(({verb,to,weight})=>({verb,to,weight}))});
  function update(patch:Partial<Draft>) {
    setDraft({...draft,...patch});
    setError('');
  }
  function updateLink(id:number, patch:Partial<Relation>) {
    setLinks(links.map(l=>l.id===id?{...l,...patch}:l));
    setError('');
  }
  function customize() {
    if (JSON.stringify(current())!==JSON.stringify(initial) || fields.some(f=>issue(f) || value(f)!==f.value)) {
      setError('Save your entity changes first, then open category settings.');
      return;
    }
    onCustomize(draft.group);
  }
  function submit() {
    if (invalid) return;
    try {
      onSave(current(),Object.fromEntries(active.map(f=>[f.key,value(f).trim()])));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this entity.');
    }
  }
  const Frame=wiki?WikiForm:Drawer;
  const dirty=JSON.stringify(current())!==JSON.stringify(initial)||fields.some(f=>values[scope(f)]===null||value(f)!==f.value);
  return <Frame dirty={dirty||busy} title={title} icon={create?CirclePlus:FilePenLine} action={create?'Create':'Save'}
    disabled={invalid} error={warning} onSubmit={submit} onClose={onClose}>
    <div className="le-intro">
      <input className="le-name" name="name" aria-label="Name" placeholder="Entity name" autoComplete="off"
        required aria-invalid={!!nameError} data-initial-focus={!addRelation || undefined}
        value={draft.name} onChange={e=>{setEditedName(true);update({name:e.target.value})}}/>
      {nameError && <div className="lk-error" role="alert">{nameError}</div>}
      <textarea className="le-description" name="description" rows={2} aria-label="Description"
        placeholder="Add a description…" value={draft.description}
        onChange={e=>update({description:e.target.value})}/>
      {library&&draft.picture&&<div className="ln-disclosure">
        <Button aria-expanded={pictures} variant="secondary" disabled={busy} onClick={()=>setPictures(!pictures)}>
          <ImagePlus size={15}/>{pictures?'Hide images':create?'Choose image':'Change image'}
        </Button>
        {pictures&&<ImagePicker library={library} value={draft.picture} onBusy={setBusy}
          name={draft.name} color={category.color} shape={category.effective||'circle'}
          onChange={picture=>{setDraft(previous=>({...previous,picture}));setError('')}}/>}
      </div>}
    </div>
    <div className="le-properties">
      <Field htmlFor="entity-category" label="Category" icon={Layers3}>
        <Combobox id="entity-category" label="Category" value={draft.group} options={categories} onChange={group=>{setFieldOffset(0);update({group})}}/>
      </Field>
      <Field htmlFor="entity-parent" label="Parent" icon={CornerLeftUp}>
        <Combobox id="entity-parent" label="Parent" value={draft.parent} options={[{id:'',name:'None'},...targets]}
          onChange={parent=>update({parent})}/>
      </Field>
      <Field htmlFor="entity-tags" label="Tags" icon={Tags}>
        <TagInput id="entity-tags" value={draft.tags} onDraft={setTagDraft} onChange={tags=>update({tags})}/>
      </Field>
      <Pager label="attributes" offset={fieldOffset} total={active.length} onChange={setFieldOffset}/>
      {category.ancestry.map(id=>{
        const group = visibleFields.filter(f=>f.group===id);
        if (!group.length) return null;
        return <div key={id} className="le-attributes">
          <h3>{categories.find(c=>c.id===id)?.name}{id!==draft.group && <span>Inherited</span>}</h3>
          {group.map(f=>{
            const inputId = 'attribute-'+scope(f);
            const error = issue(f);
            const change = (text:string|null)=>{
              setValues({...values,[scope(f)]:text});
              setError('');
            };
            return <Field key={scope(f)} htmlFor={inputId} label={f.name} error={error}>
              {f.options ? <Combobox id={inputId} label={f.name} value={value(f)} options={f.options} onChange={change}/> :
                isJson(f) ? <JsonEditor id={inputId} label={f.name} value={value(f)} onChange={change} error={error}/> :
                <input id={inputId} className="lk-input" type={f.numeric?'number':'text'} placeholder={f.hint}
                  min={f.min || undefined} max={f.max || undefined} step="any"
                  aria-invalid={!!error} aria-describedby={error?inputId+"-error":undefined} aria-label={f.name} value={value(f)}
                  onInput={e=>change(e.currentTarget.validity.badInput?null:e.currentTarget.value)}/>}
            </Field>;
          })}
        </div>;
      })}
      {!wiki&&<Button className="le-customize" onClick={customize}><SlidersHorizontal size={15}/>Edit category attributes</Button>}
    </div>
    <div className="le-relations">
      <div className="le-heading">
        <Link2 size={16}/><h3>Outgoing relations</h3><span>{links.length}</span>
        <Button className="le-add" aria-label="Add relation" disabled={!targets.length} onClick={()=>{
          setLinkOffset(pageStart(links.length));
          setLinks([...links,{id:nextId.current++,verb:'',to:targets[0].id,weight:'2'}]);
          setError('');
        }}><Plus size={15}/>Add</Button>
      </div>
      {!links.length && <div className="le-empty">{targets.length?'No outgoing relations.':'Create another entity to add a relation.'}</div>}
      <Pager label="relations" offset={linkOffset} total={links.length} onChange={setLinkOffset}/>
      {links.slice(linkOffset,linkOffset+pageSize).map(({id,verb,to,weight})=>
        <div className="le-relation" role="group" aria-label="Relation" key={id}>
          <div className="le-action">
            <input className="lk-input" aria-label="Action" placeholder="Action" value={verb}
              autoFocus={id>=initial.relations.length} data-initial-focus={addRelation && id===initial.relations.length-1 || undefined}
              onChange={e=>updateLink(id,{verb:e.target.value})}/>
            <ArrowRight size={16}/>
            <Combobox label="Target" value={to} options={targets} onChange={to=>updateLink(id,{to})}/>
            <Button variant="icon" aria-label="Remove relation" title="Remove relation" onClick={()=>{
              setLinkOffset(Math.min(linkOffset,pageStart(links.length-2)));
              setLinks(links.filter(l=>l.id!==id));
              setError('');
            }}><Trash2 size={15}/></Button>
          </div>
          <div className="le-weight"><span>Weight</span>
            <Weight value={weight} onChange={weight=>updateLink(id,{weight})}/>
          </div>
        </div>)}
    </div>
    <div className="le-history">
      <Button aria-expanded={history} aria-controls="entity-history" onClick={()=>setHistory(!history)}>
        <History size={16}/>History<ChevronRight size={15}/>
      </Button>
      <textarea id="entity-history" hidden={!history} name="history" className="lk-input" aria-label="History"
        placeholder="Add history…" rows={4} value={draft.history} onChange={e=>update({history:e.target.value})}/>
    </div>
  </Frame>;
}
