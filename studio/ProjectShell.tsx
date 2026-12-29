import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {ArrowLeft, Boxes, Layers, BookOpen, Check, Command, FolderOpen, FolderPlus, FolderSymlink, Network, Pencil, Search, Table2, Plus, ChevronLeft} from 'lucide-react';
import logo from '../brand/LORE.png';
import {Button, Field} from './kit/Controls';
import {Dialog, Drawer, ModalStack, Toast, Menu} from './kit/Overlays';
import {Feedback} from './kit/Collection';
import {SchemaContext} from './schema/controls';
import {Inspector} from './entities/Inspector';
import {WorkspaceContext} from './entities/data';
import {useEditing} from './entities/useEditing';
import {entity} from './entities/Drafts';
import {CohortEditor} from './views/CohortEditor';
import {GraphProvider} from './views/ViewEditor';
import {Neighborhood} from './views/Neighborhood';
import {Table} from './entities/Table';
import {Wiki} from './entities/Wiki';
import {Schema} from './schema/Schema';
import {Catalog} from './kit/Catalog';
import {Workspace} from './Workspace';
import {readDocument,type Ref,type SessionClient,type Manifest,type Page} from './host';

type Editor={kind:'project'|'category'|'schema'|'cohort',base:string,project:string,name:string,paused?:boolean};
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
  // Revocation can unmount this editor while a preview is still in flight.
  useLayoutEffect(()=>{
    writable.current=editable;
    return ()=>{writable.current=false};
  },[editable]);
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

export function ProjectShell({client}:{client:SessionClient}){
  const [manifest,setManifest]=useState<Manifest>();
  const [disconnected,setDisconnected]=useState(false);
  const [records,setRecords]=useState<Page>();
  const [results,showResults]=useState(false);
  const [matches,setMatches]=useState<Page & {truncated?:boolean}>();
  const [search,setSearch]=useState('');
  const [cursor,setCursor]=useState<string|null>(null);
  const [resultCursor,setResultCursor]=useState<string|null>(null);
  const [error,setError]=useState('');
  const [version,reload]=useState(0);
  const [editor,setEditor]=useState<Editor>();
  const [commands,setCommands]=useState(false);
  const [linked,showWorkspace]=useState<{target?:Ref}>();
  const [catalog,setCatalog]=useState(false);
  const [notice,setNotice]=useState('');
  const {desktop}=client;
  const name=manifest?.title??'Project';
  const editable=!!manifest?.complete && !manifest.stale && manifest.editable===true && !error;
  const trigger=useRef<HTMLButtonElement>(null);
  const [readerVersion,invalidateReader]=useState(0);
  const board=useEditing(client,manifest,editable,setNotice,records?.revision);
  const {view,selection}=board;
  const openSearch=(text:string)=>{setSearch(text);setResultCursor(null);setMatches(undefined);showResults(!!text)};
  const items=records?.items??[];
  const visible=board.removal&&records?.revision===board.removal.base?
    items.filter(item=>item.ref.id!==board.removal?.id):items;
  const workspace={...board,openWorkspace:(target?:Ref)=>showWorkspace({target}),refreshWorkspace:()=>invalidateReader(n=>n+1),client,readerVersion,createCategory:()=>edit('category'),records:visible,search:openSearch,notice:setNotice};
  useEffect(()=>{document.title=(catalog?'UI kit':name)+' · LORE'},[catalog,name]);
  useEffect(()=>{
    let generation=0;
    const controller=new AbortController();
    function unavailable(revoked:boolean){
      setDisconnected(!revoked);
      setManifest(undefined);
      setRecords(undefined);
      setMatches(undefined);
      setNotice('');
      setSearch('');
      setCommands(false);
      showWorkspace(undefined);
      setEditor(draft=>draft&&!revoked?{...draft,paused:true}:undefined);
      setError(revoked?'Project access denied. Reopen it from LORE.':'Connection unavailable. Reopen the project or retry.');
    }
    async function refresh(retry=false){
      const current=++generation;
      try {
        const next=await client.query({type:'manifest',retry},controller.signal,'manifest');
        if(current!==generation)return;
        // A reconnect must confirm both the project and current grant.
        // An index rebuild alone neither grants nor revokes editor access.
        if(next.complete&&!next.stale){
          setDisconnected(false);
          setEditor(draft=>draft?.project===next.project&&next.editable===true?
            (draft.paused?{...draft,paused:false}:draft):undefined);
        }
        // Reader grants can narrow even at the same project revision. Each
        // confirmed read-only manifest invalidates the previous projection.
        if(next.complete&&!next.editable&&!next.stale){
          invalidateReader(n=>n+1);
          setRecords(undefined);
          setMatches(undefined);
          setNotice('');
        }
        setManifest(next);
        setError('');
      } catch(error) {
        if(current===generation&&!String(error).includes('ABORTED')){
          unavailable(/ACCESS_DENIED|FORBIDDEN|CLOSED/.test(String(error)));
        }
      }
    }
    const off=client.subscribe(event=>{
      if(event.workspaceChanged){invalidateReader(n=>n+1);return}
      if(event.state==='offline'||event.state==='forbidden') {
        generation++;
        unavailable(event.state==='forbidden');
      } else {
        if(!event.complete||event.stale)setManifest(previous=>previous&&{...previous,editable:false,stale:true});
        void refresh();
      }
    });
    void refresh(version>0);
    return ()=>{generation++;off();controller.abort()};
  },[client,version]);
  useEffect(()=>{setCursor(null);setResultCursor(null)},[manifest?.revision]);
  useEffect(()=>{
    if(!manifest?.revision)return;
    const controller=new AbortController();
    const query={type:'page',cursor} as const;
    client.query(query,controller.signal,'records').then(page=>{
      if(controller.signal.aborted||page.revision!==manifest.revision)return;
      setRecords(page);
    },error=>{
      if(controller.signal.aborted||/ABORTED|INDEX_PENDING/.test(String(error)))return;
      if(cursor&&String(error).includes('CURSOR_EXPIRED'))setCursor(null);
      else setError('Could not load entities. Check your search and try again.');
    });
    return ()=>controller.abort();
  },[client,manifest,cursor]);
  useEffect(()=>{
    setMatches(undefined);
    if(!manifest?.revision||!search)return;
    const abort=new AbortController();
    client.query({type:'search',text:search,cursor:resultCursor},abort.signal,'search').then(page=>{
      if(!abort.signal.aborted&&page.revision===manifest.revision)setMatches(page);
    },()=>{if(!abort.signal.aborted)setNotice('Search is unavailable. Try a shorter query.')});
    return ()=>abort.abort();
  },[manifest,client,search,resultCursor]);
  useEffect(()=>{
    if(!notice)return;
    const timeout=setTimeout(()=>setNotice(''),4500);
    return ()=>clearTimeout(timeout);
  },[notice]);
  function edit(kind:Editor['kind']){
    if(editable&&manifest.revision)setEditor({kind,project:manifest.project,base:manifest.revision,name:kind==='project'?name:''});
  }
  async function createEntity(){
    if(!editable||!manifest?.revision)return;
    if(records?.items.length){board.create();return}
    try{
      const categories=await client.query({type:'definitions',kind:'category',limit:1},undefined,'create');
      if(categories.revision!==manifest.revision)throw Error('STALE_BASE');
      if(categories.items.length)board.create();else edit('category');
    }catch{setNotice('Unable to load categories. Check the latest revision.')}
  }
  async function launch(action:()=>Promise<unknown>) {
    try{await action()}
    catch{setNotice('Could not open the project. Choose a valid LORE folder containing project.md.')}
  }
  const tableDrafts=[...board.rowDrafts.values()].filter(d=>d.config||d.cell||d.paste);
  const draftCommands=[
    ...board.drafts.all.map((draft,i)=>({name:(entity(draft).name||'New entity')+' · '+(i+1),run:()=>board.onSelect(draft.ref.id)})),
    ...tableDrafts.map((draft,i)=>({name:'Table · '+(draft.config?.view.name||draft.owner||'Entities')+' · '+(i+1),
      run:()=>{
        if(draft.owner&&!draft.config)board.chooseView(draft.owner,draft.viewId??'');
        board.onSelect(draft.owner,draft.owner?'Wiki':'Table');
      }}))
  ];
  const actions:Action[]=[
    ...(editable?[{id:'category',name:'Create category',run:()=>edit('category')},{id:'rename',name:'Rename project',run:()=>edit('project')},{id:'schema',name:'Schema',run:()=>edit('schema')}]:[]),
    ...(desktop?[{id:'open',name:'Open project',run:()=>launch(desktop.open)},{id:'browser',name:'Open in browser',run:()=>launch(desktop.browser)},
      {id:'home',name:'Home',run:()=>launch(desktop.home)}]:[]),
    ...(editable?[{id:'entity',name:'Create entity',run:createEntity},{id:'cohort',name:'Cohorts',run:()=>edit('cohort')}]:[]),
    {id:'workspace',name:'Workspace',run:()=>showWorkspace({})},
    {id:'kit',name:'UI kit',run:()=>setCatalog(true)}
  ];
  useEffect(()=>{
    function key(event:KeyboardEvent){
      if(event.defaultPrevented||editor||catalog||commands||document.querySelector('dialog[open]:not(.lj-large)'))return;
      if(document.querySelector('.lj-large[open]')&&event.code!=='KeyS')return;
      if((event.ctrlKey||event.metaKey)&&event.code==='KeyK') {
        event.preventDefault();
        trigger.current?.focus();
        setCommands(true);
      }else if(event.altKey&&event.key==='ArrowLeft'){
        event.preventDefault();board.back();
      }else if((event.ctrlKey||event.metaKey)&&event.code==='KeyS'&&board.current){
        event.preventDefault();board.save();
      }else if(event.key==='Escape'&&!document.querySelector('.lk-menu')){
        if(results)showResults(false);else if(selection)board.onSelect();
      }
    }
    window.addEventListener('keydown',key);
    const off=desktop?.onCommand(id=>{
      if(!desktop||editor||commands||catalog||document.querySelector('dialog[open]:not(.lj-large)'))return;
      if(id==='saveFile'&&board.current)board.save();
      if(id==='goHome')void launch(desktop.home);
      if(id==='openFile')void launch(desktop.open);
      if(id==='openBrowser')void launch(desktop.browser);
    });
    return ()=>{off?.();window.removeEventListener('keydown',key)};
  });
  const create=editable&&<Button variant="primary" onClick={()=>edit('category')}><FolderPlus size={17}/>Create category</Button>;
  const open=desktop&&<Button variant="secondary" onClick={()=>launch(desktop.open)}><FolderOpen size={17}/>Open project</Button>;
  const failed=error||manifest?.state==='degraded'||manifest?.state==='cancelled';
  return <>
    {catalog&&<Catalog logo={logo} back={()=>{setCatalog(false);requestAnimationFrame(()=>trigger.current?.focus())}}/>}
    <SchemaContext.Provider value={{client,editable,base:manifest?.revision??'',project:manifest?.project??'',
    staged:[],stage:()=>{},dirty:()=>{}}}>
    <WorkspaceContext.Provider value={workspace}>
      <GraphProvider client={board.guarded} active={!catalog&&view==='Graph'} disconnected={disconnected}
        checking={!!manifest&&(manifest.stale||!manifest.complete)}>
      {!catalog&&<main className="lk-kit ls-shell" data-view={view} data-inspect={!!selection&&view!=='Wiki'}>
        <div className="la-main">
          <header className="ls-toolbar">
            <div className="ls-dock">
              {desktop&&<Button variant="icon" aria-label="Home" title="Home" onClick={()=>launch(desktop.home)}><ArrowLeft size={17}/></Button>}
              <Button variant="icon" title="Back (Alt + Left)" aria-label="Back" disabled={!board.canBack} onClick={board.back}><ChevronLeft size={17}/></Button>
              <img src={logo} alt="LORE"/>
              <Button className="ls-name" aria-label="Rename project" title={name} onClick={()=>edit('project')} disabled={!editable}>
                <span>{name}</span>{editable&&<Pencil size={13}/>}
              </Button>
              <div className="ls-modes" role="group" aria-label="Project view">
                <Button aria-pressed={view==='Graph'} onClick={()=>board.onSelect(selection,'Graph')}><Network size={15}/>Graph</Button>
                <Button aria-pressed={view==='Wiki'} onClick={()=>board.onSelect(selection,'Wiki')}><BookOpen size={15}/>Wiki</Button>
                <Button aria-pressed={view==='Table'} onClick={()=>board.onSelect(selection,'Table')}><Table2 size={15}/>Table</Button>
              </div>
            </div>
            <div className="ls-tools">
              {!!draftCommands.length&&manifest?.editable&&<Menu label="Drafts" commands={draftCommands}/>}
              {editable&&<Button aria-label="Create" variant="primary" onClick={createEntity}><Plus size={15}/>Create</Button>}
              {(!!records?.items.length||search)&&<div className="ls-search">
                <Search size={16}/><input type="search" aria-label="Search entities" placeholder="Search entities" value={search}
                  onFocus={()=>showResults(!!search)} onChange={event=>openSearch(event.target.value)}
                  onKeyDown={e=>{if(e.key==='Enter'&&matches?.items.length){showResults(false);board.onSelect(matches.items[0].ref.id)}}}/>
                {results&&search&&matches&&<div className="la-matches">
                  {!matches.items.length&&<p>No matching entities</p>}
                  {matches.items.map(item=><Button key={item.ref.id} onClick={()=>{showResults(false);board.onSelect(item.ref.id)}}>
                    {item.name??item.ref.id}</Button>)}
                  {resultCursor&&<Button onClick={()=>setResultCursor(null)}>First page</Button>}
                  {matches.next&&<Button onClick={()=>setResultCursor(matches.next)}>Next page</Button>}
                  <Button onClick={()=>openSearch('')}>Clear search</Button>
                </div>}
              </div>}
              {editable&&<Button aria-label="Schema" title="Schema" onClick={()=>edit('schema')}><Boxes size={16}/><span>Schema</span></Button>}
              {editable&&<Button variant="icon" aria-label="Cohorts" title="Cohorts" onClick={()=>edit('cohort')}><Layers size={17}/></Button>}
              <Button variant="icon" aria-label="Workspace" title="Workspace" disabled={!manifest?.complete||!!error}
                onClick={()=>showWorkspace({})}><FolderSymlink size={17}/></Button>
              <Button variant="icon" aria-label="Commands" title="Commands (⌘ K / Ctrl K)" ref={trigger} disabled={!!editor?.paused}
                onClick={()=>setCommands(true)}><Command size={17}/></Button>
            </div>
          </header>
          {search&&matches&&!matches.next&&(matches.truncated||!matches.complete)&&
            <div className="lk-status" role="status">Partial results. Narrow your search to see more matches.</div>}
          {manifest?.stale&&<Feedback state="Stale">Checking for changes. Editing is paused.</Feedback>}
          {failed?<div className="ls-empty">
            <Feedback state="Error">{error||'Index unavailable. Check project files and retry.'}</Feedback>
            <Button variant="secondary" onClick={()=>reload(n=>n+1)}>Retry</Button>
          </div>:!records?<div className="ls-empty"><Feedback state="Loading">Opening project…</Feedback></div>:
          !records.items.length && !records.next&&!selection?<div className="ls-empty">
            <div className="ls-symbol">{search?<Search size={32}/>:<Network size={35}/>}</div>
            <h1>No entities yet</h1>
            <p>{editable?'Group related entities in a category.':'There are no visible entities in this project.'}</p>
            <div className="ls-actions">{create}{open}</div>
          </div>:<>
            {view==='Graph'?<>
              <Neighborhood/>
              {(cursor||records.next)&&<div className="la-step">
                {cursor&&<Button onClick={()=>setCursor(null)}>First page</Button>}
                {records.next&&<Button onClick={()=>setCursor(records.next)}>Next page</Button>}
              </div>}
            </>:view==='Table'?<Table/>:<Wiki/>}
          </>}
        </div>
        {view!=='Wiki'&&selection&&!failed&&manifest&&<Inspector refId={selection} client={client}/>}
        {linked&&manifest?.revision&&!failed&&<Workspace client={board.guarded} initial={linked.target} close={()=>showWorkspace(undefined)}/>}
        {commands&&<Commands actions={actions} close={()=>setCommands(false)}/>}
        {editor&&<ModalStack paused={!!editor.paused}>{editor.kind==='project'?
          <ProjectEditor client={board.guarded} editor={editor} editable={editable} close={()=>setEditor(undefined)}
            saved={()=>{setEditor(undefined);setNotice('Project renamed')}}/>:
          editor.kind==='cohort'?<CohortEditor client={board.guarded} onSelect={id=>{
            setEditor(undefined);
            if(id)board.onSelect(id);
          }}/>:
          <Schema client={board.guarded} project={editor.project} base={editor.base} create={editor.kind==='category'}
            editable={editable} close={()=>setEditor(undefined)}
            saved={notice=>{setEditor(undefined);setNotice(notice)}}/>}</ModalStack>}
        {notice&&<Toast onDismiss={()=>setNotice('')}><Check size={15}/>{notice}</Toast>}
      </main>}
      </GraphProvider>
    </WorkspaceContext.Provider>
    </SchemaContext.Provider>
  </>;
}
