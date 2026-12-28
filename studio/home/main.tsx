import { createRoot } from 'react-dom/client';
import { Home } from './Home';
import { drafts, type HomeAdapter, type Starter, type Summary } from './library';
import './home.css';

export { Home };
export function mount(element:HTMLElement, adapter:HomeAdapter) {
  const root = createRoot(element);
  root.render(<Home adapter={adapter}/>);
  return ()=>root.unmount();
}

// The Home component and its host adapter are independent of the v1 editor.
type Model = {title:string, objects:unknown[], groups:unknown[]};
type BrowserEditor = {
  starters:{list:Starter[], create:(name:string, starter:string)=>Model};
  codec:{pack:(model:Model)=>Map<string,string>, unpack:(files:Map<string,string>)=>Model};
  importCopy:()=>Promise<Model | null>;
  edit:(model:Model, save:(model:Model)=>Promise<void>, leave:()=>void)=>void;
};

export function browser(element:HTMLElement, editor:BrowserEditor) {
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
      location:'This browser',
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
