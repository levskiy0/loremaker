import { useLayoutEffect, useState } from 'react';
import {
  BookOpen, Braces, ChevronRight, CirclePlus, CornerLeftUp, FolderPlus, Hash, Layers3,
  Link2, ListFilter, ListPlus, Palette, Plus, Shapes, SlidersHorizontal, ToggleLeft, Type
} from 'lucide-react';
import { Button, ColorPicker, Combobox, Field, Pager, TagInput, numberError, pageSize, pageStart, type Option } from '../kit/Controls';
import { Drawer } from '../kit/Overlays';
import { ShapePicker, type ShapeChoice, type Shape } from './Appearance';
import './editor.css';

type Category = Option & { ancestry:string[], shape:ShapeChoice, effective:Shape, inherited?:Shape };
type NewCategory = { name:string, single:string, parent:string, color:string, shape:ShapeChoice };
type ValueType = 'Number'|'Text'|'Choice'|'Reference'|'Yes / No';
type Definition = {
  name:string, description:string, kind:string, type:ValueType, initial:string, unit:string,
  min:string, max:string, options:string[], cost:string, needs:string, rank:string, ref:string
};
type Attribute = Definition & { group:string, key:string };
type Schema = { categories:Category[], fields:Attribute[], articles:Option[] };
export type SchemaDrawerProps = {
  group:string, create:boolean, training:boolean, standalone:boolean, field?:string,
  blank:Definition, types:ValueType[], kinds:string[], booleans:Option[], read:()=>Schema,
  choices:(options:string[],current:string)=>string[], onCreate:(values:NewCategory)=>string,
  onSave:(group:string,key:string|undefined,values:Definition)=>string,
  onShape:(group:string,shape:ShapeChoice)=>void,
  onClose:()=>void, onDone:()=>void, onReturn?:()=>void, message:(error:unknown)=>string
};
type Navigation = {onClose:()=>void, onBack?:()=>void, error:string, onEdit:()=>void};
type Screen = {page:'list'} | {page:'category',parent:string} | {page:'attribute',field?:Attribute};

const options = (names:string[])=>names.map(name=>({name,id:name}));
const none = {id:'',name:'None'};
const unset = {id:'',name:'Unset'};
const typeIcons = {Number:Hash,Text:Type,Choice:ListFilter,Reference:Link2,'Yes / No':ToggleLeft};

export function SchemaDrawer(props:SchemaDrawerProps) {
  const {onClose,onReturn,standalone,training,read} = props;
  const [schema,setSchema] = useState(read);
  const {fields,categories,articles} = schema;
  const [group,setGroup] = useState(props.group);
  const [screen,setScreen] = useState<Screen>(()=>{
    if (props.create) return {page:'category',parent:group};
    if (training) return {page:'attribute',field:fields.find(f=>f.group===group && f.key===props.field)};
    return {page:'list'};
  });
  const [focus,setFocus] = useState('schema-category');
  const [offset,setOffset] = useState(0);
  const [error,setError] = useState('');
  const category = categories.find(c=>c.id===group);
  const origins = category?.ancestry.slice().reverse() ?? [];
  const active = origins.flatMap(id=>fields.filter(f=>f.group===id));
  const visible = active.slice(offset,offset+pageSize);
  useLayoutEffect(()=>{
    if (screen.page==='list') document.getElementById(focus)?.focus();
  },[screen,focus]);
  function open(next:Screen,trigger:string) {
    setError('');
    setScreen(next);
    setFocus(trigger);
  }
  function showList(id:string,trigger:string,index=0) {
    setGroup(id);
    setOffset(pageStart(index));
    open({page:'list'},trigger);
  }
  function commit(save:()=>string) {
    try {
      const id = save();
      if (standalone) return props.onDone();
      const fresh = read();
      setSchema(fresh);
      if (screen.page==='category') showList(id,'addField');
      else {
        const ordered = origins.flatMap(origin=>fresh.fields.filter(f=>f.group===origin));
        showList(group,'field-'+id,ordered.findIndex(f=>f.key===id));
      }
    } catch (e) { setError(props.message(e)); }
  }
  const onBack = !standalone && category ? ()=>open({page:'list'},focus) : undefined;
  const nav = {onBack,onClose:onReturn ?? onClose,error,onEdit:()=>setError('')};
  if (screen.page==='category') return <CategoryEditor {...nav} parent={screen.parent} categories={categories}
    onCreate={values=>commit(()=>props.onCreate(values))}/>;
  if (screen.page==='attribute') {
    const field = screen.field;
    const origin = categories.find(c=>c.id===(field?.group ?? group))!;
    const dependencies = fields.filter(f=>origin.ancestry.includes(f.group) && +f.cost && f.key!==field?.key);
    return <AttributeEditor {...nav} category={origin} field={field} blank={props.blank}
      dependencies={dependencies} articles={articles} choices={props.choices} types={props.types} kinds={props.kinds} booleans={props.booleans}
      onSave={values=>commit(()=>props.onSave(origin.id,field?.key,values))}/>;
  }
  return <Drawer title="Categories and attributes" icon={Layers3} onBack={onReturn} onClose={nav.onClose} error={error}>
    <div className="le-properties ls-category">
      <Field label="Category" icon={Layers3} htmlFor="schema-category">
        <Combobox id="schema-category" initialFocus label="Category" value={group} options={categories}
          onChange={id=>showList(id,'schema-category')}/>
      </Field>
      <div className="ls-actions">
        <Button id="addRoot" onClick={()=>open({page:'category',parent:''},'addRoot')}><Plus size={15}/>Add category</Button>
        <Button id="addSub" onClick={()=>open({page:'category',parent:group},'addSub')}><FolderPlus size={15}/>Add subcategory</Button>
      </div>
    </div>
    {category&&<div className="ln-category">
      <h3><Shapes size={17}/>Node shape</h3>
      <ShapePicker value={category.shape} parent={category.inherited} onChange={shape=>{
        try{props.onShape(group,shape);setSchema(read());setError('')}
        catch(e){setError(props.message(e))}
      }}/>
      <p>{category.inherited&&!category.shape?'Inherited · '+category.inherited+'. ':''}Changes apply to this category and inheriting subcategories.</p>
    </div>}
    <div className="le-heading ls-heading">
      <SlidersHorizontal size={16}/><h3>Attributes</h3><span>{active.length}</span>
      <Button className="le-add" id="addField" onClick={()=>open({page:'attribute'},'addField')}>
        <Plus size={15}/>Add attribute
      </Button>
    </div>
    {!active.length && <div className="le-empty">No attributes yet.</div>}
    <Pager offset={offset} total={active.length} label="attributes" onChange={setOffset}/>
    {origins.map(id=>{
      const rows = visible.filter(f=>f.group===id);
      if (!rows.length) return null;
      const origin = categories.find(c=>c.id===id)!;
      return <div key={id} className="ls-group">
        <h3><span className="lk-swatch" style={{backgroundColor:origin.color}}/>
          {id!==group && 'Inherited from '}{origin.name}
        </h3>
        {rows.map(f=>{
          const Icon = typeIcons[f.type];
          return <Button id={'field-'+f.key} key={f.key} className="ls-field" aria-label={'Edit '+f.name}
            onClick={()=>open({page:'attribute',field:f},'field-'+f.key)}>
            <Icon size={16}/><span>{f.name}</span><small>{f.type}</small><ChevronRight size={15}/>
          </Button>;
        })}
      </div>;
    })}
  </Drawer>;
}

type CategoryProps = Navigation & {parent:string, categories:Category[], onCreate:(values:NewCategory)=>void};
function CategoryEditor({parent:initial,categories,onCreate,onEdit,...nav}:CategoryProps) {
  const [name,setName] = useState('');
  const [single,setSingle] = useState('');
  const [parent,setParent] = useState(initial);
  const [shape,setShape] = useState<ShapeChoice>('');
  const [custom,setCustom] = useState<string>();
  const color = custom ?? categories.find(c=>c.id===parent)?.color ?? '#84c1f3';
  const valid = /^#[0-9a-f]{6}$/i.test(color);
  const invalid = !name.trim() || !single.trim() || !valid;
  return <Drawer {...nav} title={parent?'Add subcategory':'Create category'} icon={FolderPlus} action="Create"
    disabled={invalid} onSubmit={()=>!invalid && onCreate({name:name.trim(),single:single.trim(),color,parent,shape})}>
    <div className="le-intro">
      <input className="le-name" name="name" aria-label="Name" placeholder="Category name" required autoFocus
        data-initial-focus autoComplete="off" value={name} onChange={event=>{onEdit();setName(event.target.value)}}/>
    </div>
    <div className="le-properties">
      <Field label="Singular name" icon={Type} htmlFor="single">
        <input id="single" className="lk-input" name="single" placeholder="One item" required autoComplete="off"
          value={single} onChange={event=>{onEdit();setSingle(event.target.value)}}/>
      </Field>
      <Field label="Parent" icon={CornerLeftUp} htmlFor="category-parent">
        <Combobox id="category-parent" label="Parent" options={[none,...categories]} value={parent}
          disabled={!categories.length} onChange={value=>{onEdit();setParent(value)}}/>
      </Field>
    </div>
    <div className="ls-color">
      <Field label="Color" icon={Palette} htmlFor="category-color" error={valid?undefined:'Enter a hex color such as #84c1f3.'}>
        <ColorPicker id="category-color" value={color} onChange={value=>{onEdit();setCustom(value)}}/>
      </Field>
    </div>
    <div className="ln-category">
      <h3><Shapes size={17}/>Node shape</h3>
      <ShapePicker value={shape} parent={categories.find(c=>c.id===parent)?.effective} onChange={setShape}/>
    </div>
  </Drawer>;
}

type AttributeProps = Navigation & Pick<SchemaDrawerProps,'types'|'kinds'|'booleans'|'blank'|'choices'> & {
  category:Category, field?:Attribute, dependencies:Attribute[], articles:Option[], onSave:(draft:Definition)=>void
};
function AttributeEditor({category,field,types,kinds,booleans,articles,blank,dependencies,onSave,onEdit,choices:choiceValues,...nav}:AttributeProps) {
  const [draft,setDraft] = useState<Definition>(()=>({...field ?? blank,rank:field?.rank || '1'}));
  const [custom,setCustom] = useState(!kinds.includes(draft.kind));
  const [defaults,setDefaults] = useState<Partial<Record<ValueType,string>>>({});
  const [badInputs,setBadInputs] = useState<Record<string,boolean>>({});
  function update(values:Partial<Definition>) {
    onEdit();
    setDraft(current=>({...current,...values}));
  }
  const numeric = draft.type==='Number';
  const choices = draft.type==='Choice';
  const suggestions = choices ? options(choiceValues(draft.options,draft.initial)) : draft.type==='Yes / No' ? booleans :
    draft.type==='Reference' ? articles : undefined;
  const upgrades = +draft.cost>0;
  const required = dependencies.find(f=>f.key===draft.needs);
  const issues = {
    initial:numberError(draft.initial,draft.min,draft.max,upgrades) ??
      (upgrades && !draft.initial?'Set a starting rank for upgrades.':undefined),
    cost:numberError(draft.cost,'0','',true),
    max:numberError(draft.max,upgrades?'1':draft.min,'',upgrades) ??
      (upgrades && !draft.max?'Set a maximum rank for upgrades.':undefined),
    min:numberError(draft.min,'',draft.max,false),
    rank:required && (numberError(draft.rank,'1',required.max,true) ?? (!draft.rank?'Enter a required rank.':undefined))
  };
  const invalid = !draft.name.trim() || (choices && !draft.options.length)
    || (custom && !draft.kind.trim() && field?.kind!=='')
    || (numeric && (Object.values(issues).some(Boolean) || Object.entries(badInputs).some(([key,bad])=>bad && (key!=='rank'||required))));
  function number(key:keyof typeof issues,label:string,placeholder:string) {
    const id = 'schema-'+key;
    const error = badInputs[key]?'Enter a number.':issues[key];
    return <Field label={label} htmlFor={id} error={error}>
      <input id={id} className="lk-input" type="number" step="any" placeholder={placeholder} value={draft[key]}
        aria-invalid={!!error} aria-describedby={error?id+'-error':undefined}
        onInput={event=>{
          const input = event.currentTarget;
          setBadInputs({...badInputs,[key]:input.validity.badInput});
          update({[key]:input.value});
        }}/>
    </Field>;
  }
  return <Drawer {...nav} title={field?'Edit attribute':'New attribute'} icon={CirclePlus} action="Save"
    disabled={invalid} onSubmit={()=>!invalid && onSave({...draft,name:draft.name.trim(),description:draft.description.trim(),
      kind:draft.kind.trim(),initial:draft.initial.trim(),unit:draft.unit.trim()})}>
    <div className="le-intro">
      <div className="ls-path"><span className="lk-swatch" style={{backgroundColor:category.color}}/>
        {category.name} and its subcategories
      </div>
      <input className="le-name" name="name" aria-label="Name" placeholder="Attribute name" required autoFocus
        data-initial-focus autoComplete="off" value={draft.name} onChange={event=>update({name:event.target.value})}/>
      <textarea className="le-description" aria-label="Description" placeholder="Add a description…" rows={2}
        value={draft.description} onChange={event=>update({description:event.target.value})}/>
    </div>
    <div className="le-properties">
      <Field label="Value type" icon={Shapes} htmlFor="schema-type">
        <Combobox id="schema-type" label="Value type" value={draft.type} options={options(types)}
          onChange={value=>{
            const type = value as ValueType;
            if (type===draft.type) return;
            setDefaults({...defaults,[draft.type]:draft.initial});
            setBadInputs({});
            update({type,initial:defaults[type] ?? ''});
          }}/>
      </Field>
      <Field label="Kind" icon={Braces} htmlFor="schema-kind">
        <Combobox id="schema-kind" label="Kind" value={custom?'Custom':draft.kind} options={options([...kinds,'Custom'])}
          onChange={kind=>{
            setCustom(kind==='Custom');
            update({kind:kind==='Custom'?(custom?draft.kind:''):kind});
          }}/>
      </Field>
      {custom && <Field label="Custom kind" htmlFor="custom-kind">
        <input id="custom-kind" className="lk-input" placeholder="Kind name" value={draft.kind}
          onChange={e=>update({kind:e.target.value})}/>
      </Field>}
      <Field label="Wiki article" icon={BookOpen} htmlFor="schema-ref">
        <Combobox id="schema-ref" label="Wiki article" value={draft.ref} options={[none,...articles]}
          onChange={ref=>update({ref})}/>
      </Field>
    </div>
    <div className="le-properties ls-values">
      {choices && <Field label="Options" htmlFor="schema-options" icon={ListPlus}>
        <TagInput id="schema-options" label="Options" item="option" value={draft.options}
          onChange={options=>update({options,initial:choiceValues(options,draft.initial).includes(draft.initial)?draft.initial:''})}/>
      </Field>}
      {numeric ? number('initial','Default','Unset') : <Field label="Default" htmlFor="schema-initial">
        {suggestions ? <Combobox label="Default" id="schema-initial" value={draft.initial} options={[unset,...suggestions]}
          onChange={initial=>update({initial})}/> :
          <input className="lk-input" id="schema-initial" placeholder="Unset" value={draft.initial}
            onChange={e=>update({initial:e.target.value})}/>}
      </Field>}
      {numeric && <>
        <Field label="Unit" htmlFor="schema-unit">
          <input className="lk-input" id="schema-unit" placeholder="Optional" value={draft.unit}
            onChange={e=>update({unit:e.target.value})}/>
        </Field>
        {number('min','Minimum','No minimum')}
        {number('max','Maximum','No maximum')}
      </>}
    </div>
    {numeric && <div className="le-properties ls-values">
      {number('cost','Upgrade cost','No upgrades')}
      {(upgrades || draft.needs) && <>
        <Field label="Requires" htmlFor="schema-needs">
          <Combobox id="schema-needs" label="Requires" options={[none,...dependencies.map(f=>({id:f.key,name:f.name}))]}
            value={draft.needs} onChange={needs=>update({needs})}/>
        </Field>
        {draft.needs && number('rank','Required rank','1')}
      </>}
    </div>}
  </Drawer>;
}
