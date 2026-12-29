const {contextBridge, ipcRenderer} = require('electron');
// Legacy navigation keeps one document. A v2 switch always loads a fresh
// document, so the outgoing page must never adopt the target's binding.
let binding;
const invoke = name => (...args) => ipcRenderer.invoke('project:'+name,binding,...args);
const select = name => async (...args) => {
  const started=binding;
  const result=await invoke(name)(...args);
  if(!result){
    if(name==='load'&&binding===undefined)binding=null;
    return result;
  }
  if(started!==binding)return null;
  if(!result.binding)return result;
  const {binding:issued,...data}=result;
  binding=issued;
  return data;
};
const operation = name => invoke('v2:'+name);
contextBridge.exposeInMainWorld('loreDesktop', {
  v2: {
    query:operation('query'), preview:operation('preview'),
    commit:operation('commit'), cancel:operation('cancel'), action:operation('action'),
    asset:operation('asset'), review:operation('review'), decide:operation('decide'), revert:operation('revert'),
    subscribe(callback) {
      const listener = (_, event) => {if(binding && event.binding===binding) callback(event.delta);};
      ipcRenderer.on('project:v2:events', listener);
      return () => ipcRenderer.removeListener('project:v2:events', listener);
    }
  },
  attach:operation('attach'), render:invoke('render'), list:invoke('list'), star:invoke('star'), openRecent:select('openRecent'),
  create:select('create'),
  async home(){
    if(!await invoke('home')())return false;
    binding=null;
    return true;
  },
  load:select('load'), open:select('open'), save:select('save'), saveAs:select('saveAs'),
  browser:invoke('browser'), mcp:invoke('mcp'),
  dirty:flag=>ipcRenderer.send('project:dirty',binding,Boolean(flag)),
  onChange:callback=>ipcRenderer.on('project:changed',(_,issued)=>{if(issued===binding)callback()}),
  onCommand(callback) {
    const listener=(_,command)=>callback(command);
    ipcRenderer.on('project:command',listener);
    return ()=>ipcRenderer.removeListener('project:command',listener);
  }
});
