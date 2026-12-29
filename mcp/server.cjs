const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const Lore = require('../prototype/lore.js');
const { readProject, projectRoot } = require('../core/project.cjs');
const { version } = require('../package.json');

const objectId = z.string().min(1).max(80);
const by = Lore.byId;
const summary = (w, o) => ({
  id:o.id, name:o.name, category:o.group, tags:Lore.tags(o.tags), file:Lore.objectPath(w,o)
});
function findObject(w,id) {
  const obj = by(w.objects,id);
  if (!obj) throw Error('Нет объекта с ID ' + id);
  return obj;
}
function properties(w,o) {
  return Lore.fields(w,o.group).map(f => ({
    ...f, value:Lore.get(w,o,f), explicit:w.values.some(v=>v.owner===o.id && v.key===f.key),
    definitionFile:Lore.categoryDir(w,f.group)+'/category.md'
  }));
}
function neighborhood(w,{id,depth,direction,minWeight}) {
  findObject(w,id);
  const paths = new Map([[id,[id]]]);
  const edges = new Set();
  for (const [object,chain] of paths) {
    if (chain.length > depth) continue;
    for (const edge of w.links) {
      if (+edge.weight < minWeight) continue;
      const next = edge.from === object && direction !== 'in' ? edge.to :
        edge.to === object && direction !== 'out' ? edge.from : null;
      if (!next) continue;
      edges.add(edge);
      if (!paths.has(next)) paths.set(next, [...chain,next]);
    }
  }
  return {
    nodes:[...paths].map(([key,via])=>({...summary(w,findObject(w,key)),via})),
    edges:[...edges],
    quests:w.quests.filter(q=>paths.has(q.giver)||w.scenes.some(s=>s.quest===q.id&&paths.has(s.ref))).map(q=>q.id)
  };
}
function impact(w,id) {
  findObject(w,id);
  const stages = w.scenes.filter(s=>s.ref===id);
  const defs = w.fields.filter(f=>f.ref===id || (f.type==='ссылка' && f.initial===id));
  const references = w.objects.filter(o=>o.description.includes('[['+id+']]') || o.history.includes('[['+id+']]') ||
    Lore.fields(w,o.group).some(f=>f.type==='ссылка' && Lore.get(w,o,f)===id));
  const quests = new Set(w.quests.filter(q=>q.giver===id || stages.some(s=>s.quest===q.id)).map(q=>q.id));
  const hero = by(w.objects,w.games[0]?.hero);
  const fields = hero ? Lore.fields(w,hero.group) : [];
  const checks = w.choices.filter(c=>fields.some(f=>f.key===c.key && f.ref===id));
  for (const c of checks) quests.add(by(w.scenes,c.scene).quest);
  for (const key of quests) for (const q of w.quests) if(q.prev===key) quests.add(q.id);
  return {
    relations:w.links.filter(l=>l.from===id||l.to===id),
    references:references.map(o=>summary(w,o)),
    definitions:defs.map(f=>({field:f.key,category:f.group})),
    stages:stages.map(s=>({id:s.id,quest:s.quest,file:'quests/'+s.quest+'/steps/'+s.id+'.md'})),
    checks,questIds:[...quests]
  };
}

function createServer(root) {
  const server = new McpServer({name:'lore', version});
  function tool(name, description, schema, fn) {
    server.registerTool(name, {
      description, inputSchema:schema,
      annotations:{readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:false}
    }, async args=>{
      try {
        const {model,revision} = await readProject(root);
        const result = {revision,...fn(model,args)};
        return {content:[{type:'text',text:JSON.stringify(result)}], structuredContent:result};
      } catch (err) {
        return {isError:true,content:[{type:'text',text:err.message}]};
      }
    });
  }
  tool('project.describe','Describe the folder, its category hierarchy and locally defined fields.',{},w=>({
    title:w.title, objects:w.objects.length, relations:w.links.length, quests:w.quests.length,
    categories:w.groups.map(g=>({...g,fields:w.fields.filter(f=>f.group===g.id),file:Lore.categoryDir(w,g.id)+'/category.md'}))
  }));
  tool('objects.search','Find objects by text, exact tag or category (including descendants).',
    {query:z.string().max(200).default(''), tag:z.string().max(100).optional(), category:objectId.optional(),
      limit:z.number().int().min(1).max(100).default(25), offset:z.number().int().min(0).default(0)},
    (w,{query,tag,category,limit,offset})=>{
      const matches=w.objects.filter(o=>
        (!category||Lore.ancestry(w,o.group).includes(category)) &&
        (!tag||Lore.tags(o.tags).some(t=>t.toLowerCase()===tag.replace(/^#/,'').toLowerCase())) &&
        [o.name,o.id,o.description,o.history,o.tags].some(t=>t.toLowerCase().includes(query.toLowerCase())));
      return {total:matches.length,objects:matches.slice(offset,offset+limit).map(o=>summary(w,o))};
    });
  tool('objects.get','Read an object and resolved attributes including source and inherited defaults.',{id:objectId},(w,{id})=>{
    const o=findObject(w,id);
    return {...summary(w,o),description:o.description,history:o.history,attributes:properties(w,o)};
  });
  tool('graph.neighbors','Traverse weighted relations and return paths from the selected object.',
    {id:objectId,depth:z.number().int().min(1).max(3).default(1),direction:z.enum(['both','in','out']).default('both'),
      minWeight:z.number().int().min(1).max(5).default(1)},neighborhood);
  tool('graph.impact','List direct relations, field references, scene uses and downstream quest dependencies.',
    {id:objectId},(w,{id})=>impact(w,id));
  tool('quests.get','Read one quest with its start conditions, scenes and choices, or list all quests.',
    {id:objectId.optional()},(w,{id})=>{
      if(!id)return {quests:w.quests};
      const q=by(w.quests,id);
      if(!q)throw Error('Нет задания с ID '+id);
      return {quest:q,scenes:w.scenes.filter(s=>s.quest===id).map(s=>({...s,choices:w.choices.filter(c=>c.scene===s.id)}))};
    });
  tool('project.validate','Validate the current Markdown files, types, references and prerequisites.',{},w=>({
    valid:true,documents:Lore.pack(w).size
  }));
  return server;
}
async function startMcp(directory, profile) {
  const root = await projectRoot(directory);
  // Without a profile, an unreadable folder keeps the v1 reader and its errors.
  const info = await require('../core/session.cjs').identify(root)
    .catch(error => { if (profile !== undefined) throw error; });
  if (info?.version === 2) return require('./v2.cjs').startV2(root, profile);
  if (profile !== undefined) throw Error('--profile requires a v2 project.');
  const server=createServer(root);
  await server.connect(new StdioServerTransport());
  return server;
}
module.exports={createServer,startMcp};
