import {useEffect, useRef, useState} from 'react';
import {ArrowLeft, Boxes, BookOpen, Check, Command, FolderOpen, FolderPlus, Network, Pencil, Search, X} from 'lucide-react';
import logo from '../brand/LORE.png';
import {Button, Field} from './kit/Controls';
import {Dialog, Drawer, Toast} from './kit/Overlays';
import {Feedback} from './kit/Collection';
import {Schema} from './schema/Schema';
import {Catalog} from './kit/Catalog';
import {readDocument,type SessionClient,type Manifest,type Page,type Summary} from './host';

type Editor={kind:'project'|'category'|'schema',base:string,project:string,name:string};
type Action={id:string,name:string,run:()=>void};
function Commands({actions,close}:{actions:Action[],close:()=>void}) {
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState<string|undefined>(actions[0]?.id);
  const filter=(text:string)=>actions.filter(item=>item.name.toLowerCase().includes(text.toLowerCase().trim()));
  const matches=filter(query);
  const index=matches.findIndex(item=>item.id===selected);
  const active=matches[index];
  // Losing a grant can remove the highlighted action while Enter is down.
  // Require an intentional new selection before dispatching a different one.
  useEffect(()=>{if(!active)setSelected(undefined)},[active]);
  function choose(action:Action|undefined){if(action){close();action.run();}}
  return <Dialog open title="Commands" onOpenChange={close}>
    <input data-initial-focus className="lk-input" type="search" aria-label="Find commands" placeholder="Find commands"
      value={query} onChange={event=>{setQuery(event.target.value);setSelected(filter(event.target.value)[0]?.id)}}
      aria-controls="commands" aria-activedescendant={active?'command-'+active.id:undefined}
      onKeyDown={event=>{
        if (!matches.length||event.nativeEvent.isComposing) return;
        if (event.key==='Enter') choose(active);
        else if (event.key==='ArrowDown') setSelected(matches[(index+1)%matches.length].id);
        else if (event.key==='ArrowUp') setSelected(matches[index<=0?matches.length-1:index-1].id);
        else return;
        event.preventDefault();
      }}/>
    <div id="commands" role="listbox" aria-label="Commands" className="ls-commands">
      {matches.map(item=><Button key={item.id} id={'command-'+item.id} role="option" aria-selected={selected===item.id}
        onClick={()=>choose(item)}>{item.name}</Button>)}
    </div>
    {!matches.length&&<p role="status">No matching commands</p>}
  </Dialog>;
}

function ProjectEditor({client,editor,close,saved,editable}:{client:SessionClient,editor:Editor,editable:boolean,
  close:()=>void,saved:(name:string)=>void}) {
  const [name,setName]=useState(editor.name);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const writable=useRef(editable);
  writable.current=editable;
  const dirty=name.trim()!==editor.name;
  const form=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    form.current?.select();
    const off=client.desktop?.onCommand(key=>{
      if(key==='saveFile') form.current?.form?.requestSubmit();
    });
    return ()=>off?.();
  },[client]);
  useEffect(()=>{
    client.desktop?.dirty(dirty);
    function warn(event:BeforeUnloadEvent) {
      if(dirty&&!client.desktop){event.preventDefault();event.returnValue=true;}
    }
    window.addEventListener('beforeunload',warn);
    return ()=>{window.removeEventListener('beforeunload',warn);client.desktop?.dirty(false)};
  },[client,dirty]);
  async function submit(){
    if(busy||!name.trim()||!dirty||!writable.current)return;
    setBusy(true);
    setError('');
    try {
      // Always use the revision observed when opening the form. A newer
      // manifest can refresh the workspace, never this unsaved draft.
      const {project,base}=editor;
      const doc=await readDocument(client,{project,id:project},base);
      const review=await client.preview([{op:'put',doc:{...doc,name:name.trim()}}],base);
      if(review.counts.blocking||review.counts.review) throw Error('REVIEW_REQUIRED');
      if(!writable.current)throw Error('ACCESS_DENIED');
      await client.commit(review.reviewId);
      saved(name.trim());
    } catch(error) {
      setError(/STALE_BASE|CONFLICT|INDEX_PENDING|UNREVIEWED_PATCH/.test(String(error))?
        'The project changed. Your draft is still here. Copy it and reopen the form to review the latest version.':
        'The project could not be saved. Check the name and your access, then try again.');
      setBusy(false);
    }
  }
  return <Drawer open title="Rename project" icon={Pencil}
    action={busy?'Saving…':'Save'} disabled={!editable||busy||!dirty||!name.trim()}
    error={!busy&&!editable?'Saving is paused. Check project access and wait for the latest revision.':error}
    onOpenChange={()=>{if(!busy)close()}} onSubmit={submit} dirty={dirty}>
    <Field label="Project name" htmlFor="record-name">
      <input data-initial-focus ref={form} id="record-name" className="lk-input" value={name}
        onChange={event=>setName(event.target.value)} readOnly={busy} required/>
    </Field>
  </Drawer>;
}

function Inspector({item,close}:{item:Summary,close:()=>void}) {
  return <aside className="ls-inspector" aria-label="Inspector">
    <Button aria-label="Close inspector" variant="icon" onClick={close}><X size={17}/></Button>
    <h2>{item.name??item.ref.id}</h2>
    {item.category&&<p>Category · {item.category}</p>}
    {item.tags?.length?<p>{item.tags.join(' · ')}</p>:null}
  </aside>;
}

export function ProjectShell({client}:{client:SessionClient}){
  const [manifest,setManifest]=useState<Manifest>();
  const [records,setRecords]=useState<Page & {truncated?:boolean}>();
  const [view,setView]=useState('Graph');
  const [selected,setSelected]=useState<string>();
  const [search,setSearch]=useState('');
  const [cursor,setCursor]=useState<string|null>(null);
  const [error,setError]=useState('');
  const [version,reload]=useState(0);
  const [editor,setEditor]=useState<Editor>();
  const [commands,setCommands]=useState(false);
  const [catalog,setCatalog]=useState(false);
  const [notice,setNotice]=useState('');
  const {desktop}=client;
  const name=manifest?.title??'Project';
  const editable=!!manifest?.complete && !manifest.stale && manifest.editable===true && !error;
  const trigger=useRef<HTMLButtonElement>(null);
  const item=records?.items.find(item=>item.ref.id===selected);
  useEffect(()=>{document.title=(catalog?'UI kit':name)+' · LORE'},[catalog,name]);
  useEffect(()=>{
    let generation=0;
    const controller=new AbortController();
    async function refresh(retry=false){
      const current=++generation;
      try {
        const next=await client.query({type:'manifest',retry},controller.signal,'manifest');
        if(current!==generation)return;
        setManifest(next);
        setError('');
      } catch(error) {
        if(current===generation&&!String(error).includes('ABORTED')){
          setManifest(undefined);
          setRecords(undefined);
          setError('Project unavailable. Reopen it from LORE.');
        }
      }
    }
    const off=client.subscribe(event=>{
      if(event.state==='offline'||event.state==='forbidden') {
        generation++;
        setRecords(undefined);
        setManifest(undefined);
        setError('Connection unavailable. Reopen the project or retry.');
      } else {
        if(!event.complete||event.stale)setManifest(previous=>previous&&{...previous,editable:false,stale:true});
        void refresh();
      }
    });
    void refresh(version>0);
    return ()=>{generation++;off();controller.abort()};
  },[client,version]);
  useEffect(()=>{setCursor(null)},[manifest?.revision]);
  useEffect(()=>{
    if(!manifest?.revision)return;
    const controller=new AbortController();
    const query=search?{type:'search',text:search,cursor} as const:{type:'page',cursor} as const;
    client.query(query,controller.signal,'records').then(page=>{
      if(controller.signal.aborted||page.revision!==manifest.revision)return;
      setRecords(page);
      setSelected(current=>page.items.some(row=>row.ref.id===current)?current:undefined);
    },error=>{
      if(controller.signal.aborted||/ABORTED|INDEX_PENDING/.test(String(error)))return;
      if(cursor&&String(error).includes('CURSOR_EXPIRED'))setCursor(null);
      else setError('Could not load entities. Check your search and try again.');
    });
    return ()=>controller.abort();
  },[client,manifest,cursor,search]);
  function edit(kind:Editor['kind']){
    if(editable&&manifest.revision)setEditor({kind,project:manifest.project,base:manifest.revision,name:kind==='project'?name:''});
  }
  async function launch(action:()=>Promise<unknown>) {
    try{await action()}
    catch{setNotice('Could not open the project. Choose a valid LORE folder containing project.md.')}
  }
  const actions:Action[]=[
    ...(editable?[{id:'category',name:'Create category',run:()=>edit('category')},{id:'rename',name:'Rename project',run:()=>edit('project')},{id:'schema',name:'Schema',run:()=>edit('schema')}]:[]),
    ...(desktop?[{id:'open',name:'Open project',run:()=>launch(desktop.open)},{id:'browser',name:'Open in browser',run:()=>launch(desktop.browser)},
      {id:'home',name:'Home',run:()=>launch(desktop.home)}]:[]),
    {id:'kit',name:'UI kit',run:()=>setCatalog(true)}
  ];
  useEffect(()=>{
    function key(event:KeyboardEvent){
      if(event.defaultPrevented||editor||catalog||commands||document.querySelector('dialog[open]'))return;
      if((event.ctrlKey||event.metaKey)&&event.code==='KeyK') {
        event.preventDefault();
        trigger.current?.focus();
        setCommands(true);
      } else if(event.key==='Escape')setSelected(undefined);
    }
    window.addEventListener('keydown',key);
    const off=desktop?.onCommand(id=>{
      if(!desktop||editor||commands||document.querySelector('dialog[open]'))return;
      if(id==='goHome')void launch(desktop.home);
      if(id==='openFile')void launch(desktop.open);
      if(id==='openBrowser')void launch(desktop.browser);
    });
    return ()=>{off?.();window.removeEventListener('keydown',key)};
  },[desktop,editor,commands,catalog]);
  if(catalog)return <Catalog logo={logo} back={()=>{setCatalog(false);requestAnimationFrame(()=>trigger.current?.focus())}}/>;
  const create=editable&&<Button variant="primary" onClick={()=>edit('category')}><FolderPlus size={17}/>Create category</Button>;
  const open=desktop&&<Button variant="secondary" onClick={()=>launch(desktop.open)}><FolderOpen size={17}/>Open project</Button>;
  const failed=error||manifest?.state==='degraded'||manifest?.state==='cancelled';
  return <main className="lk-kit ls-shell" data-view={view}>
    <header className="ls-toolbar">
      <div className="ls-dock">
        {desktop&&<Button variant="icon" aria-label="Home" title="Home" onClick={()=>launch(desktop.home)}><ArrowLeft size={17}/></Button>}
        <img src={logo} alt="LORE"/>
        <Button className="ls-name" aria-label="Rename project" title={name} onClick={()=>edit('project')} disabled={!editable}>
          <span>{name}</span>{editable&&<Pencil size={13}/>}
        </Button>
        <div className="ls-modes" role="group" aria-label="Project view">
          <Button aria-pressed={view==='Graph'} onClick={()=>setView('Graph')}><Network size={15}/>Graph</Button>
          <Button aria-pressed={view==='Wiki'} onClick={()=>setView('Wiki')}><BookOpen size={15}/>Wiki</Button>
        </div>
      </div>
      <div className="ls-tools">
        {(!!records?.items.length||search)&&<label className="ls-search">
          <Search size={16}/><input type="search" aria-label="Search entities" placeholder="Search entities" value={search}
            onChange={event=>{setSearch(event.target.value);setCursor(null);setError('')}}/>
        </label>}
        {editable&&<Button aria-label="Schema" title="Schema" onClick={()=>edit('schema')}><Boxes size={16}/><span>Schema</span></Button>}
        <Button variant="icon" aria-label="Commands" title="Commands (⌘ K / Ctrl K)" ref={trigger}
          onClick={()=>setCommands(true)}><Command size={17}/></Button>
      </div>
    </header>
    {search&&records&&!records.next&&(records.truncated||!records.complete)&&
      <div className="lk-status" role="status">Partial results. Narrow your search to see more matches.</div>}
    {manifest?.stale&&<Feedback state="Stale">Checking for changes. Editing is paused.</Feedback>}
    {failed?<div className="ls-empty">
      <Feedback state="Error">{error||'Index unavailable. Check project files and retry.'}</Feedback>
      <Button variant="secondary" onClick={()=>reload(n=>n+1)}>Retry</Button>
    </div>:!records?<div className="ls-empty"><Feedback state="Loading">Opening project…</Feedback></div>:
    !records.items.length && !records.next?<div className="ls-empty">
      <div className="ls-symbol">{search?<Search size={32}/>:<Network size={35}/>}</div>
      <h1>{search?'No matching entities':'No entities yet'}</h1>
      <p>{search?'Try another name or clear the search.':editable?'Group related entities in a category.':'There are no visible entities in this project.'}</p>
      <div className="ls-actions">{search?<Button variant="secondary" onClick={()=>setSearch('')}>Clear search</Button>:<>{create}{open}</>}</div>
    </div>:<section className="ls-records" aria-label="Entities">
      <div className="ls-actions">{create}{open}
        {cursor&&<Button onClick={()=>setCursor(null)}>First page</Button>}
        {records.next&&<Button onClick={()=>setCursor(records.next)}>Next page</Button>}
      </div>
      <div className="ls-items">{records.items.map(row=>
        <Button key={row.ref.id} variant="secondary" aria-pressed={row.ref.id===selected}
          onClick={()=>setSelected(row.ref.id)}>{row.name??row.ref.id}</Button>)}</div>
      {item&&<Inspector item={item} close={()=>setSelected(undefined)}/>}
    </section>}
    {commands&&<Commands actions={actions} close={()=>setCommands(false)}/>}
    {editor&&(editor.kind==='project'?
      <ProjectEditor client={client} editor={editor} editable={editable} close={()=>setEditor(undefined)}
        saved={()=>{setEditor(undefined);setNotice('Project renamed')}}/>:
      <Schema client={client} project={editor.project} base={editor.base} create={editor.kind==='category'}
        editable={editable} close={()=>setEditor(undefined)}
        saved={notice=>{setEditor(undefined);setNotice(notice)}}/>)}
    {notice&&<Toast onDismiss={()=>setNotice('')}><Check size={15}/>{notice}</Toast>}
  </main>;
}
