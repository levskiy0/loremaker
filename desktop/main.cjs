const { app, BrowserWindow, ipcMain, Menu, dialog, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const {randomUUID} = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { readProject, writeProject, snapshot, PartialRollbackError } = require('../core/project.cjs');
const { preview, watchProject } = require('../core/preview.cjs');
const { recents } = require('./recents.cjs');
const Lore = require('../prototype/lore.js');
const Starters = require('../prototype/starters.js');

app.setName('LORE');
const page = path.resolve(__dirname, '../prototype/index.html');
const studioPage = path.resolve(__dirname, '../dist/studio/index.html');
const history = recents(app.getPath('userData'),read);
const args = process.argv.slice(app.isPackaged?1:2);
const index = args.indexOf('--project');
let initial = index===-1 ? null : args[index+1];
let win, current, v2, binding=null, unwatch, studio, dirty=false, busy=false;
let latestRead=0, selection=0;
function select(){
  initial=null;
  return ++selection;
}

function trusted(event){
  return win && !win.isDestroyed() && event.sender === win.webContents &&
    event.senderFrame === win.webContents.mainFrame && [page,studioPage].some(file=>event.senderFrame.url === pathToFileURL(file).href);
}
function route(name, fn, exclusive=false){
  ipcMain.handle('project:'+name, async (event,expected,...args)=>{
    if(!trusted(event)) throw Error('Untrusted project request.');
    // A new preload can only bootstrap its current selection. After a
    // handoff the old document may request navigation, never project data.
    const bootstrap=expected===undefined && (name==='load'||binding===null);
    const retired=event.senderFrame.url===pathToFileURL(studioPage).href&&!v2;
    if(name!=='render'&&(retired||!bootstrap&&expected!==binding))throw Error('CLOSED');
    if(exclusive&&busy)throw Error('Another project operation is in progress.');
    if(exclusive)busy=true;
    const wasStudio=!!v2;
    try{
      const result=await fn(...args);
      // A switch involving the studio replaces the renderer. Deliver only
      // a routing hint to the outgoing document, never the new grant or files.
      if(expected && binding && expected!==binding && (wasStudio||v2) && ['open','openRecent','create'].includes(name))
        return {version:v2?2:1};
      return result;
    }catch(error){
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
  const bound=v2;v2=null;binding=null;
  return Promise.all([previous?.close(),bound?.close()]);
}
async function bind(project,starter,requested=selection){
  if(requested!==selection)return null;
  // Remember only validated reads or completed writes. A history failure must not undo a save.
  latestRead++;
  if(project.version===2){
    await v2?.registry.release();
    const bound=await require('../core/session.cjs').localSession(project);
    if(requested===selection)await unbind();
    if(requested!==selection){await bound.close();return null}
    current=project.root;
    v2=bound;binding=randomUUID();
    unwatch=bound.subscribe(delta=>{
      if(!win||win.isDestroyed()||v2!==bound)return;
      win.webContents.send('project:v2:events',{binding,delta});
      if(delta.complete&&delta.title!==undefined)
        history.refresh({...project,title:delta.title}).catch(()=>console.error('Could not update recent projects.'));
    });
    await history.remember(project).catch(()=>console.error('Could not update recent projects.'));
    if(requested!==selection)return null;
    const manifest=await bound.query({type:'manifest'});
    return requested===selection?{...manifest,binding}:null;
  }
  await history.remember(project,starter).catch(()=>console.error('Could not update recent projects.'));
  if(requested!==selection)return null;
  if(current !== project.root || v2 || !unwatch){
    await unbind();
    if(requested!==selection)return null;
    current=project.root;
    const issued=binding=randomUUID();
    unwatch=watchProject(current,()=>{
      if(win&&!win.isDestroyed()&&issued===binding)win.webContents.send('project:changed',issued);
    });
  }
  return {...snapshot(project),binding};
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
// Navigation always chooses one of the two bundled files on the host.
// Loading a fresh document also retires the previous isolated preload.
route('render',()=>{
  const requested=selection;
  setImmediate(()=>{
    if(win&&!win.isDestroyed()&&requested===selection)win.loadFile(v2?studioPage:page);
  });
});
route('load',async()=>{
  if(v2){
    const bound=v2;
    const manifest=await bound.query({type:'manifest'});
    return bound===v2?{...manifest,binding}:null;
  }
  if(current){
    const request=++latestRead,issued=binding;
    const project=await read(current);
    if(project.version===2)throw Error('Reopen the folder to switch project formats.');
    // A slow read must not overwrite a more recent refresh or save.
    if(request===latestRead&&project.root===current)
      await history.refresh(project).catch(()=>console.error('Could not update recent projects.'));
    return binding===issued?{...snapshot(project),binding}:null;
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
route('create',async(name,starter,chooseFolder=false,samples=true)=>{
  if(!confirmDiscard())return null;
  if(typeof starter!=='string'||typeof chooseFolder!=='boolean'||typeof samples!=='boolean')throw Error('Unknown starter.');
  const requested=select();
  const ready=require('../core/starters.cjs');
  if(ready.starters.some(item=>item.id===starter)){
    if(typeof name!=='string'||!name.trim())throw Error('Enter a project name.');
    let root;
    if(chooseFolder){
      root=await choose(true);
      if(!root)return null;
    }else{
      const parent=path.join(app.getPath('userData'),'Projects');
      await fs.mkdir(parent,{recursive:true,mode:0o700});
      root=await fs.mkdtemp(path.join(parent,'project-'));
    }
    try{await ready.createProject(root,name.trim(),starter,{samples})}
    catch{throw Error('Could not create this project. Choose an empty folder with write access.')}
    return bind(await read(root),starter,requested);
  }
  // The first project format stays available to people who already use it.
  if(starter!=='legacy'&&!starter.startsWith('legacy:'))throw Error('Unknown starter.');
  starter=starter.slice(7)||'blank';
  return saveCopy({files:[...Lore.pack(Starters.create(name,starter))]},starter);
},true);
route('v2:attach',async expected=>{
  const bound=v2;
  if(!bound || expected!==undefined&&!require('../core/v2/value.cjs').isId(expected))
    throw Object.assign(Error('INVALID_QUERY'),{code:'INVALID_QUERY'});
  const folder=await choose();
  if(!folder || bound!==v2)return null;
  const handle=await bound.attach(folder,expected);
  return bound===v2?handle:null;
},true);
for(const operation of ['query','preview','commit','cancel','action','asset','review','decide','revert']){
  route('v2:'+operation,async payload=>{
    const bound=v2;
    if(!bound)throw Object.assign(Error('CLOSED'),{code:'CLOSED'});
    const result=await require('../core/session.cjs').dispatch(bound,operation,payload);
    if(bound!==v2)throw Object.assign(Error('CLOSED'),{code:'CLOSED'});
    return result;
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
  const candidate=studio??await preview(root,0,undefined,{expectedVersion,registry:v2?.registry});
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
ipcMain.on('project:dirty',(event,expected,value)=>{
  if(trusted(event)&&binding&&expected===binding){dirty=Boolean(value);win.setDocumentEdited(dirty)}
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
