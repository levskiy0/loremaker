const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { readProject } = require('../core/project.cjs');

// The renderer can request a known ID. Only the host ever resolves that ID to a root.
function recents(profile, read = readProject) {
  const file = path.join(profile,'recent-projects.json');
  const legacy = path.join(profile,'project-path.json');

  async function persist(rows) {
    const tmp = file+'.'+randomUUID()+'.tmp';
    try {
      await fs.writeFile(tmp,JSON.stringify(rows),{flag:'wx',mode:0o600});
      await fs.rename(tmp,file);
    } finally {
      await fs.rm(tmp,{force:true});
    }
  }

  async function load() {
    try {
      const rows = JSON.parse(await fs.readFile(file,'utf8'));
      return rows.filter(row=>row && typeof row.root==='string' && path.isAbsolute(row.root)
        && typeof row.id==='string' && typeof row.name==='string' && Number.isFinite(row.opened));
    } catch (error) {
      if (error.code!=='ENOENT') throw Error('Could not read recent projects.');
    }
    // Migrate the old preference once, without opening, creating or watching the folder.
    let root;
    try { root = JSON.parse(await fs.readFile(legacy,'utf8')).root; }
    catch { return []; }
    if (typeof root!=='string'||!path.isAbsolute(root)) return [];
    const rows = [{id:randomUUID(),root,name:path.basename(root),starred:false,opened:(await fs.stat(legacy)).mtimeMs}];
    await persist(rows);
    return rows;
  }

  // A focus refresh may overlap a star or a save. Serialize the read/modify/write steps.
  let pending = Promise.resolve();
  function access(operation) {
    const result = pending.then(load).then(operation);
    pending = result.catch(()=>{});
    return result;
  }
  function find(rows,id) {
    const row = rows.find(row=>row.id===id);
    if (!row) throw Error('UNKNOWN project ID. Choose Open folder to reconnect.');
    return row;
  }
  function summary({ version, title, model }) {
    if (version === 2) return { name: title, detail: 'LORE v2' };
    const groups = model.groups.length, entities = model.objects.length;
    return {
      name:model.title,
      detail:groups+' '+(groups===1?'category':'categories')+' · '+entities+' '+(entities===1?'entity':'entities')
    };
  }
  return {
    list:()=>access(rows=>rows.map(({id,name,opened,starred,detail,starter})=>
      ({id,name,opened,starred,detail,starter}))),
    async openRecent(id) {
      const root = await access(rows=>find(rows,id).root);
      try { return await read(root); }
      catch { throw Error('Project unavailable. Choose Open folder to locate a valid project.md.'); }
    },
    star:(id,value)=>access(rows=>{
      if (typeof value!=='boolean') throw Error('Invalid star value.');
      find(rows,id).starred = value;
      return persist(rows);
    }),
    refresh:project=>access(rows=>{
      const {root}=project;
      const existing = rows.find(row=>row.root===root);
      const {name,detail} = summary(project);
      if (!existing || (existing.name===name && existing.detail===detail)) return;
      Object.assign(existing,{name,detail});
      return persist(rows);
    }),
    remember:(project,starter)=>access(rows=>{
      const {root}=project;
      const existing = rows.find(row=>row.root===root);
      const entry = {
        id:existing?.id??randomUUID(), root, ...summary(project), opened:Date.now(),
        starred:existing?.starred??false, starter:starter??existing?.starter
      };
      return persist([entry,...rows.filter(row=>row!==existing)]);
    })
  };
}

module.exports = {recents};
