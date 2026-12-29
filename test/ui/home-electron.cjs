const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');

// Install the native boundary doubles before the real app starts, even on a failing run.
if(process.versions.electron){
  const {app,dialog,shell}=require('electron');
  const profile=app.commandLine.getSwitchValue('user-data-dir');
  if(!profile||profile!==process.env.LORE_TEST_PROFILE)throw Error('Missing isolated profile');
  app.setPath('userData',profile);
  app.setPath('sessionData',profile);
  app.setAppPath(path.resolve(__dirname,'../..'));
  app.on('browser-window-created',(_,win)=>{win.show=()=>{}});
  globalThis.unexpectedNetwork=[];
  app.whenReady().then(()=>{
    require('electron').session.defaultSession.webRequest.onBeforeRequest((details,respond)=>{
      const protocol=new URL(details.url).protocol;
      const cancel=!['file:','data:','blob:','about:','devtools:'].includes(protocol);
      if(cancel)globalThis.unexpectedNetwork.push(protocol);
      respond({cancel});
    });
  });
  dialog.showOpenDialog=async()=>{
    const root=globalThis.selection;
    globalThis.selection=null;
    return {canceled:!root,filePaths:root?[root]:[]};
  };
  dialog.showMessageBoxSync=()=>globalThis.discard?1:0;
  dialog.showErrorBox=(_,message)=>{throw Error(message)};
  shell.openExternal=async()=>{};
  // Simulate a concurrent edit after the first rename, then fail the second one.
  const rename=fs.rename;
  fs.rename=async(from,to)=>{
    const root=globalThis.interruptCopy;
    if(root&&to.startsWith(root+path.sep)&&path.basename(to)==='category.md'){
      globalThis.interruptCopy=null;
      await fs.appendFile(path.join(root,'project.md'),'Concurrent edit\n');
      throw Error('Could not rename '+to);
    }
    return rename(from,to);
  };
  // Hold a real disk read in the test process until the editor has moved on.
  const storage=require('../../core/project.cjs');
  const read=storage.readProject;
  storage.readProject=async root=>{
    const delay=globalThis.delayRead;
    globalThis.delayRead=false;
    const project=await read(root);
    if(delay)await new Promise(resume=>{globalThis.resumeRead=resume});
    return project;
  };
  require('../../desktop/main.cjs');
}else{
  run().catch(error=>{console.error(error);process.exitCode=1});
}

async function run(){
  const {_electron,expect}=require('playwright/test');
  const {readProject,writeProject}=require('../../core/project.cjs');
  const Lore=require('../../prototype/lore.js');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'lore-desktop-'));
  const profile=path.join(dir,'profile'), first=path.join(dir,'one'), second=path.join(dir,'two');
  const copy=path.join(dir,'copy');
  let app, page;
  const errors=[];
  async function launch(...args){
    app=await _electron.launch({
      args:[__filename,'--user-data-dir='+profile,...args],
      env:{...process.env,LORE_TEST_PROFILE:profile}
    });
    expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(profile);
    page=await app.firstWindow();
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(5000);
  }
  async function close(){
    await app.evaluate(()=>{globalThis.discard=true});
    await app.close();
    app=null;
  }
  const pick=root=>app.evaluate((_,folder)=>{globalThis.selection=folder},root);
  async function partialCopy(folder,submit,warning){
    const destination=path.join(dir,folder);
    await fs.mkdir(destination);
    await app.evaluate((_,root)=>{globalThis.selection=globalThis.interruptCopy=root},await fs.realpath(destination));
    const told=await submit();
    if(warning)await expect(warning).toContainText(/inspect.*folder/i);
    else expect(told).toMatch(/inspect.*folder/i);
    expect(warning?await warning.textContent():told).not.toContain(dir);
    expect(await fs.readFile(path.join(destination,'project.md'),'utf8')).toContain('Concurrent edit');
  }
  const button=name=>page.getByRole('button',{name,exact:true});
  const row=name=>page.getByRole('listitem').getByRole('button',{name,exact:true});
  const title=name=>expect(page.locator('#projectName')).toHaveText(name);
  async function action(id){
    await page.locator('#projectButton').click();
    await page.locator('#'+id).click();
  }
  const projectCommand=label=>app.evaluate(({Menu},label)=>Menu.getApplicationMenu().items.find(m=>m.label==='Project')
    .submenu.items.find(m=>m.label===label).click(),label);
  async function delayedReload(){
    await app.evaluate(()=>{globalThis.delayRead=true;globalThis.resumeRead=null});
    await page.locator('#reloadProject').evaluate(button=>{
      const reload=button.onclick;
      button.onclick=()=>{window.reloaded=reload()};
    });
    await action('reloadProject');
    await expect.poll(()=>app.evaluate(()=>!!globalThis.resumeRead)).toBe(true);
    return async()=>{
      await app.evaluate(()=>globalThis.resumeRead());
      await page.evaluate(()=>window.reloaded);
    };
  }
  async function home(){
    await page.locator('#goHome').click();
    await expect(page.getByRole('heading',{name:'Recent projects'})).toBeVisible();
    await expect(page.locator('#viewport')).toBeHidden();
  }
  async function start(starter,name){
    await button(starter).click();
    await page.getByLabel('Project name').fill(name);
    await button('Create project').click();
  }
  async function rename(name){
    await action('source');
    await page.locator('[data-path="project.md"]').click();
    const md=page.locator('#md');
    await md.fill((await md.inputValue()).replace(/^# .+$/m,'# '+name));
    await button('Apply').click();
    await title(name);
  }
  try{
    for(const folder of [profile,first,second,copy])await fs.mkdir(folder);
    await launch();
    await expect(page.getByText('Recent projects',{exact:true})).toBeVisible();
    await expect(page.getByText('No recent projects')).toBeVisible();
    expect(await fs.readdir(profile)).not.toContain('Projects');
    await button('Open folder').click();
    await expect(button('Open folder')).toBeEnabled();
    await expect(page.getByText('No recent projects')).toBeVisible();
    expect(await page.evaluate(()=>loreDesktop.load())).toBeNull();
    await expect(page.evaluate(()=>loreDesktop.openRecent('unknown-id'))).rejects.toThrow(/UNKNOWN/);
    await expect(page.evaluate(()=>loreDesktop.mcp())).rejects.toThrow(/Open a project/);
    await button('New project').click();
    await start('Legacy blank (v1)','Forest');
    await expect(button('Create project')).toBeEnabled();
    await expect(page.getByLabel('Project name')).toHaveValue('Forest');
    await pick(first);
    await button('Create project').click();
    await title('Forest');
    expect(await fs.readdir(first)).toEqual(['project.md']);
    await rename('森 🌲');
    await page.locator('#goHome').click();
    await expect(page.locator('main')).toHaveJSProperty('inert',false);
    await title('森 🌲');
    expect((await readProject(first)).model.title).toBe('Forest');
    await action('saveFile');
    await expect(page.locator('#folderStatus')).toContainText('saved');
    expect((await readProject(first)).model.title).toBe('森 🌲');
    await home();
    await button('Star 森 🌲').click();
    await expect(button('Unstar 森 🌲')).toBeVisible();
    console.log('Clean Home startup, cancellation, blank creation, dirty guard and save passed');

    // Projects in the first format are made by the host for older workflows.
    const legacy=kind=>page.evaluate(kind=>loreDesktop.create('Orders',kind).then(()=>'',error=>error.message),kind);
    await pick(first);
    expect(await legacy('legacy:database')).toMatch(/empty folder/i);
    expect((await readProject(first)).model.title).toBe('森 🌲');
    await partialCopy('interrupted-create',()=>legacy('legacy:database'));
    await pick(second);
    expect(await legacy('legacy:database')).toBe('');
    await page.reload();
    await title('Orders');
    await expect(page.locator('#viewport')).toContainText('users');
    await page.locator('#details').click();
    const sql=page.getByRole('combobox',{name:'Type for users.id',exact:true});
    const dirty=async value=>{
      if(process.platform==='darwin'){
        await expect.poll(()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isDocumentEdited())).toBe(value);
      }
      await expect(page.locator('#projectButton')).toHaveClass(value?/hasChanges/:/^(?!.*hasChanges)/);
    };
    await sql.fill('cancelled');
    await dirty(true);
    await sql.press('Escape');
    await dirty(false);
    await expect(sql).toHaveValue('BIGINT');
    await sql.fill('INT8');
    await dirty(true);
    await projectCommand('Save');
    await dirty(false);
    await expect(sql).toBeFocused();
    expect((await readProject(second)).model.values).toContainEqual({owner:'users-id',key:'sqlType',value:'INT8'});
    const columnName=page.getByRole('textbox',{name:'Name for users.id',exact:true});
    await columnName.fill(' ');
    await projectCommand('Project files');
    await expect(columnName).toHaveAttribute('aria-invalid','true');
    await expect(columnName).toBeFocused();
    await expect(page.getByRole('dialog')).toBeHidden();
    await columnName.press('Escape');
    await expect(columnName).toHaveValue('users.id');
    await sql.fill('INTEGER');
    await projectCommand('Project files');
    await page.locator('[data-path$="/users-id.md"]').click();
    await expect(page.locator('#md')).toHaveValue(/INTEGER/);
    await button('Apply').click();
    await expect(sql).toHaveValue('INTEGER');
    expect((await readProject(second)).model.values).toContainEqual({owner:'users-id',key:'sqlType',value:'INT8'});
    console.log('Native Project files applies focused edits to the draft and stops on invalid cells');
    await page.locator('#close').click();
    console.log('Native dirty indicator tracks pending column text, cancellation and menu Save');
    await page.locator('#viewport').getByRole('button',{name:'users',exact:true}).press('Shift+F10');
    await page.getByRole('menuitem',{name:'Edit'}).click();
    const entity = page.getByRole('dialog',{name:'Edit entity'});
    await expect(entity.locator('select')).toHaveCount(0);
    const category = entity.getByRole('combobox',{name:'Category'});
    await category.click();
    await expect(entity.getByRole('searchbox')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(category).toBeFocused();
    const customize=entity.getByRole('button',{name:'Edit category attributes'});
    await customize.click();
    const schema=page.getByRole('dialog',{name:'Categories and attributes'});
    await expect(schema.getByRole('combobox',{name:'Category'})).toHaveText('Tables');
    await schema.getByRole('button',{name:'Add attribute'}).click();
    await expect(page.getByRole('dialog').getByRole('combobox',{name:'Value type'})).toHaveText('Text');
    await page.keyboard.press('Escape');
    await expect(schema.getByRole('button',{name:'Add attribute'})).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(customize).toBeFocused();
    await entity.getByRole('textbox',{name:'Description'}).fill('One record per customer.');
    await entity.getByRole('button',{name:'Save',exact:true}).click();
    await expect(page.locator('#projectButton')).toHaveClass(/hasChanges/);
    await rename('Sales');
    await action('saveFile');
    await expect(page.locator('#folderStatus')).toContainText('saved');
    expect((await readProject(second)).model.title).toBe('Sales');
    expect((await readProject(second)).model.objects.find(o=>o.id==='users').description).toBe('One record per customer.');
    await home();
    await expect(page.getByRole('listitem')).toHaveCount(2);
    await close();
    await launch();
    await expect(button('Unstar 森 🌲')).toBeVisible();
    await expect(page.getByRole('listitem').first()).toContainText('Sales');
    await row('Sales').click();
    await title('Sales');
    const finishPrevious=await delayedReload();
    await home();
    await row('森 🌲').click();
    await title('森 🌲');
    await finishPrevious();
    expect(await page.locator('#projectName').textContent()).toBe('森 🌲');
    expect((await page.evaluate(()=>loreDesktop.mcp())).mcpServers.lore.args.at(-1)).toBe(await fs.realpath(first));
    const finishBeforeEdit=await delayedReload();
    await rename('Not saved');
    await finishBeforeEdit();
    expect(await page.locator('#projectName').textContent()).toBe('Not saved');
    await expect(page.locator('#projectButton')).toHaveClass(/hasChanges/);
    console.log('Delayed manual reloads preserve the current project and subsequent edits');
    await app.evaluate(()=>{globalThis.discard=true});
    await home();
    expect((await readProject(first)).model.title).toBe('森 🌲');
    await app.evaluate(()=>{globalThis.discard=false});
    await fs.rename(first,first+'-offline');
    await row('森 🌲').click();
    await expect(page.getByRole('alert')).toContainText(/Open folder/);
    await expect(page.getByRole('alert')).not.toContainText(dir);
    expect(await page.evaluate(()=>loreDesktop.load())).toBeNull();
    await pick(second);
    await button('Open folder').click();
    await title('Sales');
    await partialCopy('interrupted-save',()=>action('saveAs'),page.getByRole('dialog'));
    await button('Close').click();
    await title('Sales');
    expect((await page.evaluate(()=>loreDesktop.load())).name).toBe('two');
    console.log('Interrupted Create and Save As warn about remaining files without exposing paths');
    await pick(copy);
    await action('saveAs');
    await expect(page.locator('#folderStatus')).toContainText('copy');
    expect((await readProject(copy)).model.title).toBe('Sales');
    await rename('Draft in a missing folder');
    await fs.rename(copy,copy+'-offline');
    await action('saveFile');
    const error=page.getByRole('dialog');
    await expect(error).toBeVisible();
    await expect(error).not.toContainText(dir);
    await expect(error.locator('p').first()).toContainText(/folder/i);
    await expect(button('Download ZIP')).toBeVisible();
    await title('Draft in a missing folder');
    await close();
    console.log('Template creation, star persistence, reopening, missing folders and Save As passed');

    await launch('--project',second);
    await title('Sales');
    const config=await page.evaluate(()=>loreDesktop.mcp());
    expect(config.mcpServers.lore.args.at(-1)).toBe(await fs.realpath(second));
    const url=new URL(await page.evaluate(()=>loreDesktop.browser()));
    const readPreview=()=>fetch(url.origin+'/api/project',{headers:{Authorization:'Bearer '+url.hash.slice(1)}});
    expect((await (await readPreview()).json()).name).toBe('two');
    await pick(dir);
    await action('openFile');
    await expect(page.getByRole('dialog')).toContainText('project.md');
    await button('Close').click();
    await title('Sales');
    expect((await readPreview()).status).toBe(200);
    const before=await page.evaluate(()=>loreDesktop.list());
    const {model,revision}=await readProject(second);
    model.title='Updated';
    model.groups.push({id:'notes',name:'Notes',single:'Note',color:'#84c1f3'});
    model.objects.push({id:'new',name:'Review',group:'notes'});
    await writeProject(second,{revision,files:[...Lore.pack(model)]});
    await title('Updated');
    await home();
    const after=await page.evaluate(()=>loreDesktop.list());
    expect(after).toEqual([{...before[0],name:'Updated',detail:'3 categories · 6 entities'},...before.slice(1)]);
    await expect(row('Updated')).toBeVisible();
    console.log('External edits refresh the Home summary without changing recency');
    await expect(readPreview()).rejects.toThrow();
    expect(await page.evaluate(()=>loreDesktop.load())).toBeNull();
    expect(errors).toEqual([]);
    console.log('Explicit project, MCP, preview and watcher lifetime passed');
    const api=path.join(dir,'api');
    await fs.mkdir(api);
    await pick(api);
    expect(await page.evaluate(()=>loreDesktop.create('Method edits','legacy:architecture').then(()=>'',error=>error.message))).toBe('');
    await page.reload();
    await title('Method edits');
    await page.locator('#wikiMode').click();
    const article=page.locator('#article'), editor=page.locator('#wikiEditor');
    await article.locator('.la-method').filter({hasText:'POST'}).click();
    await article.getByRole('button',{name:'Edit',exact:true}).click();
    await editor.locator('#entity-tags').fill('release');
    const saved=page.locator('#projectButton:not(.hasChanges)');
    await expect(saved).toHaveCount(0);
    await projectCommand('Save');
    await expect(editor).toHaveCount(0);
    await expect(saved).toHaveCount(1);
    expect((await readProject(api)).model.objects.find(o=>o.id==='create-booking').tags).toBe('release');
    await article.getByRole('button',{name:'Edit',exact:true}).click();
    await button('Expand Request body').click();
    const code=page.getByRole('dialog',{name:'Request body'}).getByRole('textbox');
    await code.focus();
    await code.press('ControlOrMeta+a');
    const payload='{"ref":9007199254740993}';
    await page.keyboard.insertText(payload);
    await expect(saved).toHaveCount(0);
    await projectCommand('Save');
    await expect(editor).toHaveCount(0);
    await expect(saved).toHaveCount(1);
    expect((await readProject(api)).model.values.find(v=>v.owner==='create-booking'&&v.key==='requestBody').value).toBe(payload);
    expect(errors).toEqual([]);
    console.log('Native Project Save writes unfinished tags and expanded CodeMirror edits to disk');
  }finally{
    if(app)await close();
    await fs.rm(dir,{recursive:true,force:true});
  }
}
