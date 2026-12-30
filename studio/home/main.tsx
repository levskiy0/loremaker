import { createRoot } from 'react-dom/client';
import { Home } from './Home';
import { Catalog } from '../kit/Catalog';
import { Playground } from '../kit/Playground';
import { drafts, readyStarts, type HomeAdapter, type Starter, type Summary } from './library';
import './home.css';

export { Home };
// Fields keep the system menu, it pastes and corrects spelling.
window.addEventListener('contextmenu',event=>{
  if(!(event.target as Element).closest?.('input,textarea,[contenteditable]:not([contenteditable=false])'))event.preventDefault();
});
export function mount(element:HTMLElement, adapter:HomeAdapter) {
  const root = createRoot(element);
  root.render(<Home adapter={adapter}/>);
  return ()=>root.unmount();
}

type Snapshot = {name:string, revision:string, files:[string,string][]};
type DesktopHost = Pick<HomeAdapter,'list'|'star'> & {
  open:()=>Promise<Snapshot|null>;
  openRecent:(id:string)=>Promise<Snapshot|null>;
  create:(name:string, starter:string, chooseFolder?:boolean, samples?:boolean)=>Promise<Snapshot|null>;
};

export function desktop(element:HTMLElement, host:DesktopHost,
  edit:(snapshot:Snapshot)=>void, message:(error:unknown)=>string) {
  document.title = 'Home · LORE';
  element.hidden = false;
  async function invoke<T>(result:Promise<T>) {
    try {return await result;}
    catch (error) {throw new Error(message(error),{cause:error});}
  }
  async function open(result:Promise<Snapshot|null>) {
    const snapshot = await invoke(result);
    if (!snapshot) return;
    unmount();
    element.hidden = true;
    edit(snapshot);
  }
  const unmount = mount(element,{
    starters:readyStarts,
    location:'This computer',localFolders:true,
    list:()=>invoke(host.list()),
    star:(id,value)=>invoke(host.star(id,value)),
    open:id=>open(host.openRecent(id)),
    create:(name,starter,chooseFolder,samples)=>open(host.create(name,starter,chooseFolder,samples)),
    importFolder:()=>open(host.open())
  });
}

// The Home component and its host adapter are independent of the v1 editor.
type Model = {title:string, objects:{id:string,art:string}[], groups:{id:string,shape?:string}[]};
type BrowserEditor = {
  starters:{list:Starter[], create:(name:string, starter:string)=>Model};
  codec:{pack:(model:Model)=>Map<string,string>, unpack:(files:Map<string,string>)=>Model};
  importCopy:()=>Promise<Model | null>;
  example:(model:Model, selected:string, leave:()=>void)=>void;
  edit:(model:Model, save:(model:Model)=>Promise<void>, leave:()=>void)=>void;
};

export function browser(element:HTMLElement, editor:BrowserEditor) {
  const kit = new URLSearchParams(location.search).get('kit');
  if (kit==='appearance') {
    element.hidden=true;
    const story=editor.starters.create('Midnight Express','story');
    const art:Record<string,string>={tess:'4',ori:'8',depot:'6',platform:'5',ticket:'17'};
    for(const entity of story.objects)entity.art=art[entity.id]||'';
    for(const group of story.groups)group.shape=group.id==='places'?'square':group.id==='items'?'diamond':'circle';
    editor.example(story,'tess',()=>location.replace('?kit'));
    return;
  }
  if (kit==='inspector'||kit==='api') {
    const api=kit==='api';
    const model = api?editor.starters.create('Ferry services','architecture'):editor.starters.create('Temporary database','database');
    element.hidden = true;
    editor.example(model,api?'booking':'orders-user',()=>location.replace('?kit'));
    return;
  }
  if (kit!==null) {
    document.title = 'UI kit · LORE';
    element.hidden = false;
    createRoot(element).render(kit==='entity'?<Playground dialog={document.querySelector<HTMLDialogElement>('#dialog')!}/>:<Catalog/>);
    return;
  }

  const content = (model:Model)=>{
    const groups = model.groups.length, entities = model.objects.length;
    return {
      name:model.title,
      detail:groups+' '+(groups===1?'category':'categories')+' · '+entities+' '+(entities===1?'entity':'entities'),
      files:editor.codec.pack(model)
    };
  };
  function showHome() {
    document.title = 'Home · LORE';
    element.hidden = false;
    function edit(project:Summary, model:Model) {
      unmount();
      element.hidden = true;
      editor.edit(model, async next=>{
        project = await drafts.save(project,content(next));
      }, showHome);
    }
    async function create(model:Model, starter:string) {
      const record = content(model);
      const validated = editor.codec.unpack(record.files);
      edit(await drafts.create(record,starter), validated);
    }
    const unmount = mount(element,{
      starters:editor.starters.list,
      location:'This browser',showKit:()=>location.assign('?kit'),
      list:drafts.list,
      star:drafts.star,
      async open(id) {
        const {project,files} = await drafts.open(id);
        edit(project,editor.codec.unpack(files));
      },
      create:(name,starter)=>create(editor.starters.create(name,starter),starter),
      async importFolder() {
        const model = await editor.importCopy();
        if (model) await create(model,'import');
      }
    });
  }
  showHome();
}

export { applyColumn, columnData, commitCell, mountColumns, mountApi, mountInspector, mountGraphSettings, showEntity, showSchema, showCollection, showArticle, showAppearance } from '../editor/main';
