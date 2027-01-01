import '@testing-library/jest-dom/vitest';
import {expect,test,vi} from 'vitest';
import {act,fireEvent,render,screen,within,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {ProjectShell} from '../../studio/ProjectShell';
import {connectHost,type Ref} from '../../studio/host';
import {ViewEditor} from '../../studio/views/ViewEditor';
import {resolveRenderer,resolveAppearance,type View} from '../../studio/views/registry';
import {placementKey,project,type Sheet} from '../../studio/views/Projection';

Object.assign(HTMLDialogElement.prototype,{
  showModal(this:HTMLDialogElement){this.open=true},
  close(this:HTMLDialogElement){this.open=false}
});
Object.assign(Element.prototype,{scrollIntoView(){}});

const ref={project:'demo',id:'lamp'};
const item={ref,name:'Свет',category:'tools'};
const placement={id:'p',ref};
const category={id:'tools',renderer:'frame'};
const graph={mode:'graph',layout:'force'};
const view=(renderer:string):View=>({...graph,rules:[{category:'tools',renderer}]});
const sheet:Sheet={id:'impact',view:graph,placements:[placement]};

test('same entity, three appearances',()=>{
  const entity={...item,body:'Первый свет',attributes:{brightness:10}};
  const bytes=()=>Buffer.from(JSON.stringify(entity));
  const beforeEntityBytes=bytes();
  const er=view('table');
  const architecture={...graph,rules:[{category:'tools',renderer:'card',zoomDetail:'compact'}]};
  const appearance=(id:string,view:View)=>project({nodes:[entity],edges:[]},{...sheet,id,view}).placements[0].appearance;
  expect(appearance('impact',graph).renderer.name).toBe('circle');
  expect(appearance('er',er).renderer).toEqual({name:'table',origin:'view'});
  expect(appearance('architecture',architecture)).toMatchObject({renderer:{name:'card'},zoomDetail:{name:'compact'}});
  const override=resolveRenderer({...placement,renderer:'icon'},er,category);
  expect(override.origin).toBe('placement');
  expect(override.name).toBe('icon');
  const afterReset=resolveRenderer(placement,er,category);
  expect(afterReset.name).toBe('table');
  const fallback=resolveRenderer(placement,view('retired'),category);
  expect(fallback.name).toBe('circle');
  expect(fallback.reason).toMatch(/unavailable/i);
  const afterEntityBytes=bytes();
  expect(afterEntityBytes).toEqual(beforeEntityBytes);
});

test('independent sources and incompatible renderers never depend on a category name',()=>{
  const inherited=resolveAppearance({...placement,zoomDetail:'compact'},
    {...graph,rules:[{category:'tools',children:'rows'},{category:'other',renderer:'card'}]},category);
  expect(inherited.renderer).toEqual({name:'frame',origin:'category'});
  expect(inherited.children).toEqual({name:'rows',origin:'view'});
  expect(inherited.zoomDetail).toEqual({name:'compact',origin:'placement'});
  expect(resolveRenderer(placement,view('widget'),category)).toMatchObject({name:'circle',reason:expect.stringMatching(/dashboard/i)});
  expect(resolveRenderer(placement,view('constructor'),category).name).toBe('circle');
});

test('scope by sheet and full authorized ref, keep collapsed child endpoints and omit navigation',()=>{
  const child={project:'demo',id:'little'};
  const second={project:'remote',id:'lamp'};
  const edge={id:'e',family:'relation',source:child,target:second};
  const window={nodes:[item,{ref:child},{ref:second}],edges:[edge,edge,{...edge,family:'navigation'}]};
  const saved={...sheet,placements:[
    {...placement,collapsed:true},{id:'p2',ref:child,parentPlacement:'p'},
    {id:'foreign',ref:second},{id:'again',ref,renderer:'card'},
    {id:'leak',ref:{project:'ungranted',id:'lamp'}}
  ]};
  const result=project(window,saved);
  expect(result.placements.map(p=>p.id)).toEqual(['p','foreign','again']);
  expect(result.placements.map(p=>p.ref)).toEqual([ref,second,ref]);
  expect(result.placements.map(p=>p.appearance.renderer.name)).toEqual(['circle','circle','card']);
  expect(result.proxies).toEqual([{placementId:'p',ref:child,slot:'header',proxy:true}]);
  expect(result.endpoints.map(endpoint=>endpoint.ref)).toEqual([ref,second,ref]);
  expect(result.edges).toEqual([edge]);
  expect(result.totals).toEqual({nodes:3,edges:1});
  expect(project(window,{...saved,id:'other'}).placements[0].key).not.toBe(result.placements[0].key);
  expect(project(window,{...sheet,placements:[]}).placements).toHaveLength(0);
});

test('caps the derived window, keeping placement keys stable regardless of order',()=>{
  const nodes=Array.from({length:830},(_,i)=>({ref:{...ref,id:'a'+i}}));
  const edges=Array.from({length:3010},(_,i)=>({id:'e'+i,family:'relation',source:nodes[0].ref,target:nodes[1].ref}));
  const window={nodes,edges,derive:true};
  const result=project(window,sheet);
  expect(result.totals).toEqual({nodes:800,edges:3000});
  expect(project({...window,nodes:[nodes[1],nodes[0]]},sheet).placements[1].key).toBe(result.placements[0].key);
});

test('a cyclic layout leaves each occurrence reachable instead of producing orphan proxies',()=>{
  const result=project({nodes:[item],edges:[]},{...sheet,placements:[
    {...placement,parentPlacement:'b',collapsed:true},{id:'b',ref,parentPlacement:'p',collapsed:true}
  ]});
  expect(result.endpoints.map(node=>node.placementId)).toEqual(['p','b']);
  expect(result.proxies).toEqual([]);
});

test('the appearance editor previews independently and never applies a disabled option by keyboard',async()=>{
  const user=userEvent.setup();
  const savedView={...graph,rules:[{category:'tools',renderer:'table'},{category:'other',renderer:'icon'}]};
  const other={id:'other',ref:{...ref,id:'other'},x:10,y:-9};
  const viewState={view:savedView,placements:[{...placement,renderer:'retired',asset:{collection:'art',id:'a'}},other]};
  const saves:unknown[]=[];
  const instance=render(<ViewEditor graph={viewState} item={item} placement={viewState.placements[0]}
    onSave={async next=>{saves.push(next)}} onClose={()=>{}}/>);
  try {
    const preview=screen.getByRole('group',{name:'Preview'});
    expect(preview).toHaveTextContent(/unavailable/i);
    expect(preview).toHaveTextContent('Circle');
    await user.click(screen.getByRole('button',{name:'Reset placement'}));
    expect(preview).toHaveTextContent('Table');
    const picker=screen.getByRole('combobox',{name:'Renderer'});
    picker.focus();
    await user.keyboard('{Enter}widget{Enter}');
    const options=screen.getByRole('listbox');
    expect(within(options).getByRole('option',{name:'Widget'})).toHaveAttribute('aria-disabled','true');
    expect(options).toHaveTextContent(/dashboard/i);
    await user.keyboard('{Escape}');
    await waitFor(()=>expect(picker).toHaveFocus());
    await user.keyboard('{Enter}frame{Enter}');
    expect(preview).toHaveTextContent('Frame');
    expect(saves).toHaveLength(0);
    expect(viewState.placements[0]).toMatchObject({renderer:'retired'});
    await user.click(screen.getByRole('button',{name:'Save'}));
    expect(saves).toEqual([{view:savedView,placements:[{...placement,renderer:'frame',asset:{collection:'art',id:'a'}},other]}]);
  } finally {instance.unmount()}
});

test('sparse overrides preserve automatic layout order',()=>{
  const other={ref:{...ref,id:'second'},category:'tools'};
  const result=project({nodes:[other,item],edges:[],derive:true},{...sheet,placements:[{...placement,renderer:'card'}]});
  expect(result.placements.map(p=>p.ref.id)).toEqual(['second','lamp']);
  expect(result.placements[1].appearance.renderer.name).toBe('card');
});

test('temporary verification preserves the staged editor but revoked access tears it down',async()=>{
  const revision='a'.repeat(64);
  const manifest={version:2,state:'ready',project:'demo',complete:true,revision,stale:false,editable:true};
  const project={lore:2,kind:'project',id:'demo',name:'Demo'};
  const category={lore:2,kind:'category',id:'tools',name:'Private tools'};
  let current=manifest;
  let release!:()=>void;
  const delayed=new Promise<void>(resolve=>{release=resolve});
  let publish:(event:unknown)=>void=()=>{};
  vi.stubGlobal('loreDesktop',{load:async()=>manifest,dirty:()=>{},onCommand:()=>()=>{},v2:{
    subscribe(fn:typeof publish){publish=fn;return ()=>{}},
    cancel:async()=>({cancelled:true}),
    query:async({type,requestId,ref}:{type:string,requestId:string,ref:Ref})=>{
      const page={requestId,revision,stale:false,complete:true,next:null,items:[],total:0};
      if(type==='manifest')return {...current,requestId};
      if(type==='page')return {...page,items:[item],total:1};
      if(type==='get'){
        const header=ref.id==='demo'?project:{lore:2,kind:'entity',id:ref.id,name:item.name,category:'tools'};
        return {...page,item:{...item,ref,kind:header.kind},header:current.editable?header:undefined};
      }
      if(type==='neighbors')return {...page,nodes:[item],edges:[]};
      if(type==='faces'){
        await delayed;
        return {...page,items:[{ref:item.ref,shape:'circle',category:category.id,categoryName:category.name,renderer:'frame'}]};
      }
      return {...page,types:{}};
    }
  }});
  const client=await connectHost();
  const instance=render(<ProjectShell client={client}/>);
  // These records are looked at on the graph, and a project opens on its overview.
  fireEvent.click(await screen.findByRole('button',{name:'Graph'}));
  async function change(update:Partial<typeof manifest>){
    current={...manifest,...update};
    await act(async()=>{publish(current)});
  }
  try{
    const user=userEvent.setup();
    await user.click(await screen.findByRole('button',{name:item.name}));
    const open=await screen.findByRole('button',{name:'Graph appearance'});
    expect(open).toBeDisabled();
    await act(async()=>release());
    await user.click(open);
    expect(screen.getByRole('group',{name:'Preview'})).toHaveTextContent('Frame');
    await user.click(screen.getByRole('switch',{name:'Fixed position'}));
    const x=screen.getByLabelText('X');
    await user.clear(x);
    await user.type(x,'17');
    await change({editable:false,complete:false,stale:true});
    expect(screen.getByRole('button',{name:'Save'})).toBeDisabled();
    await change({});
    expect(x).toHaveValue(17);
    expect(screen.getByRole('button',{name:'Save'})).toBeEnabled();
    await act(async()=>publish({...manifest,state:'offline',complete:false,revision:null}));
    expect(screen.queryByLabelText('X')).toBeNull();
    for(const name of ['Wiki','Back','Graph']){
      await user.click(screen.getByRole('button',{name}));
      expect(screen.queryByLabelText('X')).toBeNull();
    }
    await change({editable:false,complete:false,stale:true});
    expect(screen.queryByLabelText('X')).toBeNull();
    await change({});
    expect(screen.getByLabelText('X')).toHaveValue(17);
    expect(screen.getByRole('button',{name:'Save'})).toBeEnabled();
    await act(async()=>publish({...manifest,state:'offline',complete:false,revision:null}));
    await user.click(screen.getByRole('button',{name:'Wiki'}));
    await change({editable:false});
    expect(screen.queryByRole('dialog',{name:'Graph appearance'})).toBeNull();
    expect(screen.queryByText('Private tools')).toBeNull();
    await change({});
    await user.click(screen.getByRole('button',{name:'Graph'}));
    expect(screen.queryByLabelText('X')).toBeNull();
  }finally{instance.unmount();client.close();vi.unstubAllGlobals()}
});

test('a derived window preserves both explicit placements of one visible entity',()=>{
  const second={...placement,id:'second',renderer:'table',x:305,y:-170};
  const first={...placement,renderer:'icon',x:-310,y:-200};
  const scene=project({nodes:[item],edges:[],derive:true},{...sheet,placements:[first,second]});
  expect(scene.placements.map(p=>[p.id,p.x,p.y,p.appearance.renderer.name])).toEqual([
    ['p',-310,-200,'icon'],['second',305,-170,'table']
  ]);
  expect(new Set(scene.placements.map(p=>p.key)).size).toBe(2);
});

test('an explicit placement cannot steal a derived ID from a different ref',()=>{
  const other={ref:{...ref,id:'second'},category:'tools'};
  const result=project({nodes:[item,other],edges:[],derive:true},
    {...sheet,placements:[{id:'d-4-demo-lamp',ref:other.ref,renderer:'table'}]});
  expect(result.placements.map(p=>p.ref.id)).toEqual(['lamp','second']);
  expect(result.placements[1].appearance.renderer.name).toBe('table');
  expect(new Set(result.placements.map(p=>p.id)).size).toBe(2);
});

test('a collapsed view rule folds only its child placements',()=>{
  const child={project:'demo',id:'child'};
  const result=project({nodes:[item,{ref:child}],edges:[]},{...sheet,
    view:{...graph,rules:[{category:'tools',children:'collapsed'}]},
    placements:[placement,{id:'nested',parentPlacement:'p',ref:child},{id:'free',ref:child}]});
  expect(result.proxies).toEqual([{placementId:'p',ref:child,slot:'header',proxy:true}]);
  expect(result.endpoints.map(endpoint=>endpoint.placementId)).toEqual(['p','free']);
});

test('the kit demonstrates empty frames and persists repair of a missing renderer',async()=>{
  const {EmptyFrame,UnavailableRenderer}=await import('../../studio/kit/Kit.stories');
  const user=userEvent.setup();
  const instance=render(<EmptyFrame/>);
  try{
    const preview=()=>screen.getByRole('group',{name:'Preview'});
    expect(preview()).toHaveTextContent('Empty');
    instance.rerender(<UnavailableRenderer/>);
    expect(preview()).toHaveTextContent(/unavailable/i);
    await user.click(screen.getByRole('button',{name:'Reset placement'}));
    await user.click(screen.getByRole('button',{name:'Save'}));
    await user.click(screen.getByRole('button',{name:'Graph appearance'}));
    expect(preview()).not.toHaveTextContent(/unavailable/i);
  }finally{instance.unmount()}
});

test('a board shows the keys between two tables though their rows were never placed',()=>{
  const at=(id:string)=>({project:'demo',id}),row=(id:string,parent:string,order:number)=>({ref:at(id),name:id,category:'columns',parent,order});
  const tables=['users','orders'].map(id=>({ref:at(id),name:id,category:'tables'}));
  const rows=[row('users-id','users',1),row('orders-user','orders',2)];
  const edge={id:'fk',family:'relation' as const,type:'references',weight:1,source:at('orders-user'),target:at('users-id')};
  const board:Sheet={id:'er',view:graph,placements:tables.map(table=>({id:'at-'+table.ref.id,ref:table.ref}))};
  const frames=new Map(tables.map(table=>[placementKey('er','at-'+table.ref.id),{start:0,end:1,total:1,loaded:rows,visible:rows.filter(item=>item.parent===table.ref.id)} as never]));
  const scene=project({nodes:[...tables,...rows],edges:[edge],rows:frames},board);
  expect(scene.edges.map(item=>item.id)).toEqual(['fk']);
  // The rows stay inside their tables and never become cards of their own.
  expect(scene.placements.map(item=>item.ref.id)).toEqual(['users','orders']);
  // A row whose table is not on this board stays out.
  expect(project({nodes:[...tables,...rows],edges:[edge],rows:frames},{...board,placements:board.placements.slice(0,1)}).edges).toEqual([]);
});
