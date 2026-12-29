export type Section = 'Home' | 'Starred' | 'Browse' | 'Search';
export type View = 'list' | 'grid';
export type Starter = {id:string, name:string, about?:string};
// These become complete projects in the current format. The host copies them.
export const readyStarts:Starter[] = [
  {id:'blank', name:'Blank'},
  {id:'game', name:'Game world', about:'Characters, places, two linked quests and upgrade trees.'},
  {id:'database', name:'Database', about:'Tables with their columns and keys, rules, migrations and a plan.'},
  {id:'company', name:'Small company', about:'Five people, a staffing table, invoices, a ledger and a dashboard.'},
  {id:'software', name:'Software project', about:'Services, an API with its answers, a database and screens.'}
];
export type Project = {
  id:string, name:string, opened:number, starred:boolean,
  starter?:string, detail?:string
};
export type HomeAdapter = {
  starters:Starter[];
  location:string;
  list:()=>Promise<Project[]>;
  open:(id:string)=>Promise<void>;
  create:(name:string, starter:string,chooseFolder?:boolean,samples?:boolean)=>Promise<void>;
  localFolders?:boolean;
  showKit?:()=>void;
  importFolder:()=>Promise<void>;
  star:(id:string, value:boolean)=>Promise<void>;
  navigate?:(section:Section)=>void;
};

const pageSize = 50;
const collator = new Intl.Collator('en', {numeric:true, sensitivity:'base'});
export function projectsPage(projects:Project[], section:Section, search:string, page:number) {
  const query = search.trim().normalize().toLowerCase();
  const matches = projects.filter(project=>{
    if (section === 'Starred') return project.starred;
    if (section === 'Search') return project.name.normalize().toLowerCase().includes(query);
    return true;
  });
  matches.sort(section === 'Browse'
    ? (a,b)=>collator.compare(a.name,b.name)
    : (a,b)=>b.opened-a.opened);
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const index = Math.min(page, pages - 1);
  return {rows:matches.slice(index*pageSize, (index+1)*pageSize), index, pages};
}

// Only Markdown and a summary enter the database. No host handles or absolute paths.
export type Summary = Project & {revision:number};
type Content = {name:string, detail:string, files:Map<string,string>};

function request<T>(operation:IDBRequest<T>) {
  return new Promise<T>((resolve,reject)=>{
    operation.onsuccess = ()=>resolve(operation.result);
    operation.onerror = ()=>reject(operation.error);
  });
}

async function transact<T>(stores:string[], mode:IDBTransactionMode, run:(tx:IDBTransaction)=>Promise<T>,
  name:'lore.projects'|'lore.covers'='lore.projects') {
  const opening = indexedDB.open(name, 1);
  opening.onupgradeneeded = ()=>{
    if (name==='lore.covers') {
      opening.result.createObjectStore('thumbnails');
      return;
    }
    opening.result.createObjectStore('summaries', {keyPath:'id'});
    opening.result.createObjectStore('files');
  };
  const database = await request(opening);
  try {
    const tx = database.transaction(stores, mode);
    const done = new Promise<void>((resolve,reject)=>{
      tx.oncomplete = ()=>resolve();
      tx.onabort = ()=>reject(tx.error || Error('Storage unavailable.'));
    });
    try {
      const value = await run(tx);
      await done;
      return value;
    } catch (error) {
      try { tx.abort(); } catch { /* Already aborted. */ }
      await done.catch(()=>{});
      throw error;
    }
  } finally {
    database.close();
  }
}

// Only read the current page. Covers live in the local Home library, so
// changing one never writes project files or invalidates a draft revision.
export const covers = {
  read:(ids:string[])=>transact(['thumbnails'],'readonly',async tx=>{
    const store=tx.objectStore('thumbnails');
    const entries=await Promise.all(ids.map(async id=>
      [id,await request<Blob|undefined>(store.get(id))] as const));
    return new Map(entries);
  },'lore.covers'),
  save:(id:string,image?:Blob)=>transact(['thumbnails'],'readwrite',async tx=>{
    const store=tx.objectStore('thumbnails');
    if (image) await request(store.put(image,id));
    else await request(store.delete(id));
  },'lore.covers')
};

async function summary(tx:IDBTransaction, id:string):Promise<Summary> {
  const entry = await request(tx.objectStore('summaries').get(id));
  if (!entry) throw Error('Project not found. Refresh the library.');
  return entry;
}

export const drafts = {
  list:()=>transact(['summaries'], 'readonly', tx=>request<Summary[]>(tx.objectStore('summaries').getAll())),
  star:(id:string, starred:boolean)=>transact(['summaries'], 'readwrite', async tx=>{
    const project = await summary(tx,id);
    await request(tx.objectStore('summaries').put({...project, starred}));
  }),
  create:(content:Content, starter:string)=>transact(['summaries','files'], 'readwrite', async tx=>{
    const {name, detail, files} = content;
    const project = {id:crypto.randomUUID(), name, detail, starter, opened:Date.now(), starred:false, revision:1};
    await request(tx.objectStore('summaries').add(project));
    await request(tx.objectStore('files').put(files,project.id));
    return project;
  }),
  open:(id:string)=>transact(['summaries','files'], 'readwrite', async tx=>{
    const project = await summary(tx,id);
    const files = await request<Map<string,string>>(tx.objectStore('files').get(id));
    if (!files) throw Error('The project files are missing.');
    project.opened = Date.now();
    await request(tx.objectStore('summaries').put(project));
    return {project, files};
  }),
  save:(previous:Summary, content:Content)=>transact(['summaries','files'], 'readwrite', async tx=>{
    const current = await summary(tx,previous.id);
    if (current.revision !== previous.revision) {
      throw Error('Another tab saved this project. Download ZIP to keep your edits.');
    }
    const {name,detail,files} = content;
    const next = {...current, name, detail, revision:current.revision+1};
    await request(tx.objectStore('summaries').put(next));
    await request(tx.objectStore('files').put(files,next.id));
    return next;
  })
};
