const { app, BrowserWindow, ipcMain, Menu, dialog, shell, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readProject, writeProject, snapshot, PartialRollbackError } = require('../core/project.cjs');
const { preview, watchProject } = require('../core/preview.cjs');
const { recents } = require('./recents.cjs');
const Lore = require('../prototype/lore.js');
const Starters = require('../prototype/starters.js');

app.setName('LORE');
const page = path.resolve(__dirname, '../prototype/index.html');
const history = recents(app.getPath('userData'),read);
const args = process.argv.slice(app.isPackaged?1:2);
const index = args.indexOf('--project');
let initial = index===-1 ? null : args[index+1];
let win, current, v2, unwatch, studio, dirty=false, busy=false;
let latestRead=0, selection=0;
function select(){
  initial=null;
  return ++selection;
}

function trusted(event){
  return win && !win.isDestroyed() && event.sender === win.webContents &&
    event.senderFrame === win.webContents.mainFrame && event.senderFrame.url === pathToFileURL(page).href;
}
function route(name, fn, exclusive=false){
  ipcMain.handle('project:'+name, async (event,...args)=>{
    if(!trusted(event)) throw Error('Untrusted project request.');
    if(exclusive&&busy)throw Error('Another project operation is in progress.');
    if(exclusive)busy=true;
    try{return await fn(...args)}
    catch(error){
      if(name.startsWith('v2:'))throw Error(error.code || 'SESSION_FAILED');
      // Filesystem errors can include absolute paths. Keep those inside the host.
      if(error.code||error.path||(current&&error.message.includes(current)))
        throw Error('Could not access local files. Check the folder location and permissions.');
      throw error;
    }finally{if(exclusive)busy=false}
  });
}
function command(id){ if(win&&!win.isDestroyed())win.webContents.send('project:command',id) }
function confirmDiscard(){
  return !dirty || dialog.showMessageBoxSync(win,{
    type:'warning',buttons:['Cancel','Discard changes'],defaultId:0,cancelId:0,
    message:'Discard unsaved changes?',detail:'Your latest edits have not been saved to the project folder.'
  })===1;
}
function unbind(){
  unwatch?.();unwatch=null;current=null;
  const previous=studio;studio=null;
  const bound=v2;v2=null;
  return Promise.all([previous?.close(),bound?.close()]);
}
async function bind(project,starter,requested=selection){
  if(requested!==selection)return null;
  // Remember only validated reads or completed writes. A history failure must not undo a save.
  latestRead++;
  if(project.version===2){
    const bound=await require('../core/session.cjs').localSession(project);
    if(requested===selection)await unbind();
    if(requested!==selection){await bound.close();return null}
    current=project.root;
    v2=bound;
    unwatch=bound.subscribe(delta=>{
      if(win&&!win.isDestroyed()&&v2===bound)win.webContents.send('project:v2:events',delta);
    });
    await history.remember(project).catch(()=>console.error('Could not update recent projects.'));
    if(requested!==selection)return null;
    const manifest=await bound.query({type:'manifest'});
    return requested===selection?manifest:null;
  }
  await history.remember(project,starter).catch(()=>console.error('Could not update recent projects.'));
  if(requested!==selection)return null;
  if(current !== project.root || v2 || !unwatch){
    await unbind();
    if(requested!==selection)return null;
    current=project.root;
    unwatch=watchProject(current,()=>{if(win&&!win.isDestroyed())win.webContents.send('project:changed')});
  }
  return snapshot(project);
}
function activeRoot(){
  if(!current)throw Error('Open a project first.');
  return current;
}
async function read(root){
  try{
    const info=await require('../core/session.cjs').identify(root);
    return info.version===2?info:await readProject(root);
  }
  catch{throw Error('Could not read this project. Choose Open folder and select a valid LORE folder containing project.md.')}
}
async function choose(save=false){
  const result=await dialog.showOpenDialog(win,{
    title:save?'Choose an empty folder for this project':'Open a LORE project folder',
    properties:save?['openDirectory','createDirectory']:['openDirectory']
  });
  return result.canceled?null:result.filePaths[0];
}
async function saveCopy(payload,starter){
  const root=await choose(true);
  if(!root)return null;
  let project;
  try{project=await writeProject(root,payload,true)}
  catch(error){
    if(error instanceof PartialRollbackError)
      throw Error('The copy failed and some files may remain. Inspect the destination folder before trying again.');
    throw Error('Could not create this project. Choose an empty folder with write access.');
  }
  return bind(project,starter);
}
route('load',async()=>{
  if(v2)return v2.query({type:'manifest'});
  if(current){
    const request=++latestRead;
    const project=await read(current);
    if(project.version===2)throw Error('Reopen the folder to switch project formats.');
    // A slow read must not overwrite a more recent refresh or save.
    if(request===latestRead&&project.root===current)
      await history.refresh(project).catch(()=>console.error('Could not update recent projects.'));
    return snapshot(project);
  }
  if(!initial)return null;
  const root=path.resolve(initial),requested=select();
  try{return await bind(await read(root),undefined,requested)}
  catch(error){if(requested!==selection)return null;throw error}
});
route('list',()=>history.list());
route('star',(id,value)=>history.star(id,value));
route('home',async()=>{
  if(!confirmDiscard())return false;
  select();
  await unbind();
  dirty=false;win.setDocumentEdited(false);
  return true;
},true);
route('openRecent',async id=>{
  if(!confirmDiscard())return null;
  const requested=select();
  return bind(await history.openRecent(id),undefined,requested);
},true);
route('open',async()=>{
  if(!confirmDiscard())return null;
  const requested=select(),root=await choose();
  return root?bind(await read(root),undefined,requested):null;
},true);
route('create',(name,starter)=>{
  if(!confirmDiscard())return null;
  if(typeof starter!=='string')throw Error('Unknown starter.');
  select();
  return saveCopy({files:[...Lore.pack(Starters.create(name,starter))]},starter);
},true);
for(const operation of ['query','preview','commit','cancel']){
  route('v2:'+operation,async (...args)=>{
    if(args.length!==1)throw Error('Invalid request.');
    return require('../core/session.cjs').dispatch(v2,operation,args[0]);
  });
}
route('save',async payload=>{
  if(v2)throw Error('Review changes before saving.');
  return bind(await writeProject(activeRoot(),payload));
},true);
route('saveAs',payload=>{
  if(v2)throw Error('Review changes before saving.');
  select();
  return saveCopy(payload);
},true);
route('browser',async()=>{
  const root=activeRoot(), expectedVersion=v2?2:1;
  const candidate=studio??await preview(root,0,undefined,{expectedVersion});
  try{
    const version=studio?(await require('../core/session.cjs').identify(root)).version:candidate.version;
    if(version!==expectedVersion||candidate.version!==expectedVersion||root!==current)
      throw Error('Reopen the folder to switch project formats.');
  }catch(error){
    studio=null;
    await candidate.close();
    throw error;
  }
  studio=candidate;
  await shell.openExternal(studio.url);
  return studio.version===2?{opened:true}:studio.url;
},true);
route('mcp',()=>{
  if(v2)throw Error('The v2 tool connection requires a separate profile.');
  return {mcpServers:{lore:{
    command:process.execPath,
    args:[path.join(app.getAppPath(),'bin','lore.cjs'),'mcp',activeRoot()],
    env:{ELECTRON_RUN_AS_NODE:'1'}
  }}};
});
ipcMain.on('project:dirty',(event,value)=>{
  if(trusted(event)){dirty=Boolean(value);win.setDocumentEdited(dirty)}
});
function createWindow(){
  win=new BrowserWindow({
    width:1440,height:960,minWidth:760,minHeight:540,title:'LORE',backgroundColor:'#15171d',
    show:false,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,
      nodeIntegration:false,sandbox:true,webSecurity:true,webviewTag:false}
  });
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.on('render-process-gone',(_,details)=>console.error(details.reason));
  win.once('ready-to-show',()=>win.show());
  win.on('close',e=>{if(!confirmDiscard())e.preventDefault()});
  win.on('closed',()=>{
    select();unbind();win=null;dirty=false;
  });
  win.loadFile(page);
}
app.whenReady().then(()=>{
  session.defaultSession.setPermissionRequestHandler((_,__,reply)=>reply(false));
  session.defaultSession.setPermissionCheckHandler(()=>false);
  const item=(label,action,accelerator)=>({label,accelerator,click:()=>command(action)});
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform==='darwin'?[{role:'appMenu'}]:[]),
    {label:'Project',submenu:[
      item('Home','goHome','CmdOrCtrl+Shift+H'),item('Open folder…','openFile','CmdOrCtrl+O'),
      item('Save','saveFile','CmdOrCtrl+S'),item('Save As…','saveAs','CmdOrCtrl+Shift+S'),
      {type:'separator'},item('Project files','source'),item('Open in browser','openBrowser','CmdOrCtrl+Shift+B'),
      item('Connect MCP','mcpConfig'),{type:'separator'},{role:'close'}]},
    {role:'editMenu'},{role:'viewMenu',submenu:[{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]},
    {role:'windowMenu'}
  ]));
  createWindow();
  app.on('activate',()=>{if(!win)createWindow()});
});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});
