const {contextBridge, ipcRenderer} = require('electron');
const invoke = name => (...args) => ipcRenderer.invoke('project:'+name,...args);
contextBridge.exposeInMainWorld('loreDesktop', {
  load:invoke('load'), open:invoke('open'), save:invoke('save'), saveAs:invoke('saveAs'),
  browser:invoke('browser'), mcp:invoke('mcp'),
  dirty:flag=>ipcRenderer.send('project:dirty',Boolean(flag)),
  onChange:callback=>ipcRenderer.on('project:changed',()=>callback()),
  onCommand:callback=>ipcRenderer.on('project:command',(_,command)=>callback(command))
});
