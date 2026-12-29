const {contextBridge, ipcRenderer} = require('electron');
const invoke = name => (...args) => ipcRenderer.invoke('project:'+name,...args);
// Pin this document to its first v2 selection, even if a queued invocation
// survives a switch to another folder with the same project ID.
let binding;
const select = name => async (...args) => {
  const result = await invoke(name)(...(name==='load'?[binding]:args));
  if (binding && result && name!=='load') return {version:result.version??1};
  if (result?.version!==2) return result;
  const {binding:issued,...manifest}=result;
  binding??=issued;
  return manifest;
};
const operation = name => payload => invoke('v2:'+name)(binding,payload);
contextBridge.exposeInMainWorld('loreDesktop', {
  v2: {
    query:operation('query'), preview:operation('preview'),
    commit:operation('commit'), cancel:operation('cancel'),
    subscribe(callback) {
      const listener = (_, event) => {if(binding && event.binding===binding) callback(event.delta);};
      ipcRenderer.on('project:v2:events', listener);
      return () => ipcRenderer.removeListener('project:v2:events', listener);
    }
  },
  render:invoke('render'), list:invoke('list'), star:invoke('star'), openRecent:select('openRecent'),
  create:select('create'), home:invoke('home'),
  load:select('load'), open:select('open'), save:invoke('save'), saveAs:invoke('saveAs'),
  browser:invoke('browser'), mcp:invoke('mcp'),
  dirty:flag=>ipcRenderer.send('project:dirty',Boolean(flag)),
  onChange:callback=>ipcRenderer.on('project:changed',()=>callback()),
  onCommand(callback) {
    const listener=(_,command)=>callback(command);
    ipcRenderer.on('project:command',listener);
    return ()=>ipcRenderer.removeListener('project:command',listener);
  }
});
