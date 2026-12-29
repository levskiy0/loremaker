import type {Attribute} from './model';

export function templateFields(fields:Attribute[],prefix=''):Attribute[] {
  return fields.flatMap(field=>field.type==='composite'?templateFields(field.attributes??[],prefix+field.key+'.'):
    [{...field,key:prefix+field.key}]);
}
function readPath(source:unknown,key:string){
  for(const part of key.split('.')){
    if(!source||typeof source!=='object'||!Object.hasOwn(source,part))return '';
    source=(source as Record<string,unknown>)[part];
  }
  return source===undefined?'':typeof source==='object'?JSON.stringify(source):String(source);
}

// Only whole, declared keys are substituted. Neither expressions nor arbitrary
// object property lookups are part of the display language.
export function renderTemplate(template:string,fields:Attribute[],samples:Map<string,string>|object) {
  const allowed=new Map(fields.map(field=>[field.key,field]));
  const pattern=/\{([^{}]+)\}/g;
  let valid=!/[{}]/.test(template.replace(pattern,''));
  const text=template.replace(pattern,(_,key:string)=>{
    const field=allowed.get(key);
    if(!field){valid=false;return ''}
    const value=samples instanceof Map?samples.get(key)??'':readPath(samples,key);
    if(!['number','integer','decimal'].includes(field.type)||!/^[-+]?\d+(\.\d+)?$/.test(value))return value;
    const [whole,fraction='']=value.split('.');
    const digits=fraction.padEnd(Math.min(100,field.precision??0),'0');
    return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(digits?'.'+digits:'');
  });
  return valid?text:undefined;
}
