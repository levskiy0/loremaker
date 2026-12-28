const { app, BrowserWindow, ipcMain, Menu, dialog, shell, session } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readProject, writeProject, snapshot } = require('../core/project.cjs');
const { preview, watchProject } = require('../core/preview.cjs');

app.setName('LORE');
const page = path.resolve(__dirname, '../prototype/index.html');
const settings = path.join(app.getPath('userData'),'project-path.json');
let win, current, unwatch, studio, dirty=false;

function trusted(event){
  return win && !win.isDestroyed() && event.sender === win.webContents &&
    event.senderFrame === win.webContents.mainFrame && event.senderFrame.url === pathToFileURL(page).href;
}
function route(name, fn){
  ipcMain.handle('project:'+name, (event,...args)=>{
    if(!trusted(event)) throw Error('Недопустимый источник запроса.');
    return fn(...args);
  });
}
function command(id){ if(win&&!win.isDestroyed())win.webContents.send('project:command',id) }
function confirmDiscard(){
  return !dirty || dialog.showMessageBoxSync(win,{
    type:'warning',buttons:['Отмена','Продолжить без сохранения'],defaultId:0,cancelId:0,
    message:'В проекте есть несохранённые изменения',detail:'При продолжении локальные правки будут потеряны.'
  })===1;
}
async function bind(project){
  if(current !== project.root || !unwatch){
    unwatch?.();
    if(studio){await studio.close();studio=null}
    current=project.root;
    unwatch=watchProject(current,()=>{if(win&&!win.isDestroyed())win.webContents.send('project:changed')});
    await fs.writeFile(settings,JSON.stringify({root:current}),'utf8').catch(e=>console.error(e.message));
  }
  return snapshot(project);
}
async function initial(){
  const args=process.argv.slice(app.isPackaged?1:2);
  const index=args.indexOf('--project');
  if(index!==-1 && args[index+1])return readProject(path.resolve(args[index+1]));
  let last;
  try{last=JSON.parse(await fs.readFile(settings,'utf8')).root}catch{}
  if(last)try{return await readProject(last)}catch(e){
    dialog.showErrorBox('Не удалось открыть прошлый проект',e.message);
  }
  const example=path.join(app.getPath('userData'),'Projects','Sea of Glass');
  await fs.mkdir(example,{recursive:true});
  const entries=await fs.readdir(example);
  if(!entries.length)await fs.cp(path.join(app.getAppPath(),'examples','sea-of-glass'),example,{recursive:true});
  return readProject(example);
}
async function choose(save=false){
  const result=await dialog.showOpenDialog(win,{
    title:save?'Сохранить проект в пустую папку':'Открыть папку LORE',
    properties:save?['openDirectory','createDirectory']:['openDirectory']
  });
  return result.canceled?null:result.filePaths[0];
}
route('load',async()=>bind(await (current?readProject(current):initial())));
route('open',async()=>{
  if(!confirmDiscard())return null;
  const root=await choose();
  return root?bind(await readProject(root)):null;
});
route('save',async payload=>bind(await writeProject(current,payload)));
route('saveAs',async payload=>{
  const root=await choose(true);
  return root?bind(await writeProject(root,payload,true)):null;
});
route('browser',async()=>{
  if(!current)throw Error('Открой проект.');
  if(!studio)studio=await preview(current);
  await shell.openExternal(studio.url);
  return studio.url;
});
route('mcp',()=>{
  if(!current)throw Error('Открой проект.');
  return {mcpServers:{lore:{
    command:process.execPath,
    args:[path.join(app.getAppPath(),'bin','lore.cjs'),'mcp',current],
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
    unwatch?.();unwatch=null;
    studio?.close();studio=null;win=null;dirty=false;
  });
  win.loadFile(page);
}
app.whenReady().then(()=>{
  session.defaultSession.setPermissionRequestHandler((_,__,reply)=>reply(false));
  session.defaultSession.setPermissionCheckHandler(()=>false);
  const item=(label,action,accelerator)=>({label,accelerator,click:()=>command(action)});
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform==='darwin'?[{role:'appMenu'}]:[]),
    {label:'Проект',submenu:[
      item('Открыть папку…','openFile','CmdOrCtrl+O'), item('Сохранить','saveFile','CmdOrCtrl+S'),
      item('Сохранить как…','saveAs','CmdOrCtrl+Shift+S'), {type:'separator'},
      item('Файлы проекта','source'),item('Открыть в браузере','openBrowser','CmdOrCtrl+Shift+B'),
      item('Подключить MCP','mcpConfig'),{type:'separator'},{role:'close'}]},
    {role:'editMenu'},{role:'viewMenu',submenu:[{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]},
    {role:'windowMenu'}
  ]));
  createWindow();
  app.on('activate',()=>{if(!win)createWindow()});
});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});
