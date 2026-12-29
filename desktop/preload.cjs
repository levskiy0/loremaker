const {contextBridge, ipcRenderer} = require('electron');
const invoke = name => (...args) => ipcRenderer.invoke('project:'+name,...args);
contextBridge.exposeInMainWorld('loreDesktop', {
  v2: {
    query:invoke('v2:query'), preview:invoke('v2:preview'),
    commit:invoke('v2:commit'), cancel:invoke('v2:cancel'),
    subscribe(callback) {
      const listener = (_, delta) => callback(delta);
      ipcRenderer.on('project:v2:events', listener);
      return () => ipcRenderer.removeListener('project:v2:events', listener);
    }
  },
  list:invoke('list'), star:invoke('star'), openRecent:invoke('openRecent'),
  create:invoke('create'), home:invoke('home'),
  load:invoke('load'), open:invoke('open'), save:invoke('save'), saveAs:invoke('saveAs'),
  browser:invoke('browser'), mcp:invoke('mcp'),
  dirty:flag=>ipcRenderer.send('project:dirty',Boolean(flag)),
  onChange:callback=>ipcRenderer.on('project:changed',()=>callback()),
  onCommand:callback=>ipcRenderer.on('project:command',(_,command)=>callback(command))
});
