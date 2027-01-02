import {test,expect,onGraph,studio,readSaved} from './session';
import {join} from 'node:path';
import {cp,mkdir,readFile,readdir,unlink,writeFile} from 'node:fs/promises';
const {formatDoc,parseDoc}=require('../../core/v2/document.cjs');

test('manifest only',async({fixture})=>{
  const {page,root,host}=fixture;
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const manifest=join(root,'project.md');
  const original=parseDoc('project.md',await readSaved(manifest));
  await expect(page.getByRole('button',{name:'Create category'})).toBeVisible();
  await expect(page.getByText('Sea of Glass')).toHaveCount(0);
  await expect(page.getByRole('tab',{name:'Quests'})).toHaveCount(0);
  expect(await fixture.markdownFiles()).toEqual(['project.md']);
  await expect(page.getByRole('complementary',{name:'Inspector'})).toHaveCount(0);
  await expect(button('Open project')).toHaveCount(host==='browser'?0:1);
  await button('Rename project').click();
  await page.getByLabel('Project name').fill('Река 青');
  await button('Save').click();
  await expect(button('Rename project')).toHaveText('Река 青');
  expect(parseDoc('project.md',await readSaved(manifest))).toEqual({...original,name:'Река 青'});
  if (host==='electron') {
    await button('Home').click();
    await page.getByRole('listitem').getByRole('button',{name:'Река 青',exact:true}).click();
    // Opened again, a project begins on its overview.
    await onGraph(page);
  } else {
    expect(new URL(page.url()).hash).toBe('');
    await page.reload();
  }
  await expect(button('Rename project')).toHaveText('Река 青');
  const dir=join(root,'categories','items');
  const file=join(dir,'objects','apple.md');
  await mkdir(join(dir,'objects'),{recursive:true});
  await writeFile(join(dir,'category.md'),formatDoc({lore:2,id:'items',kind:'category',name:'Items',body:''}));
  await writeFile(file,formatDoc({lore:2,id:'apple',category:'items',kind:'entity',name:'Apple',body:''}));
  await button('Apple').click();
  await expect(page.getByRole('complementary',{name:'Inspector'})).toBeVisible();
  await unlink(file);
  await expect(button('Apple')).toHaveCount(0);
  await expect(page.getByRole('complementary',{name:'Inspector'})).toHaveCount(0);
  await expect(button('Create category')).toBeVisible();
});

test('command palette and isolated kit',async({fixture:{page}})=>{
  const commands=page.getByRole('button',{name:'Search and commands'});
  await commands.click();
  await expect(page.getByRole('combobox',{name:'Search records and commands'})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(commands).toBeFocused();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox',{name:'Search records and commands'}).fill('kit');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading',{name:'Component catalog'})).toBeVisible();
  await page.getByRole('link',{name:'Back to project'}).click();
  await expect(page.getByRole('button',{name:'Create category'})).toBeVisible();
});

test('Home creates a private manifest or uses a chosen empty folder',async({fixture})=>{
  if (fixture.host==='browser') {
    await expect(fixture.page.getByRole('button',{name:'Create category'})).toBeVisible();
    const url=new URL(fixture.page.url());
    for (const path of ['/studio/host.js','/home/','/studio/assets/source.js','/api/v2/query']) {
      expect((await fixture.page.request.get(url.origin+path)).status()).toBe(403);
    }
    return;
  }
  const {page,profile,root}=fixture;
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('Home').click();
  await button('Blank project').click();
  await page.getByLabel('Project name').fill('Private');
  await button('Create project').click();
  await expect(button('Rename project')).toHaveText('Private');
  const projects=join(profile,'Projects');
  const [folder]=await readdir(projects);
  expect(await readdir(join(projects,folder))).toEqual(['project.md']);
  await button('Home').click();
  await button('Blank project').click();
  await page.getByLabel('Project name').fill('Explicit');
  await page.getByLabel('Choose an empty folder').check();
  const destination=join(root,'..','another');
  await mkdir(destination);
  await fixture.pick(destination);
  await button('Create project').click();
  await expect(button('Rename project')).toHaveText('Explicit');
  expect(await readdir(destination)).toEqual(['project.md']);
  expect(parseDoc('project.md',await readSaved(join(destination,'project.md'))).name).toEqual('Explicit');
  await button('Home').click();
  await expect(button('Star Private')).toBeVisible();
});

test('a stale rename preserves both the draft and the external project',async({fixture:{page,root}})=>{
  const file=join(root,'project.md');
  const manifest=parseDoc('project.md',await readSaved(file));
  const changed={...manifest,name:'Another editor',body:'文'.repeat(23000)+'\nKept.'};
  const title=page.getByRole('button',{name:'Rename project'});
  await expect(title).toBeEnabled();
  await title.click();
  const input=page.getByLabel('Project name');
  await input.fill('My unsaved title');
  await writeFile(file,formatDoc(changed));
  await expect(page).toHaveTitle('Another editor · LORE');
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('changed');
  await expect(input).toHaveValue('My unsaved title');
  expect(parseDoc('project.md',await readSaved(file))).toEqual(changed);
  await page.keyboard.press('Escape');
  await expect(title).toBeFocused();
  await title.click();
  await input.fill('Final title');
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(title).toHaveText('Final title');
  expect(parseDoc('project.md',await readSaved(file))).toEqual({...changed,name:'Final title'});
});

test('category creation survives repeat submit and keeps a stable ID for Unicode',async({fixture})=>{
  const {page,root}=fixture;
  const button=page.getByRole('button',{name:'Create category'});
  for(const width of [390,1024,1440]) {
    await page.setViewportSize({width,height:844});
    await expect(button).toBeInViewport({ratio:1});
    expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
  }
  await button.click();
  const name=page.getByRole('textbox',{name:'Category name'});
  await name.fill('Щука и 青');
  await name.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({hasText:'Щука и 青'})).toBeVisible();
  const files=await fixture.markdownFiles();
  expect(files).toHaveLength(2);
  const path=files.find(file=>file.endsWith('/category.md'))!;
  const doc=parseDoc(path,await readSaved(join(root,path)));
  expect(doc.name).toBe('Щука и 青');
  expect(path).toBe('categories/'+doc.id+'/category.md');
  await expect(page.getByRole('heading',{name:'No entities yet'})).toBeVisible();
  await expect(page.getByText('Create your first category to organize entities.')).toHaveCount(0);
  await expect(button).toBeVisible();
});

test('only a fresh desktop binding can read a second root, preview respects read-only grants',async({fixture})=>{
  const {host,page,root}=fixture;
  const file=await readFile(join(root,'project.md'));
  const {id}=parseDoc('project.md',file);
  await expect(page.getByRole('button',{name:'Create category'})).toBeVisible();
  if (host==='browser') {
    const readonly=await studio({host,root,cacheDir:fixture.cacheDir,grant:{principal:'reader',roots:{[id]:root},operations:['read'],
      allowedCategories:'*',allowedFields:'*',audiences:'*',epoch:1}});
    try {
      await expect(readonly.page.getByRole('heading',{name:'No entities yet'})).toBeVisible();
      await expect(readonly.page.getByRole('button',{name:'Create category'})).toHaveCount(0);
      await expect(readonly.page.getByRole('button',{name:'Rename project'})).toBeDisabled();
    } finally {await readonly.close();}
  } else {
    const other=join(root,'..','other');
    await mkdir(other);
    await writeFile(join(other,'project.md'),file);
    await fixture.pick(other);
    const stale=await page.evaluate(async()=>{
      const desktop=(window as any).loreDesktop;
      const old=desktop.v2;
      await desktop.open();
      return Promise.all([
        old.query({type:'manifest'}),old.commit({reviewId:'a'.repeat(64)}),desktop.load()
      ].map(call=>call.then(()=>false,()=>true)));
    });
    expect(stale).toEqual([true,true,true]);
    await page.evaluate(()=>(window as any).loreDesktop.render());
    await expect(page.getByRole('button',{name:'Create category'})).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>(window as any).loreDesktop.v2.query({type:'manifest'}).then((m:any)=>m.project,()=>null))).toBe(id);
    expect(await readFile(join(other,'project.md'))).toEqual(file);

    // Keep the old v2 document alive between the native picker and render.
    // Even a valid legacy payload must never reach the newly selected root.
    const legacy=join(root,'..','legacy');
    await cp('examples/approval',legacy,{recursive:true});
    const {readProject}=require('../../core/project.cjs');
    const {pack}=require('../../prototype/lore.js');
    const {model,revision}=await readProject(legacy);
    model.title='Rejected';
    const payload={revision,files:[...pack(model)]};
    await fixture.pick(legacy);
    const attempts=await page.evaluate(async payload=>{
      const desktop=(window as any).loreDesktop;
      const selected=await desktop.open();
      if(selected.version!==1||selected.files)throw Error('Expected a legacy handoff');
      const result:Record<string,boolean>={};
      for(const op of ['browser','save','saveAs','mcp','load','list','open','home']){
        try {await desktop[op](payload);result[op]=true}
        catch {result[op]=false}
      }
      return result;
    },payload);
    expect(attempts).toEqual({browser:false,save:false,saveAs:false,mcp:false,load:false,list:false,open:false,home:false});
    expect((await readProject(legacy)).revision).toBe(revision);
    await page.evaluate(()=>(window as any).loreDesktop.render());
    await expect(page.locator('#projectName')).toHaveText('Согласование закупки');
    expect(await page.evaluate(()=>(window as any).loreDesktop.load().then((project:any)=>project.name))).toBe('legacy');
    await fixture.pick(root);
    const retired=await page.evaluate(async()=>{
      const desktop=(window as any).loreDesktop;
      await desktop.open();
      return desktop.v2.query({type:'manifest'}).then(()=>false,()=>true);
    });
    expect(retired).toBe(true);
    await page.evaluate(()=>(window as any).loreDesktop.render());
    await expect(page.getByRole('button',{name:'Create category'})).toBeVisible();
  }
});
