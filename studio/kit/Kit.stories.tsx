import { useState } from 'react';
import { ViewEditor, type GraphSettings } from '../views/ViewEditor';
import type { Meta } from '@storybook/react-vite';
import { FileText } from 'lucide-react';
import { CatalogExamples, useNarrow } from './Catalog';
import { Button, Combobox, DateInput, Field, MultiSelect, TagInput } from './Controls';
import { EdgeEditor, Feedback, GraphLegend } from './Collection';
import { Switch } from './Inputs';
import { JsonEditor, jsonError } from './JsonEditor';
import { Dialog, Drawer, Menu } from './Overlays';
import { Cap, Identity, Property } from '../entities/Presentation';
import { DraftWarning } from '../entities/Inspector';
import { CategoryEditor } from '../schema/CategoryEditor';
import { RelationEditor } from '../schema/RelationEditor';
import { TypeBuilder } from '../schema/TypeBuilder';
import { SchemaReview } from '../schema/SchemaReview';
import { SchemaContext, useSchema } from '../schema/controls';
import type { Definition } from '../schema/model';

export default {
  title:'LORE/Kit',
  parameters:{layout:'fullscreen'},
  decorators:[Story=><main className="lk-kit lk-story"><Story/></main>]
} satisfies Meta;

const categories = [
  {id:'service',name:'Services',color:'#84c1f3'},
  {id:'storage',name:'Storage',color:'#70cabb'},
  {id:'team',name:'Teams',color:'#bea6f7'}
];
const targets = [
  {id:'api',name:'Orders API',category:'service'},
  {id:'db',name:'Orders Database',category:'storage'},
  {id:'owner',name:'Sales',category:'team'}
];

export function Default() {
  const [open,setOpen] = useState(false);
  const [category,setCategory] = useState('service');
  const [visible,setVisible] = useState(['team']);
  return <>
    <Button variant="primary" onClick={()=>setOpen(true)}>Choose categories</Button>
    <Dialog title="Choose categories" open={open} onOpenChange={setOpen}>
      <Field htmlFor="category" label="Category">
        <Combobox initialFocus id="category" label="Category" options={categories} value={category} onChange={setCategory}/>
      </Field>
      <Field htmlFor="visible" label="Also show">
        <MultiSelect id="visible" label="Also show" options={categories} value={visible} onChange={setVisible}/>
      </Field>
    </Dialog>
  </>;
}

export function Active() {
  const [open,setOpen] = useState(true);
  const [name,setName] = useState('Orders API');
  const [menu,setMenu] = useState(false);
  return <>
    <Button variant="primary" onClick={()=>setOpen(true)}>Edit record</Button>
    <Drawer icon={FileText} open={open} onOpenChange={setOpen} title="Edit record">
      <Field htmlFor="name" label="Name">
        <input data-initial-focus className="lk-input" id="name" value={name} onChange={e=>setName(e.target.value)}/>
      </Field>
      <Menu label="Use template" open={menu} onOpenChange={setMenu}
        commands={[{name:'Services',items:targets.map(item=>({name:item.name,run:()=>setName(item.name)}))}]}/>
    </Drawer>
  </>;
}

export function Disabled() {
  return <Field htmlFor="category" label="Category">
    <Combobox id="category" label="Category" disabled value="storage" options={categories} onChange={()=>{}}/>
  </Field>;
}

export function InitiallyOpen() {
  const [layer,setLayer] = useState<'dialog'|'drawer'>();
  const [expanded,setExpanded] = useState(false);
  const [category,setCategory] = useState('service');
  const [template,setTemplate] = useState('None');
  function show(which:'dialog'|'drawer') {
    setExpanded(true);
    setLayer(which);
  }
  function close() { setLayer(undefined) }
  return <>
    <Button variant="primary" onClick={()=>show('dialog')}>Pick category</Button>
    <Button onClick={()=>show('drawer')}>Edit template</Button>
    <Dialog title="Choose a category" open={layer==='dialog'} onOpenChange={close}>
      <Combobox label="Category" options={categories} value={category} onChange={setCategory}
        open={expanded} onOpenChange={setExpanded}/>
    </Dialog>
    <Drawer icon={FileText} title="Edit template" open={layer==='drawer'} onOpenChange={close}>
      <Menu label="Use template" open={expanded} onOpenChange={setExpanded}
        commands={[{name:'Services',items:targets.map(item=>({name:item.name,run:()=>setTemplate(item.name)}))}]}/>
      <p>Current template · {template}</p>
    </Drawer>
  </>;
}

export function Invalid() {
  const [date,setDate] = useState('');
  return <DateInput label="Review date" value={date} onChange={setDate}
    required error={date?undefined:'Choose a review date.'}/>;
}

export function ReducedMotion() {
  const [checked,setChecked] = useState(false);
  return <div className="lk-kit" data-motion="reduce">
    <Switch label="Show linked records" checked={checked} onChange={setChecked}/>
  </div>;
}

export function Relations() {
  const [edge,setEdge] = useState({type:'uses',target:'api',weight:'2'});
  return <EdgeEditor types={[{id:'uses',name:'Depends on'},{id:'owner',name:'Owned by'}]}
    targets={targets} value={edge} onChange={setEdge}/>;
}

export function Legend() {
  const [visible,setVisible] = useState(categories.map(item=>item.id));
  return <>
    <GraphLegend options={categories} value={visible} onChange={setVisible}/>
    <ul aria-label="Visible records">
      {targets.filter(item=>visible.includes(item.category)).map(item=><li key={item.id}>{item.name}</li>)}
    </ul>
  </>;
}

export function StructuredData() {
  const [source,setSource] = useState('{"name":"Orders API","revision":2}');
  const error = jsonError(source);
  return <Field htmlFor="schema" label="Properties" error={error}>
    <JsonEditor id="schema" label="Properties" value={source} onChange={setSource} error={error}/>
  </Field>;
}

export function Catalog() {
  const compact = useNarrow();
  return <div className="lc lk-story-catalog"><CatalogExamples compact={compact}/></div>;
}

export const Empty = ()=><Feedback state="Empty">No records match this filter.</Feedback>;
export const Loading = ()=><Feedback state="Loading" progressLabel="Loading records">Reading records…</Feedback>;
export const Offline = ()=><Feedback state="Offline">Only local documents are available.</Feedback>;
export const Stale = ()=><Feedback state="Stale">A newer revision is available.</Feedback>;
export const Forbidden = ()=><Feedback state="Forbidden">You need permission to open this folder.</Feedback>;
export const ErrorState = ()=><Feedback state="Error">The document format is invalid.</Feedback>;

function DefinitionExample({initial}:{initial:Definition}){
  const [draft,setDraft]=useState(initial);
  const [open,setOpen]=useState(true);
  const [staged,setStaged]=useState<Definition[]>([]);
  const context=useSchema();
  const props={onCancel:()=>setOpen(false),onSave:(doc:Definition)=>{setDraft(doc);setOpen(false)}};
  return <SchemaContext.Provider value={{...context,staged,stage:doc=>setStaged(previous=>[...previous,doc])}}>
    <Button variant="secondary" onClick={()=>setOpen(true)}>Edit {draft.name}</Button>
    {open&&(draft.kind==='type'?<TypeBuilder draft={draft} {...props}/>:
      draft.kind==='relation'?<RelationEditor draft={draft} {...props}/>:<CategoryEditor category={draft} {...props}/>)}
  </SchemaContext.Provider>;
}
export function CompositeType(){
  return <DefinitionExample initial={{lore:2,kind:'type',id:'type-money',name:'Money',type:'composite',body:'',
    display:'{amount} {currency}',attributes:[
      {key:'amount',name:'Amount',type:'decimal',precision:2},
      {key:'currency',name:'Currency',type:'enum',options:['USD','EUR','GBP']}
    ]}}/>;
}
export function CategoryFields(){
  return <DefinitionExample initial={{lore:2,kind:'category',id:'weapons',name:'Weapons',body:'',
    attributes:[{key:'damage',name:'Damage',type:'integer',default:10}]}}/>;
}
export function RelationFields(){
  return <DefinitionExample initial={{lore:2,kind:'relation',id:'supplies',name:'Supplies',body:'',
    inverse:'Supplied by',weight:3,attributes:[{key:'quantity',name:'Quantity',type:'integer',min:1}]}}/>;
}
export function DefinitionReview(){
  const [open,setOpen]=useState(true);
  const ref={project:'workshop',id:'sword'};
  return <>
    <Button onClick={()=>setOpen(true)}>Review changes</Button>
    {open&&<SchemaReview summary="Weapons" diff={{reviewId:'example',base:'example',counts:{affected:1,blocking:0,review:1},
      touchedPaths:['categories/weapons/category.md'],blocking:[],preview:[ref],
      review:[{code:'NEEDS_REVIEW',ref,path:'damage',file:'categories/swords/objects/sword.md'}]}}
      onCancel={()=>setOpen(false)} onConfirm={()=>setOpen(false)}/>}
  </>;
}

export function TagPicker(){
  const [value,set]=useState(['auction','active']);
  return <Field label="Tags" htmlFor="story-tags"><TagInput id="story-tags" value={value} onChange={set}/></Field>;
}

export function Inspector(){
  const [action,set]=useState('');
  return <aside className="lk-kit lk-drawer li-inspector la-inspector">
    <Cap category="Swords"/>
    <div className="lk-body">
      <Identity name="Excalibur" category="Swords" editable description="A gift from the lake."
        refId="excalibur" save={async()=>set('Saved')} picture={false} togglePicture={()=>set('Change image')} showWiki={()=>set('Open in Wiki')}
        locate={()=>set('Locate in graph')} copy={()=>set('Copy link')}/>
      <Property origin="Weapons" file="categories/weapons/category.md" field={{key:'damage',name:'Damage',type:'integer'}}
        value={{explicit:true,state:'valid',value:150}} types={{}}/>
      {action&&<p role="status">{action}</p>}
    </div>
  </aside>;
}

export function EntityErrors(){
  const [reload,setReload]=useState(false);
  return <section className="lk-kit lk-drawer li-inspector la-inspector">
    <Cap category="Edit swords"/>
    {reload?<p role="status">Reload requested</p>:<DraftWarning reload={()=>setReload(true)}/>}
    <div className="lk-body">
      <Property origin="Weapons" file="categories/weapons/category.md" field={{key:'damage',name:'Damage',type:'composite'}}
        value={{explicit:true,state:'needs_review',raw:150}} types={{}}/>
      <Property origin="Swords" file="categories/swords/category.md" field={{key:'maker',name:'Maker',type:'text'}}
        value={{explicit:false,state:'missing_required'}} types={{}}/>
    </div>
  </section>;
}

function AppearanceExample({renderer}:{renderer:string}){
  const item={ref:{project:'demo',id:'entry'},category:'tools',name:'Field notebook'};
  const placement={id:'one',ref:item.ref};
  const [graph,setGraph]=useState<GraphSettings>({view:{mode:'graph',layout:'manual'},placements:[{...placement,renderer}]});
  const [open,setOpen]=useState(true);
  return <>
    <Button onClick={()=>setOpen(true)}>Graph appearance</Button>
    {open&&<ViewEditor item={item} graph={graph} count={0}
      placement={graph.placements[0]??placement}
      onClose={()=>setOpen(false)} onSave={async value=>setGraph(value)}/>}
  </>;
}
export const UnavailableRenderer=()=><AppearanceExample renderer="uninstalled"/>;
export const EmptyFrame=()=><AppearanceExample renderer="frame"/>;
