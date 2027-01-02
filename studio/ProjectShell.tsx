import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Eye,DraftingCompass,House, PanelLeft, Boxes, Layers, BookOpen, Check, FolderOpen, FolderPlus,PackagePlus, FolderSymlink, Network, Pencil, Search, Table2, Plus, ChevronLeft,Undo2} from 'lucide-react';
import logo from '../brand/LORE.png';
import {Button, Field} from './kit/Controls';
import {Confirmation, Dialog, Drawer, ModalStack, Toast, Menu} from './kit/Overlays';
import {Feedback} from './kit/Collection';
import {Arrival} from './kit/Arrival';
import {Skeleton,type Bones} from './kit/Skeleton';
import {remembering} from './entities/answers';
import {SchemaContext} from './schema/controls';
import {Inspector} from './entities/Inspector';
import {settled,WorkspaceContext} from './entities/data';
import {useEditing} from './entities/useEditing';
import {usePlainText} from './entities/PlainText';
import {entity} from './entities/Drafts';
import {CohortEditor} from './views/CohortEditor';
import {GraphProvider} from './views/ViewEditor';
import {Neighborhood} from './views/Neighborhood';
import {Table} from './entities/Table';
import {Wiki} from './entities/Wiki';
import {sectionKeys} from './schema/sections';
import {everything,filtered,setFilter,showOnly,useFilter,filterOf,type Filter} from './views/visibility';
import {preferences} from './views/preferences';
import {Modes,type Area,type Mode,type Shown} from './pages/Modes';
import {PageView} from './pages/PageView';
import {canvases,PageIcon} from './pages/data';
import {Sidebar} from './Sidebar';
import {RightClick} from './views/RightClick';
import {QuickOpen,type Action} from './QuickOpen';
import {Templates} from './schema/Templates';
import {Schema} from './schema/Schema';
import {DefinitionPanel} from './schema/Definition';
import {Catalog} from './kit/Catalog';
import {Workspace} from './Workspace';
import {readDocument,type DefinitionKind,type Ref,type SessionClient,type Manifest,type Page} from './host';

type Editor={kind:'project'|'category'|'schema'|'cohort',base:string,project:string,name:string,paused?:boolean,folder?:string,open?:{kind:DefinitionKind}};
const narrow=()=>typeof matchMedia!=='undefined'&&matchMedia('(max-width: 900px)').matches;
const readSide=()=>{
  if(narrow())return false;
  try{return localStorage.getItem('lore.side')!=='closed'}catch{return true}
};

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

// What each page looks like before it is there.
const bones=(view:string,kind?:string):Bones=>view==='Graph'||canvases.has(kind as never)?'canvas':view==='Table'||kind==='plan'||kind==='proposals'||kind==='schedule'?'table':
  kind==='dashboard'||kind==='home'||kind==='flows'||kind==='trees'?'cards':'page';

export function ProjectShell({client:host}:{client:SessionClient}){
  usePlainText(true);
  const client=useMemo(()=>remembering(host),[host]);
  const [manifest,setManifest]=useState<Manifest>();
  const [disconnected,setDisconnected]=useState(false);
  const [news,setNews]=useState(0);
  const [records,setRecords]=useState<Page>();
  const [search,setSearch]=useState('');
  const [error,setError]=useState('');
  const [version,reload]=useState(0);
  const [editor,setEditor]=useState<Editor>();
  const [drawn,draw]=useState<{id:string,of?:string}>();
  const [definition,inspect]=useState<{id:string,field?:string}>();
  const [side,setSide]=useState(readSide);
  const showSide=(open:boolean)=>{setSide(open);if(!narrow())try{localStorage.setItem('lore.side',open?'open':'closed')}catch{/* Storage can be refused. */}};
  // On a narrow window the structure lies over the page, so it never stays open by itself.
  useEffect(()=>{
    if(typeof matchMedia==='undefined')return;
    const query=matchMedia('(max-width: 900px)');
    const fit=()=>setSide(readSide());
    fit();
    query.addEventListener('change',fit);
    return ()=>query.removeEventListener('change',fit);
  },[]);
  const [commands,setCommands]=useState(false);
  const [sets,setSets]=useState(false);
  const [linked,showWorkspace]=useState<{target?:Ref}>();
  const [catalog,setCatalog]=useState(false);
  const [notice,setNotice]=useState('');
  const {desktop}=client;
  const name=manifest?.title??'Project';
  // Reading puts every tool and field away. It is a choice of this window, not a right.
  const [reading,read]=useState(()=>{try{return localStorage.getItem('lore.reading')==='on'}catch{return false}});
  const turnReading=()=>{const next=!reading;read(next);try{localStorage.setItem('lore.reading',next?'on':'off')}catch{/* Storage can be refused. */}};
  const readable=!!manifest?.complete && !manifest.stale && manifest.editable===true && !error;
  const editable=readable && !reading;
  // Every save is checked for a blink. Only a check that drags on is worth a line. It floats, so the page never moves.
  const checking=!!manifest?.stale,[waiting,wait]=useState(false);
  useEffect(()=>{
    if(!checking)return wait(false);
    const timer=setTimeout(()=>wait(true),900);
    return ()=>clearTimeout(timer);
  },[checking]);
  const allowed=useRef(false);
  const passing=checking||!!manifest&&!manifest.complete;
  if(!passing)allowed.current=readable;
  // What the header offers stays in place while a save settles.
  const steady=readable||passing&&!error&&allowed.current,creates=steady&&!reading;
  const trigger=useRef<HTMLButtonElement>(null);
  const [readerVersion,invalidateReader]=useState(0);
  const board=useEditing(client,manifest,editable,setNotice,records?.revision);
  const {view,selection}=board;
  const project=manifest?.project??'',filter=useFilter(project);
  const openSearch=(text:string)=>{setSearch(text);setCommands(true)};
  const items=records?.items??[];
  const visible=board.removal&&records?.revision===board.removal.base?
    items.filter(item=>item.ref.id!==board.removal?.id):items;
  const workspace={...board,enter,read:readRecord,title:name,drawn,onDrawn:draw,openWorkspace:(target?:Ref)=>showWorkspace({target}),refreshWorkspace:()=>{client.answers?.clear();invalidateReader(n=>n+1)},client,readerVersion,createCategory:(folder?:string)=>edit('category',undefined,folder),openSets:()=>setSets(true),editSchema:(kind:DefinitionKind,id?:string,field?:string)=>id?inspect({id,field}):edit('schema',{kind}),records:visible,search:openSearch,notice:setNotice};
  // Going somewhere else closes the settings that were opened on the way.
  useEffect(()=>inspect(undefined),[view,board.page?.kind,board.page?.id]);
  // A record that leaves to make room for the definition does not take it along.
  useEffect(()=>{if(selection)inspect(undefined)},[selection]);
  useEffect(()=>{document.title=(catalog?'UI kit':name)+' · LORE'},[catalog,name]);
  useEffect(()=>{
    let generation=0;
    const controller=new AbortController();
    function unavailable(revoked:boolean){
      client.answers?.move();
      setDisconnected(!revoked);
      setManifest(undefined);
      setRecords(undefined);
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
        // The pages ask for the new revision as soon as it is named, before it is
        // read in full. An answer of the one before must not reach them.
        client.answers?.move(next.revision??undefined);client.coming?.move(next.revision??undefined);
        if(next.complete&&!next.editable&&!next.stale){
          client.answers?.clear();
          invalidateReader(n=>n+1);
          setRecords(undefined);
              setNotice('');
        }
        setManifest(next);
        if(next.complete&&!next.stale)setNews(n=>n+1);
        setError('');
      } catch(error) {
        if(current===generation&&!String(error).includes('ABORTED')){
          unavailable(/ACCESS_DENIED|FORBIDDEN|CLOSED/.test(String(error)));
        }
      }
    }
    const off=client.subscribe(event=>{
      if(event.workspaceChanged){client.answers?.clear();invalidateReader(n=>n+1);return}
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
  useEffect(()=>{
    if(!manifest?.revision)return;
    const controller=new AbortController();
    client.query({type:'page'},controller.signal,'records').then(page=>{
      if(controller.signal.aborted||page.revision!==manifest.revision)return;
      setRecords(page);
    },error=>{
      if(controller.signal.aborted||/ABORTED|INDEX_PENDING/.test(String(error)))return;
      setError('Could not load entities. Check your search and try again.');
    });
    return ()=>controller.abort();
  },[client,manifest]);
  useEffect(()=>{
    if(!notice)return;
    const timeout=setTimeout(()=>setNotice(''),4500);
    return ()=>clearTimeout(timeout);
  },[notice]);
  const later=useRef<Pick<Editor,'kind'|'open'|'folder'>>(undefined),reopen=useRef(edit);
  reopen.current=edit;
  useEffect(()=>{if(editable&&later.current){const {kind,open,folder}=later.current;later.current=undefined;reopen.current(kind,open,folder)}},[editable]);
  function edit(kind:Editor['kind'],open?:Editor['open'],folder?:string){
    // Asked for in the blink of a save: it opens as soon as the save is through.
    later.current=!editable&&!reading&&passing&&allowed.current?{kind,open,folder}:undefined;
    if(editable&&manifest.revision)setEditor({kind,open,folder,project:manifest.project,base:manifest.revision,name:kind==='project'?name:''});
  }
  const wanted=useRef(false),again=useRef(createEntity);
  again.current=createEntity;
  useEffect(()=>{if(editable&&wanted.current)void again.current()},[editable,manifest?.revision]);
  async function createEntity(){
    // Asked for while a save is being read: it opens as soon as that is through.
    wanted.current=!editable&&!reading&&passing&&allowed.current;
    if(!editable||!manifest?.revision)return;
    if(records?.items.length){board.create();return}
    try{
      const categories=await client.query({type:'definitions',kind:'category',limit:1},undefined,'create');
      if(categories.revision!==manifest.revision)throw Error('STALE_BASE');
      if(categories.items.length)board.create();else edit('category');
    }catch(error){
      if(/INDEX_PENDING|STALE_BASE/.test(String(error)))wanted.current=true;
      else setNotice('Unable to load categories. Check the latest revision.');
    }
  }
  async function launch(action:()=>Promise<unknown>) {
    try{await action()}
    catch{setNotice('Could not open the project. Choose a valid LORE folder containing project.md.')}
  }
  const tableDrafts=[...board.rowDrafts.values()].filter(d=>d.config||d.paste||
    // A cell being typed in right here needs no reminder.
    d.cell&&(d.cell.error||(d.owner?d.owner!==selection:view!=='Table')));
  const draftCommands=[
    ...board.drafts.all.map((draft,i)=>({name:(entity(draft).name||'New entity')+' · '+(i+1),run:()=>board.onSelect(draft.ref.id)})),
    ...tableDrafts.map((draft,i)=>({name:'Table · '+(draft.config?.view.name||draft.owner||'Entities')+' · '+(i+1),
      run:()=>{
        if(draft.owner&&!draft.config)board.chooseView(draft.owner,draft.viewId??'');
        if(draft.owner)board.onSelect(draft.owner,'Wiki');else board.openFolder(draft.category);
      }}))
  ];
  // Every mode shows one and the same thing: the chosen record, or the section
  // that is open, or the whole project. A drawing, a process and a skill tree
  // stand for the record they belong to.
  const {page}=board;
  const subject=selection??(view!=='Page'?undefined:page?.kind==='drawing'?drawn?.of:page?.kind==='flow'||page?.kind==='tree'?page.id:undefined);
  const turn=useRef(0),kept=useRef(new Map<Area,Mode>()),lent=useRef<string>(undefined),given=useRef<Filter>(undefined);
  async function show(mode:Mode,{subject,section}:Shown){
    const mine=++turn.current,current=()=>turn.current===mine;
    if(mode==='Graph'){
      if(!await focusOn(section,current))return;
      board.openGraph(section,subject);
    }else if(mode==='Wiki'){if(subject)board.onSelect(subject,'Wiki');else board.openSection(section)}
    else if(mode==='Table'){
      const found=subject?await settled(()=>client.query({type:'page',ids:[subject]})).catch(()=>undefined):undefined;
      if(current())board.openFolder(found?found.items[0]?.category:section,found?.items.length?subject:undefined);
    }else if(mode==='Drawing')board.openPage(subject?{kind:'drawing',of:subject}:{kind:'drawing'},subject?selection:undefined);
  }
  // The graph is narrowed before it is drawn, so nothing flashes by.
  async function focusOn(section:string|undefined,current:()=>boolean){
    // A filter changed by hand is no longer the one this section gave.
    if(section===lent.current&&(!section||given.current===filterOf(project)))return true;
    const keys=section?await settled(()=>sectionKeys(client,section)).catch(()=>[section]):[];
    if(!current())return false;
    lent.current=section;
    given.current=section?showOnly(keys,preferences().linked):everything;
    setFilter(project,given.current);
    return true;
  }
  // The way back leads to what the graph showed then.
  useEffect(()=>{if(view==='Graph'){const mine=++turn.current;void focusOn(board.folder,()=>turn.current===mine)}},[view,board.folder]);
  // "Show all" leaves the section, whoever asked for it.
  useEffect(()=>{if(view==='Graph'&&board.folder&&lent.current===board.folder&&!filtered(filter)){lent.current=undefined;board.openGraph(undefined,selection)}},[filter]);
  // A section or a folder in the structure narrows the view that is open. Only
  // from another part of the project it opens the way it was read last.
  // From elsewhere the lore opens the way it was read last. A table is only for who asks for it.
  function readAs(){return kept.current.get('lore')==='Wiki'?'Wiki' as const:'Graph' as const}
  function readRecord(id:string){board.onSelect(id,readAs())}
  function enter(section?:string,area:'lore'|'flow'|'tree'='lore'){
    // Processes and trees open as their cards. Only the graph and the table, which show a part of themselves, stay.
    const mode:Mode=area!=='lore'?view==='Graph'||view==='Table'?view:'Cards':view!=='Page'?view:readAs();
    if(mode==='Cards')board.openPage({kind:area==='flow'?'flows':'trees',...section?.startsWith('folder/')&&{id:section.slice(7)}});
    else void show(mode,{section});
  }
  const panel=side&&!(error||manifest?.state==='degraded'||manifest?.state==='cancelled');
  const actions:Action[]=[
    ...([['Graph',<Network size={15}/>],['Wiki',<BookOpen size={15}/>]] as const).filter(([id])=>id!==view)
      .map(([id,icon])=>({id:'view-'+id,name:'Switch to '+id,icon,run:()=>void show(id,{subject,section:view==='Page'?undefined:board.folder})})),
    ...(editable?[{id:'category',name:'Create category',icon:<FolderPlus size={15}/>,run:()=>edit('category')},{id:'sets',name:'Add a ready set',icon:<PackagePlus size={15}/>,run:()=>setSets(true)},{id:'rename',name:'Rename project',icon:<Pencil size={15}/>,run:()=>edit('project')},{id:'schema',name:'Edit the schema',icon:<Boxes size={15}/>,run:()=>edit('schema')}]:[]),
    {id:'drawing',name:'Switch to Drawing',icon:<PageIcon kind="drawing"/>,run:()=>void show('Drawing',{subject})},
    {id:'overview',name:'Project overview',icon:<PageIcon kind="home"/>,run:()=>board.openPage({kind:'home'})},
    {id:'diagram',name:'Data model diagram',icon:<Boxes size={15}/>,run:()=>board.openPage({kind:'schema'})},
    ...(desktop?[{id:'open',name:'Open project',run:()=>launch(desktop.open)},{id:'browser',name:'Open in browser',run:()=>launch(desktop.browser)},
      {id:'home',name:'Home',run:()=>launch(desktop.home)}]:[]),
    ...(editable?[{id:'entity',name:'Create entity',icon:<Plus size={15}/>,run:createEntity},{id:'cohort',name:'Cohorts',icon:<Layers size={15}/>,run:()=>edit('cohort')}]:[]),
    {id:'records',name:'Knowledge base as a table',icon:<Table2 size={15}/>,run:()=>board.openFolder()},
    {id:'side',name:panel?'Hide structure':'Show structure',icon:<PanelLeft size={15}/>,run:()=>showSide(!panel)},
    {id:'workspace',name:'Workspace',icon:<FolderSymlink size={15}/>,run:()=>showWorkspace({})},
    ...manifest?.editable?[{id:'reading',name:reading?'Edit the project':'View without editing',icon:reading?<Pencil size={15}/>:<Eye size={15}/>,run:turnReading}]:[],
    {id:'kit',name:'UI kit',run:()=>setCatalog(true)}
  ];
  useEffect(()=>{
    function key(event:KeyboardEvent){
      if(event.defaultPrevented||editor||catalog||commands||document.querySelector('dialog[open]:not(.lj-large)'))return;
      if(document.querySelector('.lj-large[open]')&&event.code!=='KeyS')return;
      const typing=(event.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])');
      if((event.ctrlKey||event.metaKey)&&event.code==='Backslash'){event.preventDefault();showSide(!panel);return}
      if((event.ctrlKey||event.metaKey)&&event.code==='KeyK'||event.key==='/'&&!typing) {
        event.preventDefault();
        trigger.current?.focus();
        setCommands(true);
      }else if((event.ctrlKey||event.metaKey)&&!event.shiftKey&&event.code==='KeyZ'&&!typing&&board.canUndo){
        event.preventDefault();void board.undo();
      }else if(event.altKey&&event.key==='ArrowLeft'){
        event.preventDefault();board.back();
      }else if((event.ctrlKey||event.metaKey)&&event.code==='KeyS'&&board.current){
        event.preventDefault();board.save();
      }else if(event.key==='Escape'&&!document.querySelector('.lk-menu')){
        if(side&&narrow())setSide(false);else if(definition)inspect(undefined);else if(selection)board.onSelect();
        else document.querySelector<HTMLElement>('.la-side:not([hidden]) [data-close]')?.click();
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
  const rename=<Button className="ls-name" aria-label="Rename project" title={name} onClick={()=>edit('project')} disabled={!creates} data-told={reading||undefined}>
    <span>{name}</span>{creates&&<Pencil size={13}/>}</Button>;
  const home=desktop&&<Button variant="icon" aria-label="Home" title="Home" onClick={()=>launch(desktop.home)}><House size={17}/></Button>;
  const tools=<>
    {creates&&<Button aria-label="Cohorts" title="Cohorts" onClick={()=>edit('cohort')}><Layers size={16}/><span>Cohorts</span></Button>}
    <Button aria-label="Workspace" title="Workspace" disabled={!manifest?.complete||!!error}
      onClick={()=>showWorkspace({})}><FolderSymlink size={16}/><span>Workspace</span></Button></>;
  const common=()=>[...editable?[{label:'Create entity',run:createEntity},{label:'Create category',run:()=>edit('category')}]:[],
    {label:'Search and commands',run:()=>setCommands(true)},...board.canBack?[{label:'Back',run:board.back}]:[],
    ...editable&&board.canUndo?[{label:'Undo last change',run:()=>void board.undo()}]:[],
    {label:panel?'Hide structure':'Show structure',run:()=>showSide(!panel)}];
  const failed=error||manifest?.state==='degraded'||manifest?.state==='cancelled';
  // Where an empty project begins, on its overview as well as on the graph.
  const empty=!!records&&!records.items.length&&!records.next&&!selection;
  const start=<div className="ls-empty">
    <div className="ls-symbol">{search?<Search size={32}/>:<Network size={35}/>}</div>
    <h1>No entities yet</h1>
    <p>{editable?'Group related entities in a category.':'There are no visible entities in this project.'}</p>
    <div className="ls-actions">{create}{editable&&<Button variant="secondary" onClick={()=>setSets(true)}><PackagePlus size={17}/>Add a ready set</Button>}{open}</div>
  </div>;
  return <>
    <RightClick items={common}/>
    {catalog&&<Catalog logo={logo} back={()=>{setCatalog(false);requestAnimationFrame(()=>trigger.current?.focus())}}/>}
    <SchemaContext.Provider value={{client,editable,readable,refreshing:passing&&!error&&allowed.current,news,base:manifest?.revision??'',project:manifest?.project??'',
    staged:[],stage:()=>{},dirty:()=>{}}}>
    <WorkspaceContext.Provider value={workspace}>
      <GraphProvider client={board.guarded} active={!catalog&&(view==='Graph'||view==='Page'&&board.page?.kind==='board')} disconnected={disconnected}
        checking={!!manifest&&(manifest.stale||!manifest.complete)}>
      {!catalog&&<main className="lk-kit ls-shell" data-view={view==='Page'&&canvases.has(board.page!.kind)?'Graph':view}>
        {panel&&<><Sidebar title={<>{home}{rename}</>} tools={tools} hide={()=>showSide(false)}
          onVisit={()=>{if(narrow())setSide(false)}} createIn={creates?(category,parent,folder)=>board.create(parent,undefined,category,folder):undefined}/>
          <div className="lb-shade" onClick={()=>setSide(false)}/></>}
        <div className="la-main">
          <header className="ls-toolbar">
            <div className="ls-dock">
              {!panel&&<Button variant="icon" aria-label="Show structure" title="Show structure (⌘ \\ / Ctrl \\)" onClick={()=>showSide(true)}><PanelLeft size={17}/></Button>}
              {!panel&&home}
              <Button variant="icon" title="Back (Alt + Left)" aria-label="Back" disabled={!board.canBack} onClick={board.back}><ChevronLeft size={17}/></Button>
              {creates&&<Button variant="icon" title="Undo last change (⌘ Z / Ctrl Z)" aria-label="Undo last change" disabled={!board.canUndo} onClick={()=>void board.undo()}><Undo2 size={16}/></Button>}
              {!panel&&<><img src={logo} alt="LORE"/>{rename}</>}
              <Modes subject={subject} show={(mode,what)=>void show(mode,what)} remember={(area,mode)=>{kept.current.set(area,mode)}}/>
            </div>
            <div className="ls-tools">
                <Button className="ls-find" aria-label="Search and commands" title="Search and commands (⌘ K / Ctrl K)" ref={trigger} disabled={!!editor?.paused}
                  onClick={()=>setCommands(true)}><Search size={15}/><span>Search</span><kbd>⌘K</kbd></Button>
              {!!draftCommands.length&&manifest?.editable&&<Menu label="Drafts" commands={draftCommands}/>}
              {steady&&<Button className="ls-reading" aria-pressed={reading} title={reading?'Nothing can be changed by accident. Press to edit':'Read and look around without editing'} onClick={turnReading}>
                {reading?<Pencil size={15}/>:<Eye size={15}/>}<span>{reading?'Edit':'View'}</span></Button>}
              {creates&&<Button aria-label="Create" variant="primary" onClick={createEntity}><Plus size={15}/>Create</Button>}
            </div>
          </header>
          {waiting&&<div className="ls-checking"><Feedback state="Stale">Checking for changes. Editing is paused.</Feedback></div>}
          {failed?<div className="ls-empty">
            <Feedback state="Error">{error||'Index unavailable. Check project files and retry.'}</Feedback>
            <Button variant="secondary" onClick={()=>reload(n=>n+1)}>Retry</Button>
          </div>:!records?<div className="ls-empty ls-opening"><Skeleton kind="cards"/><Feedback state="Loading">Opening project…{manifest?.docs?' '+manifest.docs.toLocaleString('en')+' files read':''}</Feedback></div>:
          empty&&view!=='Page'?start:<Arrival kind={bones(view,board.page?.kind)} of={view==='Wiki'?'Wiki/'+selection:view==='Page'?'Page/'+board.page?.kind+'/'+(board.page?.id??''):view}>
            {view==='Graph'?<>
              <Neighborhood/>
            </>:view==='Table'?<Table/>:view==='Page'&&board.page?<PageView page={board.page} project={name} start={empty?start:undefined}/>:<Wiki/>}
          </Arrival>}
        </div>
        {view!=='Wiki'&&selection&&!failed&&manifest&&<Inspector refId={selection} client={client}/>}
        {definition&&!failed&&manifest&&<DefinitionPanel key={JSON.stringify(definition)} {...definition} close={()=>inspect(undefined)}/>}
        {linked&&manifest?.revision&&!failed&&<Workspace client={board.guarded} initial={linked.target} close={()=>showWorkspace(undefined)}/>}
        {sets&&editable&&<Templates close={()=>setSets(false)}/>}
        {commands&&<QuickOpen actions={actions} recent={[...new Set([selection,...board.trail].filter((id):id is string=>!!id))]} initial={search} close={()=>{setCommands(false);setSearch('')}}/>}
        {editor&&<ModalStack paused={!!editor.paused}>{editor.kind==='project'?
          <ProjectEditor client={board.guarded} editor={editor} editable={editable} close={()=>setEditor(undefined)}
            saved={()=>{setEditor(undefined);setNotice('Project renamed')}}/>:
          editor.kind==='cohort'?<CohortEditor client={board.guarded} onSelect={id=>{
            setEditor(undefined);
            if(id)board.onSelect(id);
          }}/>:
          <Schema client={board.guarded} project={editor.project} opened={editor.base} live={editor.paused?undefined:manifest?.revision} create={editor.kind==='category'} open={editor.open} folder={editor.folder} inspect={id=>inspect({id})}
            diagram={()=>{setEditor(undefined);board.openPage({kind:'schema'})}}
            editable={editable} close={()=>setEditor(undefined)}
            saved={notice=>{setEditor(undefined);setNotice(notice)}}/>}</ModalStack>}
        {board.lost&&editable&&<Confirmation title="Edits that were not saved" action="Use my edits" onCancel={()=>void board.recover(false)} onConfirm={()=>void board.recover(true)}>
          <p>LORE closed before these records were saved, and their files have changed since: {board.lost.map(item=>item.after.name||'Untitled').slice(0,8).join(', ')}{board.lost.length>8?' and '+(board.lost.length-8)+' more':''}.</p>
          <p>Use your edits to replace what is in the files now? You can undo it. Cancel keeps the files and drops the edits.</p></Confirmation>}
        {notice&&<Toast onDismiss={()=>setNotice('')}><Check size={15}/>{notice}</Toast>}
      </main>}
      </GraphProvider>
    </WorkspaceContext.Provider>
    </SchemaContext.Provider>
  </>;
}
