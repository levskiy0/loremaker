import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown, Camera, ChevronLeft, ChevronRight, Clock3, Folder, FolderOpen, Folders, House, LayoutGrid,
  List, Menu, Monitor, PanelsTopLeft, Plus, Search, Star, X
} from 'lucide-react';
import { projectsPage, type HomeAdapter, type Project, type Section, type Starter, type View } from './library';
import { Preview } from './Previews';
import { CoverDialog, useCovers } from './CoverDialog';
import { useBackdrop } from '../kit/Overlays';

const sections = { Home:House, Starred:Star, Browse:Folders, Search };
const viewKey = 'lore.home.view';

function lastOpened(opened:number, now:number) {
  const minutes = Math.floor((now-opened)/60000);
  if (minutes<1) return 'Just now';
  if (minutes<60) return minutes+' min ago';
  if (minutes<1440) return Math.floor(minutes/60)+' hr ago';
  return new Date(opened).toLocaleDateString('en',{month:'short', day:'numeric', year:'numeric'});
}

function NameDialog({starter, busy, error, onSubmit, close,localFolders}:{
  starter:Starter, busy:boolean, error:string, onSubmit:(name:string,chooseFolder:boolean,samples:boolean)=>void, close:()=>void,localFolders?:boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [name,setName] = useState('');
  const [chooseFolder,setChooseFolder] = useState(false);
  const [samples,setSamples] = useState(true);
  useLayoutEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    input.current?.focus();
    return ()=>node.close();
  },[]);
  const backdrop=useBackdrop(()=>{if(!busy)close()});
  return <dialog className="lh-name" ref={dialog} {...backdrop.props} aria-labelledby="lh-new-title"
    onCancel={event=>{event.preventDefault(); if (!busy) close();}}>
    <form onSubmit={event=>{event.preventDefault(); if (name.trim()&&!busy) onSubmit(name.trim(),chooseFolder,samples);}}>
      <header>
        <h2 id="lh-new-title">{starter.id==='blank'?'Blank project':starter.about?starter.name:'New '+starter.name.toLowerCase()+' project'}</h2>
        <button type="button" className="lh-icon" aria-label="Close" onClick={close} disabled={busy}><X/></button>
      </header>
      <section>
        {starter.about&&<p className="lh-about">{starter.about}</p>}
        <label>Project name<input ref={input} value={name} onChange={e=>setName(e.target.value)} required readOnly={busy}/></label>
        {starter.about&&<>
          <label className="lh-folder"><input type="checkbox" checked={samples} disabled={busy}
            onChange={e=>setSamples(e.target.checked)}/>Include the sample records</label>
          {!samples&&<small>You get the categories, fields and pages, ready for your own records.</small>}
        </>}
        {localFolders&&(starter.id==='blank'||starter.about)&&<>
          <label className="lh-folder"><input type="checkbox" checked={chooseFolder} disabled={busy}
            onChange={e=>setChooseFolder(e.target.checked)}/>Choose an empty folder</label>
          {!chooseFolder&&<small>LORE will create a private folder on this computer.</small>}
        </>}
        {error&&<div role="alert">{error}</div>}
      </section>
      <footer>
        <button className="lh-action" type="button" disabled={busy} onClick={close}>Cancel</button>
        <button className="lh-action lh-primary" disabled={!name.trim()||busy}>{busy?'Creating…':'Create project'}</button>
      </footer>
    </form>
    {backdrop.question}
  </dialog>;
}

function Empty({section}:{section:Section}) {
  const content:Record<Section,[typeof Star,string,string]> = {
    Home:[Clock3,'No recent projects','Create a project above or open a folder to get started.'],
    Starred:[Star,'No starred projects','Use the star beside a project to find it here.'],
    Browse:[Folders,'No projects yet','Open a folder or start a new project from Home.'],
    Search:[Search,'No matching projects','Try a different project name.']
  };
  const [Icon,title,help] = content[section];
  return <div className="lh-empty">
    <span><Icon size={26} strokeWidth={1.65}/></span>
    <strong>{title}</strong><p>{help}</p>
  </div>;
}

export function Home({adapter}:{adapter:HomeAdapter}) {
  const [projects,setProjects] = useState<Project[]>([]);
  const [section,setSection] = useState<Section>('Home');
  const [query,setQuery] = useState('');
  const [page,setPage] = useState(0);
  const [now,setNow] = useState(Date.now);
  const [view,setView] = useState<View>(()=>{
    try {return localStorage.getItem(viewKey)==='grid'?'grid':'list';} catch {return 'list';}
  });
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [starter,setStarter] = useState<Starter|null>(null);
  const [menu,setMenu] = useState(false);
  const [mobile,setMobile] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const restoreLauncher = useRef(false);
  const plus = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const recent = useRef<HTMLHeadingElement>(null);
  const {rows,index,pages} = projectsPage(projects,section,query,page);
  const library=useCovers(rows);
  const [cover,setCover]=useState<Project|null>(null);
  const starters = adapter.starters.map(item=>item.id==='blank'?{...item,name:'Blank project'}:item);

  async function run(action:()=>Promise<void>) {
    if (busy) return;
    setError('');setBusy(true);
    try {await action();}
    catch (e) {
      if (!(e instanceof DOMException&&e.name==='AbortError')) {
        setError(e instanceof Error?e.message:'Could not access this project.');
      }
    } finally {setBusy(false);}
  }

  function dismissNavigation() {
    restoreLauncher.current = true;
    setMenu(false);
    setMobile(false);
  }

  useLayoutEffect(()=>{
    if (!mobile&&restoreLauncher.current) {
      restoreLauncher.current = false;
      launcher.current?.focus();
    }
  },[mobile]);

  function navigate(next:Section) {
    setMenu(false);setMobile(false);setPage(0);setSection(next);setQuery('');
    adapter.navigate?.(next);
    requestAnimationFrame(()=>{
      (next==='Search'?search:title).current?.focus();
      window.scrollTo(0,0);
    });
  }

  useEffect(()=>{
    let active=true;
    function refresh() {
      adapter.list().then(list=>{
        if (active) {setProjects(list);setLoading(false);}
      }, e=>{
        if (active) {setError(e.message);setLoading(false);}
      });
    }
    refresh();
    window.addEventListener('focus',refresh);
    const tick = setInterval(()=>setNow(Date.now()),60000);
    return ()=>{active=false;window.removeEventListener('focus',refresh);clearInterval(tick);};
  },[adapter]);

  useEffect(()=>{
    function key(event:KeyboardEvent) {
      if (starter||cover||busy) return;
      if ((event.ctrlKey||event.metaKey)&&event.code==='KeyK') {
        event.preventDefault();navigate('Search');
      }
      if (event.key==='Escape') {
        if (menu) {setMenu(false);plus.current?.focus();}
        else if (mobile) dismissNavigation();
        else if (section==='Search') navigate('Home');
      }
    }
    function outside(event:Event) {
      if (!(event.target instanceof Element)||!event.target.closest('.lh-create')) setMenu(false);
    }
    document.addEventListener('keydown',key);
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    return ()=>{
      document.removeEventListener('keydown',key);
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
    };
  });

  useEffect(()=>{
    if (!mobile) return;
    sidebar.current?.querySelector('button')?.focus();
    const desktop=matchMedia('(min-width: 768px)');
    const dismiss=()=>setMobile(false);
    desktop.addEventListener('change',dismiss);
    return ()=>desktop.removeEventListener('change',dismiss);
  },[mobile]);

  function choose(item:Starter) {
    if (menu) plus.current?.focus();
    setMenu(false);setError('');setStarter(item);
  }
  function switchView(next:View) {
    setView(next);
    try {localStorage.setItem(viewKey,next);}
    catch {setError('Could not save your view preference.');}
  }
  function changePage(next:number) {
    setPage(next);recent.current?.focus();
  }
  const open = (id:string)=>run(()=>adapter.open(id));
  const importFolder = ()=>{setMenu(false);setMobile(false);run(()=>adapter.importFolder());};
  return <div className="lh" aria-busy={busy||loading}>
    {mobile&&<div className="lh-scrim" onClick={dismissNavigation}/>}
    <aside className="lh-sidebar" data-open={mobile} ref={sidebar} aria-label="Project navigation">
      <div className="lh-brand">
        <img src="../brand/LORE.png" alt="LORE"/>
        <div className="lh-create">
          <button className="lh-icon lh-primary" ref={plus} aria-label="New project" title="New project"
            aria-expanded={menu} onClick={()=>setMenu(!menu)}><Plus size={21}/></button>
          {menu&&<div className="lh-dropdown">
            {starters.map(item=><button key={item.id} onClick={()=>choose(item)}>{item.name}</button>)}
            {adapter.localFolders&&<button onClick={()=>choose({id:'legacy',name:'Legacy blank (v1)'})}>Legacy blank (v1)</button>}
            {adapter.showKit&&<button onClick={adapter.showKit}><PanelsTopLeft size={16}/>UI kit</button>}
            <button onClick={importFolder}><FolderOpen size={16}/>Open folder</button>
          </div>}
        </div>
        <button className="lh-icon lh-mobile" aria-label="Close navigation" onClick={dismissNavigation}><X/></button>
      </div>
      <nav>
        {Object.entries(sections).map(([name,Icon])=><button key={name} aria-label={name}
          aria-current={name===section?'page':undefined} onClick={()=>navigate(name as Section)}>
          <Icon size={18}/>{name}
          {name==='Search'&&<kbd>{navigator.platform.includes('Mac')?'⌘ K':'Ctrl K'}</kbd>}
        </button>)}
      </nav>
      <div className="lh-projects">
        <h2>Projects</h2>
        {!projects.length&&!loading&&<p>No projects yet</p>}
        {projectsPage(projects,'Home','',0).rows.slice(0,12).map(project=>
          <button key={project.id} onClick={()=>open(project.id)} title={project.name}>
            <Folder size={16}/><span>{project.name}</span>
          </button>)}
        {projects.length>12&&<button onClick={()=>navigate('Browse')}>See all projects<ChevronRight size={15}/></button>}
      </div>
      <div className="lh-location"><Monitor size={16}/>{adapter.location}</div>
    </aside>
    <div className="lh-main" role="main" inert={mobile}>
      <div className="lh-head">
        <button className="lh-icon lh-mobile" ref={launcher} aria-label="Open navigation"
          aria-expanded={mobile} onClick={()=>setMobile(true)}><Menu/></button>
        <h1 ref={title} tabIndex={-1}>{section}</h1>
        <button className="lh-action" onClick={importFolder} disabled={busy}>
          <FolderOpen size={18}/>Open folder
        </button>
      </div>
      {!starter&&error&&<div className="lh-error" role="alert">{error}
        <button className="lh-icon" aria-label="Dismiss" onClick={()=>setError('')}><X size={16}/></button>
      </div>}
      {section==='Home'&&<section className="lh-start">
        <div className="lh-line">
          <h2>Start something new</h2>
          <div className="lh-scroll">
            {[-1,1].map(dir=><button key={dir} className="lh-icon" aria-label={dir===1?'Next starters':'Previous starters'}
              onClick={()=>strip.current?.scrollBy({left:dir*strip.current.clientWidth*0.85})}>
              {dir===1?<ChevronRight/>:<ChevronLeft/>}
            </button>)}
          </div>
        </div>
        <div ref={strip} className="lh-strip">
          {starters.map(item=><button key={item.id} onClick={()=>choose(item)} disabled={busy}>
            <Preview kind={item.id} starter/>{item.name}
          </button>)}
        </div>
      </section>}
      {section==='Search'&&<label className="lh-search">
        <Search size={20}/>
        <input ref={search} type="search" placeholder="Search projects" aria-label="Search projects"
          value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
      </label>}
      <section className="lh-results">
        <div className="lh-line">
          <h2 ref={recent} tabIndex={-1}>{section==='Home'?'Recent projects':section==='Starred'?'Starred projects':section==='Browse'?'All projects':'Results'}</h2>
          <div className="lh-toggle">
            <button className="lh-icon" aria-label="List view" title="List view" aria-pressed={view==='list'} onClick={()=>switchView('list')}><List size={18}/></button>
            <button className="lh-icon" aria-label="Grid view" title="Grid view" aria-pressed={view==='grid'} onClick={()=>switchView('grid')}><LayoutGrid size={17}/></button>
          </div>
        </div>
        {loading?<p role="status">Loading projects…</p>:!rows.length?<Empty section={section}/>:<>
          {view==='list'&&<div className="lh-columns">
            <span>Project {section==='Browse'&&<ArrowDown size={13}/>}</span>
            <span>Contents</span>
            <span>Last opened {section!=='Browse'&&<ArrowDown size={13}/>}</span>
          </div>}
          <ul aria-label="Projects" className={'lh-rows lh-'+view}>
            {rows.map(project=><li key={project.id}>
              <button className="lh-open" aria-label={project.name} onClick={()=>open(project.id)}>
                <Preview kind={project.starter} image={library.images.get(project.id)}/>
                <strong title={project.name}>{project.name}</strong>
                <span>{project.detail}</span>
                <time dateTime={new Date(project.opened).toISOString()} title={new Date(project.opened).toLocaleString()}>
                  {lastOpened(project.opened,now)}
                </time>
              </button>
              <button className="lh-icon lh-cover" aria-label={'Change cover for '+project.name}
                title="Change cover" aria-haspopup="dialog" disabled={busy} onClick={()=>setCover(project)}>
                <Camera size={17}/>
              </button>
              <button className="lh-icon lh-star" aria-label={(project.starred?'Unstar ':'Star ')+project.name}
                aria-pressed={project.starred} onClick={()=>run(async()=>{
                  await adapter.star(project.id,!project.starred);
                  setProjects(await adapter.list());
                })}><Star size={18} fill={project.starred?'currentColor':'none'}/></button>
            </li>)}
          </ul>
          {pages>1&&<div className="lh-pages">
            <button className="lh-icon" disabled={!index} onClick={()=>changePage(index-1)} aria-label="Previous page"><ChevronLeft/></button>
            {index+1} of {pages}
            <button className="lh-icon" disabled={index===pages-1} onClick={()=>changePage(index+1)} aria-label="Next page"><ChevronRight/></button>
          </div>}
        </>}
      </section>
    </div>
    {cover&&<CoverDialog project={cover} current={library.images.get(cover.id)} close={()=>setCover(null)}
      saved={()=>{library.refresh();setCover(null);}}/>}
    {starter&&<NameDialog starter={starter} busy={busy} error={error} close={()=>{setStarter(null);setError('');}}
      localFolders={adapter.localFolders} onSubmit={(name,choose,samples)=>run(()=>adapter.create(name,starter.id,choose,samples))}/>}
  </div>;
}
