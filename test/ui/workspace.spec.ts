import {test,expect,studio,readSaved} from './session';
import {mkdir,mkdtemp,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

test('workspace links keep stable identities across projects, relinking and detachment',async({},info)=>{
  const host=info.project.name as 'browser'|'electron';
  const base=await realpath(await mkdtemp(join(tmpdir(),'lore-linked-')));
  const root=join(base,'primary'),target=join(base,'remote'),moved=join(base,'moved');
  const old=process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR=join(base,'state');
  async function put(folder:string,kind:string,id:string,name:string,extra={}){
    const doc={lore:2,kind,id,name,body:'',...extra};
    const file=join(folder,pathFor(doc));
    await mkdir(join(file,'..'),{recursive:true});
    await writeFile(file,formatDoc(doc));
  }
  try {
    for(const folder of [root,target]){
      const local=folder===root;
      await put(folder,'project',local?'a':'b',local?'Origin':'Destination',{body:'Project article'});
      await put(folder,'category','items','Items');
      await put(folder,'entity','seat',local?'Local seat':'Remote seat',{category:'items',body:local?'Local article':'遠い記事\n'+'a'.repeat(90000)+'last section'});
    }
    await put(root,'relation','link','Link',{source:'entity',target:['entity','project']});
    const server=await studio({host,root,workspace:[target]});
    const {page,pick,app}=server;
    const click=async(name:string)=>page.getByRole('button',{name,exact:true}).click();
    const choose=async(label:string,name:string)=>{
      await page.getByRole('combobox',{name:label,exact:true}).click();
      await page.getByRole('option',{name,exact:true}).click();
    };
    try{
      if(host==='browser'){
        await page.setViewportSize({width:390,height:844});
        await click('Show structure');
      }
      await click('Workspace');
      if(app){
        await pick(target);
        await click('Attach project');
      }else await expect(page.getByRole('button',{name:'Attach project'})).toHaveCount(0);
      await click('Link Destination');
      await expect(page.getByRole('button',{name:'Unlink Destination'})).toBeVisible();
      const manifest=parseDoc('project.md',await readSaved(join(root,'project.md')));
      expect(manifest.links).toEqual([{project:'b',id:'b'}]);
      expect(manifest.body).toBe('Project article');
      await click('Open Destination');
      await expect(page.getByRole('dialog')).toContainText('Destination');
      await expect(page.getByRole('dialog')).toContainText('Project article');
      await page.getByRole('dialog').getByRole('button',{name:'Back'}).click();
      if(app){
        await expect(page.getByRole('button',{name:'Relink Destination'})).toBeVisible();
        await rename(target,moved);
        await pick(moved);
        await click('Relink Destination');
        await expect(page.getByRole('dialog')).toContainText('Destination');
      }
      await click('Close');
      await page.locator('[data-entity="seat"]').first().click();
      await click('Add relation');
      await choose('Relation type','Link');
      await choose('Target','From another project…');
      await choose('Target project','Destination');
      await choose('Target','Remote seat');
      const remote=page.getByRole('region',{name:'Links to other projects'}).locator('.li-row');
      await expect(remote).toContainText('Remote seat');
      await expect(remote).toContainText('Link · Destination · Weight 3');
      const entity='categories/items/objects/seat.md';
      await expect.poll(async()=>parseDoc(entity,await readSaved(join(root,entity))).relations?.[0]?.target).toEqual({project:'b',id:'seat'});
      const requests:string[]=[];
      page.on('request',request=>{
        if(request.url().endsWith('/api/v2/query'))requests.push(request.postDataJSON().type);
      });
      await click('Edit relation to Remote seat');
      await expect(page.getByRole('combobox',{name:'Target',exact:true})).toContainText('Remote seat');
      if(!app)expect([...new Set(requests.filter(type=>['workspaceResolve','workspaceLabels'].includes(type)))]).toEqual(['workspaceLabels']);
      await choose('Target','From another project…');
      await expect(page.getByRole('combobox',{name:'Target project'})).toContainText('Destination');
      await choose('Target project','This project');
      const chooser=page.getByRole('dialog',{name:'Choose target in This project'});
      await expect(chooser).toContainText('Current target · Remote seat');
      await expect(chooser.getByRole('combobox',{name:'Target'})).not.toContainText('Remote seat');
      await click('Cancel target change');
      await expect(page.getByRole('combobox',{name:'Target project'})).toContainText('Destination');
      await expect(page.getByRole('combobox',{name:'Target',exact:true})).toContainText('Remote seat');
      await remote.click();
      const drawer=page.getByRole('dialog');
      await expect(drawer).toContainText('遠い記事');
      await expect(drawer).toContainText('Destination');
      await expect(drawer).not.toContainText('Local article');
      await expect(drawer).not.toContainText(base);
      await click('Next article section');
      await expect(drawer.getByRole('button',{name:'Previous article section'})).toBeVisible();
      await put(app?moved:target,'entity','seat','Updated remote',{category:'items',body:'Revised article'});
      await click('Refresh target');
      await expect(drawer).toContainText('Revised article');
      await expect(drawer).toContainText('Updated remote');
      // On a wide screen this panel takes the place of the record, which waits
      // behind it and is up to date when it comes back.
      await expect(page.getByRole('region',{name:'Links to other projects',includeHidden:true}).locator('.li-row')).toContainText('Updated remote');
      if(app){
        // The browser launched by the desktop shares this workspace, including revocation.
        await app.evaluate(({shell})=>{shell.openExternal=async url=>{(globalThis as any).browserURL=url}});
        await page.evaluate(()=>window.loreDesktop!.browser());
        const {origin,hash}=new URL(await app.evaluate(()=> (globalThis as any).browserURL));
        const post=async(body:unknown)=>fetch(origin+'/api/v2/query',{method:'POST',headers:{
          Authorization:'Bearer '+hash.slice(1), Origin:origin,'Content-Type':'application/json'
        },body:JSON.stringify(body)}).then(r=>r.json());
        const query={type:'workspaceResolve',ref:{project:'b',id:'seat'}};
        expect((await post(query)).resolved.name).toBe('Updated remote');
        await post({type:'workspaceDetach',project:'b'});
        await expect(drawer).not.toContainText('Revised article');
        await click('Close');
      }else{
        await click('Close');
        await click('Show structure');
        await click('Workspace');
        await click('Detach Destination');
        await click('Close');
      }
      await expect(remote).toContainText('Unavailable');
      await expect(remote).not.toContainText('Updated remote');
      await expect(page.getByRole('heading',{name:'Local seat'})).toBeVisible();
      expect(parseDoc('project.md',await readSaved(join(root,'project.md'))).links).toEqual(manifest.links);
    }finally{await server.close()}
  }finally{
    if(old===undefined)delete process.env.LORE_STATE_DIR;else process.env.LORE_STATE_DIR=old;
    await rm(base,{recursive:true,force:true});
  }
});

test('a saved reference attribute opens the other project and invalid data stays in review',async({},info)=>{
  const host=info.project.name as 'browser'|'electron';
  const base=await realpath(await mkdtemp(join(tmpdir(),'lore-attribute-')));
  const root=join(base,'primary'),target=join(base,'remote');
  const old=process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR=join(base,'state');
  const entityPath='categories/items/objects/seat.md';
  try {
    for(const folder of [root,target]){
      const local=folder===root;
      const docs=[
        {kind:'project',id:local?'a':'b',name:local?'Origin':'Destination'},
        ...(local?[{kind:'category',id:'base',name:'Base',attributes:[
          {key:'home',name:'Home',type:'reference',target:'project',default:{project:'b',id:'b'}}
        ]}]:[]),
        {kind:'category',id:'items',name:'Items',...(local?{parent:'base'}:{}),attributes:local?[
          {key:'upstream',name:'Upstream',type:'reference'},
          {key:'legacy',name:'Legacy',type:'reference'}]:[]},
        {kind:'entity',id:'seat',name:local?'Local seat':'Remote seat',category:'items',
          attributes:local?{legacy:'seat'}:{},body:local?'Local article':'External article'}
      ];
      for(const value of docs){
        const doc={lore:2,body:'',...value};
        const file=join(folder,pathFor(doc));
        await mkdir(join(file,'..'),{recursive:true});
        await writeFile(file,formatDoc(doc));
      }
    }
    const server=await studio({host,root,workspace:[target]});
    const {page,pick,app}=server;
    const click=async(name:string)=>page.getByRole('button',{name,exact:true}).click();
    const choose=async(name:string,option:string)=>{
      await page.getByRole('combobox',{name,exact:true}).click();
      await page.getByRole('option',{name:option,exact:true}).click();
    };
    try{
      if(app){
        await pick(target);
        await click('Workspace');
        await click('Attach project');
        await expect(page.getByRole('button',{name:'Open Destination'})).toBeVisible();
        await click('Close');
      }
      await page.locator('[data-entity="seat"]').first().click();
      const table=page.getByRole('table',{name:'Properties'});
      await expect(table.getByRole('row').filter({hasText:'Legacy'})).toContainText('Needs review');
      await choose('Upstream','From another project…');
      await choose('Upstream project','Destination');
      await choose('Upstream','Remote seat');
      await click('Done');
      await expect.poll(async()=>parseDoc(entityPath,await readSaved(join(root,entityPath))).attributes)
        .toEqual({legacy:'seat',upstream:{project:'b',id:'seat'}});
      await click('Close inspector');
      await page.locator('[data-entity="seat"]').first().click();
      await expect(table.getByRole('row').filter({hasText:'Home'})).toContainText('Destination');
      await click('Open Destination');
      await expect(page.getByRole('dialog')).toContainText('Destination');
      await click('Close');
      await click('Open Remote seat');
      const drawer=page.getByRole('dialog');
      await expect(drawer).toContainText('External article');
      await expect(drawer).not.toContainText('Local article');
      await click('Close');
      await expect(page.getByText('Needs review',{exact:false})).toHaveCount(1);
      await expect(page.getByRole('combobox',{name:'Upstream',exact:true})).toContainText('Remote seat');
    }finally{await server.close()}
  }finally{
    if(old===undefined)delete process.env.LORE_STATE_DIR;else process.env.LORE_STATE_DIR=old;
    await rm(base,{recursive:true,force:true});
  }
});
