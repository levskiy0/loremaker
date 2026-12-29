import type { Column, ColumnPatch } from '../kit/ColumnGrid';

// A v1 template binding. Neither translated labels nor authored descriptions
// identify fields. In v1 the directed relation's only discriminator is its verb.
const database = {
  parent:'tables', child:'columns',
  sqlType:{key:'sqlType',type:'текст'},
  key:{key:'primaryKey',type:'да/нет'},
  nullable:{key:'nullable',type:'да/нет'},
  defaultValue:{key:'defaultValue',type:'текст'},
  reference:{verb:'foreign key',weight:'3'}
};
type Entity = {id:string, group:string, name:string, parent?:string};
type Field = {group:string, key:string, type:string, initial:string};
type Project = {
  objects:Entity[], fields:Field[], values:{owner:string,key:string,value:string}[],
  links:{from:string,to:string,verb:string,weight:string}[]
};
export type Operation = {kind:'add',id:string} | {kind:'delete',id:string} | {kind:'edit',id:string,patch:ColumnPatch};
type Property = Exclude<keyof ColumnPatch,'name'|'target'>;
const properties:Property[] = ['sqlType','key','nullable','defaultValue'];

function schema(project:Project,id:string) {
  const parent = project.objects.find(o=>o.id===id && o.group===database.parent);
  if (!parent) return;
  const fields = new Map<Property,Field>();
  for (const property of properties) {
    const {key,type} = database[property];
    const field = project.fields.find(f=>f.group===database.child && f.key===key && f.type===type);
    if (field) fields.set(property,field);
  }
  if (!fields.has('sqlType')) return;
  const columns = project.objects.filter(o=>o.group===database.child);
  const children = columns.filter(o=>o.parent===id);
  const references = project.links.filter(l=>l.verb===database.reference.verb);
  return {parent,columns,children,fields,references};
}

export function columnData(project:Project,id:string) {
  const binding = schema(project,id);
  if (!binding) return;
  const {fields,children,columns,references} = binding;
  const counts = new Map<string,number>();
  for (const {name} of columns) counts.set(name,(counts.get(name) ?? 0)+1);
  const targets = columns.map(({id,name})=>({id,name:counts.get(name)===1?name:name+' · '+id}));
  const values = new Map(project.values.map(v=>[v.owner+'/'+v.key,v.value]));
  const rows = children.map(({id,name}):Column=>{
    function read(property:Property) {
      const field = fields.get(property);
      return field && (values.get(id+'/'+field.key) ?? field.initial);
    }
    const refs = references.filter(l=>l.from===id);
    const target = refs[0]?.to ?? '';
    const nullable = read('nullable');
    return {id,name,sqlType:read('sqlType')!,defaultValue:read('defaultValue') ?? '',
      nullable:nullable ? nullable==='да' : undefined,key:read('key')==='да'?'PK':'',
      target,referenceLocked:refs.length>1 || !!target && !columns.some(o=>o.id===target)};
  });
  return {id,rows,targets,hidden:properties.filter(p=>!fields.has(p))};
}

// Apply a single patch to the host's working copy. The host runs the entire
// result through the v1 codec before publishing it to any view or storage.
export function applyColumn(project:Project,table:string,operation:Operation) {
  const binding = schema(project,table);
  if (!binding) throw Error('This column schema is no longer available.');
  const {parent,columns,children,fields,references} = binding;
  const {id} = operation;
  const names = new Set(children.filter(o=>o.id!==id).map(o=>o.name.trim().toLowerCase()));
  if (operation.kind==='add') {
    const base = parent.name+'.new_column';
    let name = base, suffix = 2;
    while (names.has(name.toLowerCase())) name=base+'_'+suffix++;
    const entity = {id,group:database.child,name,parent:table,description:'',history:'',art:'',tags:''};
    project.objects.push(entity);
    return true;
  }
  const row = children.find(o=>o.id===id);
  if (!row) throw Error('This column is no longer in the table.');
  if (operation.kind==='delete') {
    if (project.objects.some(o=>o.parent===id)) throw Error('Move the child entities to another parent first.');
    project.objects = project.objects.filter(o=>o.id!==id);
    project.values = project.values.filter(v=>v.owner!==id);
    project.links = project.links.filter(l=>l.from!==id && l.to!==id);
    return true;
  }
  const {patch} = operation;
  let changed = false;
  if (patch.name!==undefined) {
    const name = patch.name.trim();
    if (!name) throw Error('Name is required.');
    if (names.has(name.toLowerCase())) throw Error('Name already in use.');
    if (row.name!==name) {row.name=name;changed=true}
  }
  for (const property of properties) {
    const input = patch[property];
    if (input===undefined) continue;
    const field = fields.get(property);
    if (!field) throw Error('This property is unavailable.');
    if (property==='key' && input!=='' && input!=='PK') throw Error('Choose a primary key or none.');
    const value = field.type==='да/нет' ? (input===true || input==='PK'?'да':'нет') : String(input).trim();
    const current = project.values.find(v=>v.owner===id && v.key===field.key);
    if ((current?.value ?? field.initial)===(value || field.initial)) continue;
    if (!value && current) project.values.splice(project.values.indexOf(current),1);
    else if (current) current.value=value;
    else project.values.push({owner:id,key:field.key,value});
    changed = true;
  }
  if (patch.target!==undefined) {
    const refs = references.filter(l=>l.from===id);
    const current = refs[0];
    if (refs.length>1 || current && !columns.some(o=>o.id===current.to)) {
      throw Error('Edit these references in the entity editor.');
    }
    const to = patch.target;
    if (to && (to===id || !columns.some(o=>o.id===to))) throw Error('Select another column.');
    if ((current?.to ?? '')!==to) {
      if (!to) project.links.splice(project.links.indexOf(current),1);
      else if (current) current.to=to;
      else project.links.push({from:id,to,...database.reference});
      changed = true;
    }
  }
  return changed;
}
