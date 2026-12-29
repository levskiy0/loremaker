// A column binds to the defining category and attribute key. The header and
// editor type belong only to this view, even when the attribute is inherited.
export type Column = {key:string,label:string,type:string};
export type View = {
  id:string,owner:string,name:string,source:'related'|'children'|'category',group:string,columns:Column[]
};
type Group = {id:string,name:string,parent:string,single:string,color:string};
export type Entity = {id:string,name:string,group:string,parent?:string,description:string,tags:string,history:string,art:string};
type Attribute = {
  group:string,key:string,name:string,type:string,initial:string,options:string,min:string,max:string,cost:string,
  unit:string,ref:string,needs:string,rank:string,description:string,kind:string
};
export type Project = {
  title:string,groups:Group[],objects:Entity[],fields:Attribute[],views?:View[],
  values:{owner:string,key:string,value:string}[],links:{from:string,to:string,verb:string,weight:string}[]
};
export const builtins:Column[] = ['Name','Description','Tags'].map(label=>({key:label.toLowerCase(),label,type:'text'}));
export const uid = (prefix:string)=>prefix+'-'+crypto.randomUUID();
export const attrKey = (f:Attribute)=>'attr:'+f.group+'/'+f.key;
export const types = ['text','integer','decimal','checkbox','date','reference'];

export function editors(f?:Attribute) {
  if (!f) return ['text'];
  switch (f.type) {
    case 'число': return +f.cost ? ['integer'] : ['decimal','integer'];
    case 'да/нет': return ['checkbox'];
    case 'вариант': return ['choice'];
    case 'ссылка': return ['reference'];
    default: return ['text','date'];
  }
}
export function newField(group:string,name:string,type:string):Attribute {
  const storage = type==='integer'||type==='decimal' ? 'число' :
    type==='checkbox' ? 'да/нет' : type==='reference' ? 'ссылка' : 'текст';
  return {group,key:uid('field'),name:name.trim(),type:storage,kind:'Property',initial:'',options:'',
    min:'',max:'',cost:'',unit:'',ref:'',needs:'',rank:'',description:''};
}
export function ancestry(p:Project,id:string) {
  const chain:Group[] = [];
  let group = p.groups.find(g=>g.id===id);
  while (group) {
    chain.unshift(group);
    const parent = group.parent;
    group = p.groups.find(g=>g.id===parent);
  }
  return chain;
}
export function available(p:Project,group:string) {
  const fields = ancestry(p,group).flatMap(g=>p.fields.filter(f=>f.group===g.id));
  return [...builtins,...fields.map(f=>({key:attrKey(f),label:f.name,type:editors(f)[0]}))];
}
export function rowsFor(p:Project,{owner,group,source}:View) {
  const linked = new Set<string>();
  if (source==='related') for (const {from,to} of p.links) {
    if (from===owner) linked.add(to);
    if (to===owner) linked.add(from);
  }
  return p.objects.filter(o=>(!group || o.group===group) &&
    (source==='category' || o.parent===owner || linked.has(o.id)));
}
export function choices(f:Attribute) {
  return [...new Set(f.options.split(',').map(s=>s.trim()).filter(Boolean))];
}
function normalized(p:Project,c:Column,raw:string) {
  const value = raw.trim();
  if (!value) {
    if (c.key==='name') throw Error('Enter a name.');
    return '';
  }
  const f = p.fields.find(field=>attrKey(field)===c.key);
  switch (c.type) {
    case 'decimal':
    case 'integer': {
      const text = value.replace(',','.');
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(+text))
        throw Error('Enter a number.');
      if (c.type==='integer' && !Number.isInteger(+text)) throw Error('Enter a whole number.');
      if (f?.min && +text<+f.min) throw Error('Minimum is '+f.min+'.');
      if (f?.max && +text>+f.max) throw Error('Maximum is '+f.max+'.');
      return text;
    }
    case 'checkbox':
      if (/^(yes|true|да|1|✓)$/i.test(value)) return 'да';
      if (/^(no|false|нет|0)$/i.test(value)) return 'нет';
      throw Error('Use yes or no, true or false, or 1 or 0.');
    case 'date': {
      const date = new Date(value);
      if (!/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(+date) || date.toISOString().slice(0,10)!==value)
        throw Error('Use a valid date in YYYY-MM-DD format.');
      return value;
    }
    case 'choice':
      if (!f || !choices(f).includes(value)) throw Error('Choose a listed option.');
      return value;
    case 'reference': {
      if (p.objects.some(o=>o.id===value)) return value;
      const matches = p.objects.filter(o=>o.name===value);
      if (matches.length!==1) throw Error('Enter an existing entity ID or a unique name.');
      return matches[0].id;
    }
    default: return value;
  }
}

// Single edits and imports share the same coercion. New rows are private
// until the entire batch has passed validation.
function write(p:Project,row:Entity,c:Column,raw:string,creating=false) {
  const value = normalized(p,c,raw);
  if (c.key==='name' || c.key==='description' || c.key==='tags') {
    row[c.key]=value;
    return;
  }
  const field = p.fields.find(f=>attrKey(f)===c.key);
  if (!field || !ancestry(p,row.group).some(g=>g.id===field.group))
    throw Error('Select an attribute from this category.');
  const key = field.key;
  const index = creating ? -1 : p.values.findIndex(v=>v.owner===row.id && v.key===key);
  if (index===-1) {
    if (value) p.values.push({owner:row.id,key,value});
  } else if (value) p.values[index]={...p.values[index],value};
  else p.values.splice(index,1);
}
export function editCell(p:Project,row:Entity,c:Column,raw:string):Project {
  const edited = {...row};
  const next = {...p,objects:p.objects.map(o=>o.id===row.id?edited:o),values:p.values.slice()};
  write(next,edited,c,raw);
  return next;
}
export function discardRow(original:Project,p:Project,id:string):Project {
  if (original.objects.some(o=>o.id===id)) throw Error('Only new rows can be discarded.');
  const child = p.objects.find(o=>o.parent===id);
  if (child) throw Error('Remove the parent of “'+child.name+'” first.');
  for (const v of p.values) {
    if (v.value!==id || v.owner===id) continue;
    const owner = p.objects.find(o=>o.id===v.owner);
    if (!owner) continue;
    const groups = ancestry(p,owner.group);
    const ref = p.fields.find(f=>f.key===v.key && f.type==='ссылка' && groups.some(g=>g.id===f.group));
    if (ref) throw Error('Clear “'+ref.name+'” on “'+owner.name+'” before discarding this row.');
  }
  return {...p,objects:p.objects.filter(o=>o.id!==id),values:p.values.filter(v=>v.owner!==id),
    links:p.links.filter(l=>l.from!==id && l.to!==id)};
}
export function addRows(p:Project,v:View,rows:string[][],keys:string[],header=false):Project {
  if (!v.group) throw Error('Choose a category for the new rows.');
  if (!rows.length) throw Error('Paste at least one row.');
  if (p.objects.length+rows.length>1500) throw Error('The project can hold up to 1,500 entities.');
  if (keys.some(k=>!k) || rows.some(row=>row.length>keys.length)) throw Error('Map each column or choose Skip.');
  const nameIndex = keys.indexOf('name');
  if (nameIndex===-1) throw Error('Map a column to the entity name.');
  const used = keys.filter(k=>k!=='skip');
  if (new Set(used).size!==used.length) throw Error('Map each field only once.');
  const columns = keys.map(key=>v.columns.find(c=>c.key===key));
  // Resolve references against the complete batch so neither a forward
  // reference nor a duplicate name depends on input order.
  const additions:Entity[] = rows.map(cells=>({
    id:uid('item'),name:(cells[nameIndex] ?? '').trim(),group:v.group,description:'',tags:'',history:'',art:''
  }));
  const next = {...p,objects:[...p.objects,...additions],values:p.values.slice(),links:p.links.slice()};
  additions.forEach((row,i)=>{
    columns.forEach((column,j)=>{
      if (keys[j]==='skip') return;
      if (!column) throw Error('Choose a current column.');
      try { write(next,row,column,rows[i][j] ?? '',true) }
      catch (error) { throw Error('Row '+(i+(header?2:1))+' · '+column.label+' — '+(error as Error).message) }
    });
    if (v.source==='children') row.parent=v.owner;
    if (v.source==='related') next.links.push({from:v.owner,to:row.id,verb:'related to',weight:'2'});
  });
  return next;
}

// Excel quotes cells containing tabs, newlines or quotes and doubles a
// literal quote inside a quoted cell. Preserve empty cells and skip blank lines.
export function parseRows(text:string) {
  const rows:string[][] = [];
  let row:string[] = [], cell='', quoted=false, closed=false;
  const source = text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  for (let i=0;i<=source.length;i++) {
    const ch=source[i] ?? '\n';
    if (quoted) {
      if (ch!=='"') cell+=ch;
      else if (source[i+1]==='"') { cell+='"'; i++ }
      else { quoted=false; closed=true }
    } else if (ch==='\t' || ch==='\n') {
      row.push(cell.trim());
      cell=''; closed=false;
      if (ch==='\n') {
        if (row.some(Boolean)) rows.push(row);
        row=[];
      }
    } else if (closed) {
      if (ch!==' ') throw Error('Check the text after a closing quote.');
    } else if (ch==='"' && !cell) quoted=true;
    else cell+=ch;
  }
  if (quoted) throw Error('Close the quoted cell.');
  return rows;
}
