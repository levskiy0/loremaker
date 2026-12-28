import { useEffect, useRef, useState } from 'react';
import {
  Archive, ArrowDownAZ, ArrowUpAZ, BadgeCheck, BellRing, CalendarDays, CircleAlert, FileText,
  FolderTree, Inbox, Link2, ListChecks, LockKeyhole, MousePointerClick, PanelsTopLeft,
  PanelRightOpen, Plus, RotateCcw, Tags, Timer, WifiOff
} from 'lucide-react';
import { Button, ColorPicker, Combobox, Field, Pager, TagInput, Weight, type Option } from './Controls';
import { AffixedInput, RadioGroup } from './Inputs';
import { Confirmation, Drawer, Modal } from './Overlays';
import { Breadcrumb, InfoPopover, SplitButton, Tabs, Toast, TooltipButton, Tree, type Branch } from './Patterns';

export const patterns = [
  {id:'lc-variants',component:Variants,name:'Field variants',icon:CalendarDays,keywords:'input date time range slider prefix suffix required invalid validation error readonly read-only read only'},
  {id:'lc-pickers',component:Pickers,name:'Pickers & tags',icon:Tags,keywords:'search searchable multiselect multiple choice multi-select select clear combobox chips color colour palette presets hex weight'},
  {id:'lc-buttons',component:Actions,name:'Buttons & menus',icon:MousePointerClick,keywords:'actions grouped icon split primary secondary ghost segmented disabled toolbar tooltip dropdown submenu nested'},
  {id:'lc-navigation',component:Navigation,name:'Navigation',icon:FolderTree,keywords:'tabs tree folders breadcrumb paging pager pagination links'},
  {id:'lc-overlays',component:Overlays,name:'Overlays',icon:PanelsTopLeft,keywords:'popover modal dialog confirmation confirm cancel drawer sheet'},
  {id:'lc-feedback',component:Feedback,name:'Feedback',icon:BellRing,keywords:'toast notification status inline alert badge progress loading skeleton empty offline error stale forbidden'}
];

function Variants() {
  const [name,setName] = useState('orders');
  const [date,setDate] = useState('2027-01-12');
  const [time,setTime] = useState('09:30');
  const [priority,setPriority] = useState('60');
  const error = !name.trim()?'File name is required.':/[\\/]/.test(name)?'Use a file name without slashes.':undefined;
  return <>
    <div className="lc-variant-fields">
      <div>
        <label htmlFor="lc-file">File name <span>Required</span></label>
        <AffixedInput id="lc-file" prefix="docs/" suffix=".md" required value={name} aria-label="File name"
          onChange={e=>setName(e.target.value)} aria-invalid={!!error} aria-describedby={error?'lc-file-error':undefined}/>
        {error && <div id="lc-file-error" role="alert" className="lk-error">{error}</div>}
      </div>
      <div>
        <label htmlFor="lc-record">Record ID</label>
        <input className="lk-input" id="lc-record" value="DOC-042" readOnly/>
      </div>
      <div>
        <label htmlFor="lc-date">Review date</label>
        <input className="lk-input" id="lc-date" type="date" value={date} onChange={e=>setDate(e.target.value)}/>
      </div>
      <div>
        <label htmlFor="lc-time">Review time</label>
        <input className="lk-input" id="lc-time" type="time" value={time} onChange={e=>setTime(e.target.value)}/>
      </div>
    </div>
    <div className="lc-slider">
      <label htmlFor="lc-priority">Priority</label>
      <input type="range" id="lc-priority" value={priority} onChange={e=>setPriority(e.target.value)}/>
    </div>
    <output className="lc-summary"><FileText size={15}/>
      {error?'Incomplete':name+'.md'} · {date || 'No date'} {time} · {priority}%
    </output>
  </>;
}

const reviewers = [
  {id:'mira',name:'Mira Jones'}, {id:'dan',name:'Dan Ortiz'}, {id:'eli',name:'Eli Park'},
  {id:'jo',name:'Jo Chen'}, {id:'kai',name:'Kai Reed'}
];
function Pickers() {
  const [selected,setSelected] = useState(['mira']);
  const [tags,setTags] = useState(['orders','monthly']);
  const [color,setColor] = useState('#70cabb');
  const [weight,setWeight] = useState('3');
  return <>
    <Field label="Reviewers" htmlFor="lc-reviewers">
      <Combobox id="lc-reviewers" label="Reviewers" multiple options={reviewers} value={selected} onChange={setSelected}/>
    </Field>
    <Field label="Tags" htmlFor="lc-tags">
      <TagInput id="lc-tags" value={tags} onChange={setTags}/>
    </Field>
    <Field label="Color" htmlFor="lc-color" error={/^#[0-9a-f]{6}$/i.test(color)?undefined:'Enter a six-digit hex color.'}>
      <ColorPicker id="lc-color" value={color} onChange={setColor}/>
    </Field>
    <Field label="Weight"><Weight value={weight} onChange={setWeight}/></Field>
  </>;
}

const layouts = [{id:'list',name:'List'},{id:'grid',name:'Grid'}];
function Actions() {
  const [layout,setLayout] = useState('list');
  const [notes,setNotes] = useState([{id:'billing',name:'Billing'},{id:'orders',name:'Orders'}]);
  function add(name:string) {
    const id = crypto.randomUUID();
    setNotes([{id,name},...notes]);
  }
  function sort(direction:number) {
    setNotes([...notes].sort((a,b)=>direction*a.name.localeCompare(b.name)));
  }
  return <>
    <div className="lc-toolbar">
      <SplitButton disabled={notes.length>=50} label="Note menu" action={<><Plus size={16}/>Add note</>} onClick={()=>add('Untitled')}
        commands={[
          {name:'From template',items:[
            {name:'Checklist',run:()=>add('Checklist')},{name:'Release notes',run:()=>add('Release notes')}
          ]},
          {name:'Meeting notes',run:()=>add('Meeting notes')}
        ]}/>
      <div className="lk-group" role="group" aria-label="Sort notes">
        <TooltipButton label="Sort ascending" onClick={()=>sort(1)}><ArrowDownAZ size={16}/></TooltipButton>
        <TooltipButton label="Sort descending" onClick={()=>sort(-1)}><ArrowUpAZ size={16}/></TooltipButton>
      </div>
      <RadioGroup segmented label="Note layout" options={layouts} value={layout} onChange={setLayout}/>
    </div>
    <ul className="lc-notes" data-layout={layout} aria-label="Notes">
      {notes.map(note=><li key={note.id}><FileText size={15}/>{note.name}</li>)}
    </ul>
    <div className="lc-toolbar">
      <span role="status">{notes.length} {notes.length===1?'note':'notes'}{notes.length>=50 && ' · Limit reached'}</span>
      <Button disabled={!notes.length} onClick={()=>setNotes([])}>Clear notes</Button>
    </div>
  </>;
}

const workspace = {id:'root',name:'Workspace'};
const reports = {id:'reports',name:'Reports'};
const monthly = {id:'monthly',name:'Monthly'};
const archive = {id:'archive',name:'Archive'};
const folders:Branch[] = [{...workspace,children:[{...reports,children:[monthly]},archive]}];
const docs:Record<string,{path:Option[],files:string[],links:string[]}> = {
  root:{path:[workspace],files:['Billing','Orders','Customers','Stock levels'],links:['Order API','Account model']},
  reports:{path:[workspace,reports],files:['Returns','Revenue'],links:['Analytics']},
  monthly:{path:[workspace,reports,monthly],files:['January','February','March','April'],links:['Calendar']},
  archive:{path:[workspace,archive],files:['Previous year'],links:['Retention policy']}
};
const tabs = [{id:'files',name:'Files'},{id:'links',name:'Links'}];

function Navigation() {
  const [folder,setFolder] = useState(workspace.id);
  const [expanded,setExpanded] = useState([workspace.id]);
  const [tab,setTab] = useState('files');
  const [offset,setOffset] = useState(0);
  const current = docs[folder];
  const files = tab==='files';
  const records = files?current.files:current.links;
  const Icon = files?FileText:Link2;
  function select(id:string) {
    setFolder(id);
    setOffset(0);
  }
  return <div className="lc-browser">
    <Breadcrumb path={current.path} onChange={select}/>
    <div className="lc-pane">
      <Tree label="Folders" items={folders} value={folder} onChange={select} expanded={expanded} onExpand={setExpanded}/>
      <div>
        <Tabs label="Contents" tabs={tabs} value={tab} onChange={id=>{setTab(id);setOffset(0)}}>
          <ul className="lc-files">{records.slice(offset,offset+2).map(name=><li key={name}><Icon size={15}/>{name}</li>)}</ul>
          <Pager label="documents" offset={offset} size={2} total={records.length} onChange={setOffset}/>
        </Tabs>
      </div>
    </div>
  </div>;
}

const stages = [{id:'draft',name:'Draft'},{id:'review',name:'In review'},{id:'approved',name:'Approved'}];
function Overlays() {
  const [saved,setSaved] = useState({title:'Release plan',stage:'review'});
  const [draft,setDraft] = useState<typeof saved>();
  const [confirm,setConfirm] = useState(false);
  const [archived,setArchived] = useState(false);
  const stage = archived?'Archived':stages.find(item=>item.id===saved.stage)!.name;
  function close() { setDraft(undefined) }
  return <div className="lc-document">
    <div className="lc-doc-title"><FileText size={17}/><strong>{saved.title}</strong><span className="lk-badge">{stage}</span></div>
    <div className="lc-toolbar">
      <Button variant="secondary" disabled={archived} onClick={()=>setDraft(saved)}>
        <PanelRightOpen size={15}/>Open drawer
      </Button>
      <InfoPopover label="Details">
        <strong>{saved.title}</strong>
        <div>Stage · {stage}</div>
      </InfoPopover>
      <Button onClick={()=>archived?setArchived(false):setConfirm(true)}>
        {archived?<RotateCcw size={15}/>:<Archive size={15}/>}{archived?'Restore':'Archive'}
      </Button>
    </div>
    {draft && <Modal sheet label="Edit document" onClose={close}>
      <Drawer title="Edit document" icon={FileText} action="Save" disabled={!draft.title.trim()} onClose={close}
        onSubmit={()=>{setSaved({...draft,title:draft.title.trim()});close()}}>
        <Field label="Title" htmlFor="lc-title">
          <input id="lc-title" data-initial-focus className="lk-input" required value={draft.title}
            onChange={e=>setDraft({...draft,title:e.target.value})}/>
        </Field>
        <Field label="Stage" htmlFor="lc-stage">
          <Combobox id="lc-stage" label="Stage" options={stages} value={draft.stage}
            onChange={stage=>setDraft({...draft,stage})}/>
        </Field>
      </Drawer>
    </Modal>}
    {confirm && <Confirmation title="Archive document?" action="Confirm archive"
      onCancel={()=>setConfirm(false)} onConfirm={()=>{setArchived(true);setConfirm(false)}}>
      <p>“{saved.title}” will become read-only until you restore it.</p>
    </Confirmation>}
  </div>;
}

const previews = {
  Ready:{icon:BadgeCheck,text:'All three documents are available.'},
  Loading:{icon:ListChecks,text:'Previewing a three-second load.'},
  Empty:{icon:Inbox,text:'No documents match this filter.'},
  Offline:{icon:WifiOff,text:'Only local documents are available.'},
  Stale:{icon:Timer,text:'This snapshot has an older revision.'},
  Forbidden:{icon:LockKeyhole,text:'You need permission to view this folder.'},
  Error:{icon:CircleAlert,text:'The document has an invalid format.'}
};
type State = keyof typeof previews;
const states = Object.keys(previews).map(id=>({id,name:id}));

function Feedback() {
  const [state,setState] = useState<State>('Ready');
  const [progress,setProgress] = useState(0);
  const [toast,setToast] = useState<State>();
  const trigger = useRef<HTMLButtonElement>(null);
  const {icon:Icon,text} = previews[state];
  const loading = state==='Loading';
  useEffect(()=>{
    if (!loading) return;
    const start = performance.now();
    const timer = window.setInterval(()=>{
      const elapsed = performance.now()-start;
      if (elapsed>=3000) setState('Ready');
      else setProgress(Math.floor(elapsed/30));
    },100);
    return ()=>clearInterval(timer);
  },[loading]);
  return <>
    <div className="lc-toolbar">
      <Combobox label="Preview state" options={states} value={state}
        onChange={value=>{setProgress(0);setState(value as State)}}/>
      <Button variant="secondary" ref={trigger} onClick={()=>setToast(state)}><BellRing size={15}/>Show toast</Button>
    </div>
    <div className="lk-status" data-state={state} role={state==='Error' || state==='Forbidden'?'alert':'status'}>
      <Icon size={17}/><span><strong>{state}</strong> · {text}</span>
    </div>
    {loading && <div className="lk-loading">
      <progress aria-label="Loading preview" value={progress} max={100}/>
      <div className="lk-skeleton" aria-hidden="true"/>
    </div>}
    {toast && <Toast onDismiss={()=>{setToast(undefined);trigger.current?.focus()}}>
      <strong>{toast}</strong> · {previews[toast].text}
    </Toast>}
  </>;
}

export function Examples() {
  return <div className="lc-columns lc-patterns">
    {patterns.map(({id,name,icon:Icon,component:Component})=><section id={id} key={id} tabIndex={-1}>
      <h2><Icon size={19}/>{name}</h2>
      <Component/>
    </section>)}
  </div>;
}
