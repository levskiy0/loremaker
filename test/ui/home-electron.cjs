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
  dialog.showOpenDialog=async()=>{
    const root=globalThis.selection;
    globalThis.selection=null;
    return {canceled:!root,filePaths:root?[root]:[]};
  };
  dialog.showMessageBoxSync=()=>globalThis.discard?1:0;
  dialog.showErrorBox=(_,message)=>{throw Error(message)};
  shell.openExternal=async()=>{};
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
  const {readProject}=require('../../core/project.cjs');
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
  const button=name=>page.getByRole('button',{name,exact:true});
  const row=name=>page.getByRole('listitem').getByRole('button',{name,exact:true});
  const title=name=>expect(page.locator('#projectName')).toHaveText(name);
  async function action(id){
    await page.locator('#projectButton').click();
    await page.locator('#'+id).click();
  }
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
    await start('Blank project','Forest');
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

    await pick(first);
    await start('Database','Orders');
    await expect(page.getByRole('alert')).toContainText(/empty folder/i);
    expect((await readProject(first)).model.title).toBe('森 🌲');
    await pick(second);
    await button('Create project').click();
    await title('Orders');
    await expect(page.locator('#viewport')).toContainText('users');
    await rename('Sales');
    await action('saveFile');
    await expect(page.locator('#folderStatus')).toContainText('saved');
    expect((await readProject(second)).model.title).toBe('Sales');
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
    await fs.writeFile(path.join(second,'project.md'),'<!-- LORE 1 · project -->\n# Updated\n');
    await title('Updated');
    await home();
    await expect(readPreview()).rejects.toThrow();
    expect(await page.evaluate(()=>loreDesktop.load())).toBeNull();
    expect(errors).toEqual([]);
    console.log('Explicit project, MCP, preview and watcher lifetime passed');
  }finally{
    if(app)await close();
    await fs.rm(dir,{recursive:true,force:true});
  }
}
