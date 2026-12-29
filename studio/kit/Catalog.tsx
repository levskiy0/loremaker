import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUpRight, Braces, CheckSquare, CircleDot, Database, Hash, House, Menu, PanelRight,
  PanelRightOpen, RotateCcw, Search, Shapes, Table2, TextCursorInput, ToggleRight, X
} from 'lucide-react';
import { Button } from './Controls';
import { Checkbox, NumberInput, RadioGroup, Switch } from './Inputs';
import { ColumnGrid, type Column } from './ColumnGrid';
import { Examples, patterns } from './Examples';
import './catalog.css';

const examples = [
  {name:'Entity editor',icon:PanelRightOpen,href:'?kit=entity'},
  {name:'Inspector',icon:PanelRight,href:'?kit=inspector'},
  {name:'Booking API',icon:Braces,href:'?kit=api'},
  {name:'Appearance',icon:Shapes,href:'?kit=appearance'}
];
const sections = [
  {id:'table',name:'Editable table',icon:Table2,keywords:'database orders grid rows columns sql key reference'},
  {id:'numbers',name:'Number inputs',icon:Hash,keywords:'integer decimal float stepper'},
  {id:'text',name:'Text fields',icon:TextCursorInput,keywords:'textarea multiline disabled'},
  {id:'radios',name:'Radio group',icon:CircleDot,keywords:'selection single'},
  {id:'checkboxes',name:'Checkboxes',icon:CheckSquare,keywords:'mixed indeterminate permissions'},
  {id:'switches',name:'Switches',icon:ToggleRight,keywords:'toggle notifications'},
  ...patterns
];
const targets = [{id:'users-id',name:'users.id'},{id:'accounts-id',name:'accounts.id'},{id:'products-id',name:'products.id'}];
const orders:Column[] = [
  {id:'id',name:'id',sqlType:'uuid',key:'PK',nullable:false,defaultValue:'uuid()',target:''},
  {id:'user',name:'user_id',sqlType:'uuid',key:'FK',nullable:false,defaultValue:'',target:'users-id'},
  {id:'status',name:'status',sqlType:'text',key:'',nullable:false,defaultValue:"'pending'",target:''},
  {id:'total',name:'total',sqlType:'decimal',key:'',nullable:false,defaultValue:'0.00',target:''},
  {id:'notes',name:'notes',sqlType:'text',key:'',nullable:true,defaultValue:'',target:''},
  {id:'created',name:'created_at',sqlType:'timestamp',key:'',nullable:true,defaultValue:'now()',target:''}
];

export function useNarrow() {
  const [narrow,setNarrow] = useState(()=>matchMedia('(max-width: 950px)').matches);
  useEffect(()=>{
    const query = matchMedia('(max-width: 950px)');
    const update = ()=>setNarrow(query.matches);
    query.addEventListener('change',update);
    return ()=>query.removeEventListener('change',update);
  },[]);
  return narrow;
}

function TableExample({compact}:{compact:boolean}) {
  const [current,setCurrent] = useState({rows:orders,selected:[] as string[]});
  const [history,setHistory] = useState<typeof current[]>([]);
  const {rows,selected} = current;
  function apply(next:Column[],ids=selected) {
    setHistory(previous=>[...previous.slice(-49),current]);
    setCurrent({rows:next,selected:ids});
  }
  return <section id="table" className="lc-table" tabIndex={-1}>
    <h2><Table2 size={19}/>Editable table</h2>
    <ColumnGrid {...current} compact={compact} targets={targets} title={<strong><Database size={16}/>orders</strong>}
      onSelect={selected=>setCurrent({...current,selected})}
      onEdit={(id,patch)=>apply(rows.map(row=>row.id===id?{...row,...patch}:row))}
      onRemove={ids=>apply(rows.filter(row=>!ids.includes(row.id)),[])}
      onAdd={()=>{
        let name = 'new_column';
        for (let i=2;rows.some(row=>row.name.trim().toLowerCase()===name);i++) name='new_column_'+i;
        const id = crypto.randomUUID();
        apply([...rows,{id,name,sqlType:'text',key:'',nullable:true,defaultValue:'',target:''}]);
        return id;
      }}
      onUndo={()=>{
        setCurrent(history[history.length-1]);
        setHistory(history.slice(0,-1));
      }} canUndo={!!history.length}/>
    <div className="lc-hints">
      <span>Edit any cell</span><kbd>Enter</kbd>Apply<kbd>Tab</kbd>Next<kbd>Esc</kbd>Cancel
    </div>
  </section>;
}

function Fields() {
  const [integer,setInteger] = useState('24');
  const [decimal,setDecimal] = useState('3.75');
  return <div className="lc-fields">
    <section id="numbers" tabIndex={-1}>
      <h2><Hash size={19}/>Number inputs</h2>
      <div className="lc-pair">
        <div><label htmlFor="lc-integer">Integer</label>
          <NumberInput id="lc-integer" label="Integer" mode="integer" value={integer} min="0" max="100" onChange={setInteger}/>
          <small>0 to 100 · Step 1</small>
        </div>
        <div><label htmlFor="lc-decimal">Decimal</label>
          <NumberInput id="lc-decimal" label="Decimal" mode="decimal" value={decimal} min="-10" max="10" onChange={setDecimal}/>
          <small>−10 to 10 · Step 0.1</small>
        </div>
      </div>
    </section>
    <section id="text" tabIndex={-1}>
      <h2><TextCursorInput size={19}/>Text fields</h2>
      <div className="lc-pair">
        <div><label htmlFor="lc-text">Text</label><input className="lk-input" id="lc-text" defaultValue="Order history"/></div>
        <div><label htmlFor="lc-disabled">Disabled</label><input className="lk-input" id="lc-disabled" disabled defaultValue="System field"/></div>
      </div>
      <label htmlFor="lc-area">Multiline</label>
      <textarea className="lk-input" id="lc-area" rows={3} defaultValue="Includes pending orders and completed purchases."/>
    </section>
  </div>;
}

const permissions = ['Read','Write','Delete'];
function Choices() {
  const [access,setAccess] = useState('team');
  const [enabled,setEnabled] = useState(['Read','Write']);
  const [alerts,setAlerts] = useState(true);
  const [summary,setSummary] = useState(false);
  return <div className="lc-choices">
    <section id="radios" tabIndex={-1}>
      <h2><CircleDot size={19}/>Radio group</h2>
      <RadioGroup label="Visibility" value={access} onChange={setAccess}
        options={[{id:'team',name:'Team'},{id:'public',name:'Public'},{id:'private',name:'Private'}]}/>
    </section>
    <section id="checkboxes" tabIndex={-1}>
      <h2><CheckSquare size={19}/>Checkboxes</h2>
      <div role="group" aria-label="Permissions">
        <Checkbox label="All permissions" checked={enabled.length===permissions.length}
          mixed={!!enabled.length && enabled.length<permissions.length} onChange={all=>setEnabled(all?permissions:[])}/>
        <div className="lc-options">{permissions.map(name=><Checkbox key={name} label={name} checked={enabled.includes(name)}
          onChange={checked=>setEnabled(checked?[...enabled,name]:enabled.filter(item=>item!==name))}/>)}</div>
      </div>
    </section>
    <section id="switches" tabIndex={-1}>
      <h2><ToggleRight size={19}/>Switches</h2>
      <div className="lc-options">
        <Switch label="Notifications" checked={alerts} onChange={setAlerts}/>
        <Switch label="Daily summary" checked={summary} onChange={setSummary}/>
      </div>
    </section>
  </div>;
}

// Storybook renders the same controls without the host navigation or project links.
export function CatalogExamples({compact}:{compact:boolean}) {
  return <>
    <TableExample compact={compact}/>
    <div className="lc-columns"><Fields/><Choices/></div>
    <Examples/>
  </>;
}

export function Catalog({back,logo}:{back?:()=>void,logo?:string}={}) {
  const narrow = useNarrow();
  const [open,setOpen] = useState(false);
  const [search,setSearch] = useState('');
  const [destination,setDestination] = useState<{id:string}>();
  const active = destination?.id ?? sections[0].id;
  const [version,setVersion] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const firstMatch = useRef<HTMLAnchorElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const rail = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const word = search.trim().toLowerCase();
  const matches = sections.filter(item=>(item.name+' '+item.keywords).toLowerCase().includes(word));
  const demos = back?[]:examples.filter(item=>item.name.toLowerCase().includes(word));
  function jump(id:string) {
    setSearch('');
    setOpen(false);
    setDestination({id});
  }
  useLayoutEffect(()=>{
    if (!destination) return;
    // Wait for the narrow menu to release its inert content, then focus once.
    const target = document.getElementById(destination.id);
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'start'});
  },[destination]);
  useLayoutEffect(()=>{
    if (open && narrow) {
      input.current?.focus();
      input.current?.select();
    }
  },[open,narrow]);
  useLayoutEffect(()=>{
    if (!search && (!narrow || open)) {
      rail.current?.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
    }
  },[open,narrow,active,search]);
  useEffect(()=>{
    function shortcut(event:KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='k') {
        event.preventDefault();
        if (narrow && !open) setOpen(true);
        else input.current?.select();
      }
    }
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[narrow,open]);
  useEffect(()=>{
    function hash() {
      const id = location.hash.slice(1) || sections[0].id;
      if (sections.some(item=>item.id===id)) jump(id);
    }
    if (location.hash) hash();
    window.addEventListener('hashchange',hash);
    return ()=>window.removeEventListener('hashchange',hash);
  },[]);
  function close() {
    setOpen(false);
    requestAnimationFrame(()=>menu.current?.focus());
  }
  const visible = narrow && open;
  return <div className="lk-kit lc">
    {visible && <div className="lc-scrim" onClick={close}/>}
    <aside className="lc-rail" hidden={narrow && !visible} onKeyDown={event=>{
      if (event.key==='Escape') {
        if (search) setSearch('');
        else if (visible) close();
      }
    }}>
      <div className="lc-brand">
        <img src={logo??"../brand/LORE.png"} alt="LORE"/><span>UI kit</span>
        {visible && <Button variant="icon" aria-label="Close menu" onClick={close}><X size={18}/></Button>}
      </div>
      <div className="lc-search">
        <Search size={16}/>
        <input type="search" aria-label="Find components" placeholder="Find components" ref={input}
          value={search} onChange={event=>setSearch(event.target.value)}
          onKeyDown={event=>{
            if (event.key==='Enter' && !event.nativeEvent.isComposing) {
              if (matches[0]) firstMatch.current?.click();
              else if (demos[0]) location.assign(demos[0].href);
            }
          }}/>
        {search?<Button variant="icon" aria-label="Clear search" onClick={()=>{setSearch('');input.current?.focus()}}>
          <X size={15}/></Button>:<kbd>{navigator.platform.includes('Mac')?'⌘ K':'Ctrl K'}</kbd>}
      </div>
      <nav ref={rail} aria-label="Catalog">
        {!!matches.length && <h3>Components</h3>}
        {matches.map(({id,name,icon:Icon},i)=><a href={'#'+id} key={id} ref={i===0?firstMatch:undefined}
          aria-current={active===id?'location':undefined}
          onClick={event=>{
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            event.preventDefault();
            if (!back && location.hash!=='#'+id) history.pushState(null,'','#'+id);
            jump(id);
          }}><Icon size={17}/>{name}</a>)}
        {!!demos.length && <h3>Examples</h3>}
        {demos.map(({href,name,icon:Icon})=><a key={href} href={href}>
          <Icon size={17}/>{name}<ArrowUpRight size={14}/>
        </a>)}
        {!matches.length && !demos.length && <p role="status">No matches</p>}
      </nav>
      <a href="./" className="lc-home" onClick={back?event=>{event.preventDefault();back()}:undefined}>
        <House size={17}/>{back?'Back to project':'Home'}
      </a>
    </aside>
    <div className="lc-main" role="main" inert={visible} ref={content}>
      <div className="lc-content">
        <div className="lc-head">
          {narrow && <Button variant="icon" ref={menu} aria-label="Menu" onClick={()=>setOpen(true)}><Menu size={20}/></Button>}
          <h1>Component catalog</h1>
          <span>In memory</span>
          <Button variant="secondary" aria-label="Reset examples" title="Reset examples" onClick={()=>{
            setVersion(version+1);
            setSearch('');
            content.current?.scrollTo(0,0);
            setDestination(undefined);
            history.replaceState(null,'',location.pathname+location.search);
          }}><RotateCcw size={15}/>{!narrow && 'Reset examples'}</Button>
        </div>
        <div key={version}>
          <CatalogExamples compact={narrow}/>
        </div>
      </div>
    </div>
  </div>;
}
