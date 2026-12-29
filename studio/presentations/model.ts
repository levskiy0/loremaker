import type {Face} from '../host';
import type {Column} from '../views/registry';

// A category binds one of these page layouts to its own field keys. Layouts
// never inspect names, so every project type shares the same components.
export type Kind='article'|'profile'|'endpoint'|'table'|'column'|'process'|'document';
export type Binding={key:string,name:string,types?:string[],many?:boolean,definition?:'category'|'relation'};
export type Layout={kind:Kind,columns?:Column[],total?:string[],noun?:string} & Record<string,unknown>;
export const kinds:Record<Kind,{name:string,detail:string,bindings:Binding[]}>={
  article:{name:'Article',detail:'Text first, then every property',bindings:[]},
  profile:{name:'Profile',detail:'A subtitle, a status and key facts',bindings:[
    {key:'subtitle',name:'Subtitle'},{key:'status',name:'Status',types:['enum','text','boolean']},{key:'facts',name:'Key facts',many:true}]},
  endpoint:{name:'API method',detail:'Method, path, parameters, bodies and responses',bindings:[
    {key:'method',name:'HTTP method',types:['enum','text']},{key:'path',name:'Path',types:['text','url']},{key:'auth',name:'Authorization',types:['text','enum']},
    {key:'parameters',name:'Parameters',types:['list']},{key:'request',name:'Request body'},{key:'responses',name:'Responses',types:['list']}]},
  table:{name:'Table',detail:'Children as rows with quick editing',bindings:[{key:'rows',name:'Row category',definition:'category'}]},
  column:{name:'Table column',detail:'Type, keys, default and reference',bindings:[
    {key:'type',name:'Type',types:['text','enum']},{key:'primaryKey',name:'Primary key',types:['boolean']},{key:'nullable',name:'Nullable',types:['boolean']},
    {key:'default',name:'Default',types:['text','number','integer']},{key:'note',name:'Note',types:['text','markdown']},{key:'references',name:'References',definition:'relation'}]},
  process:{name:'Process',detail:'Children as ordered steps with outcomes',bindings:[{key:'rows',name:'Step category',definition:'category'},
    {key:'owner',name:'Owner'},{key:'time',name:'Time',types:['integer','number','text','decimal']},{key:'state',name:'Condition',types:['enum','text']},
    {key:'next',name:'Next step',definition:'relation'}]},
  document:{name:'Document',detail:'Parties, dates, line items and a total',bindings:[
    {key:'number',name:'Number'},{key:'party',name:'Party'},{key:'issued',name:'Issued',types:['date','datetime','text']},{key:'due',name:'Due',types:['date','datetime','text']},
    {key:'status',name:'Status',types:['enum','text']},{key:'lines',name:'Line items',types:['list']},{key:'currency',name:'Currency',types:['enum','text']}]}
};
const article:Layout={kind:'article'};
export function layoutOf(face?:Pick<Face,'presentation'>):Layout{
  const value=face?.presentation;
  return value&&typeof value.kind==='string'&&Object.hasOwn(kinds,value.kind)?value as Layout:article;
}
// Bindings that name a field of the page itself. Row and relation bindings
// point at other definitions and never hide a property.
export function boundKeys(layout:Layout){
  if(layout.kind==='process')return [];
  const keys=kinds[layout.kind].bindings.filter(b=>!b.definition).flatMap(b=>layout[b.key]);
  return [...new Set(keys.filter((key):key is string=>typeof key==='string'&&!!key))];
}

// A fact is one short value. Lists, pictures and files keep their full row.
export const isFact=(type:string)=>['text','url','integer','number','decimal','date','enum','boolean','reference'].includes(type);

export type Row=Record<string,unknown>;
export const isRow=(value:unknown):value is Row=>!!value&&typeof value==='object'&&!Array.isArray(value);
export const rowsOf=(value:unknown):Row[]=>Array.isArray(value)?value.filter(isRow):[];
export const words=(value:unknown)=>typeof value==='string'?value:typeof value==='number'?String(value):'';

// Decimals stay strings. Add in integer units so money never drifts.
export function sum(values:unknown[]){
  let scale=0,total=0n;
  for(const value of values){
    const match=/^(-?)(\d+)(?:\.(\d+))?$/.exec(words(value));
    if(!match)continue;
    const fraction=match[3]??'';
    if(fraction.length>scale){total*=10n**BigInt(fraction.length-scale);scale=fraction.length}
    const units=BigInt(match[2]+fraction.padEnd(scale,'0'));
    total+=match[1]?-units:units;
  }
  const digits=(total<0n?-total:total).toString().padStart(scale+1,'0');
  return (total<0n?'-':'')+digits.slice(0,digits.length-scale)+(scale?'.'+digits.slice(-scale):'');
}
export function multiply(a:unknown,b:unknown){
  const parts=[words(a),words(b)].map(text=>/^(-?)(\d+)(?:\.(\d+))?$/.exec(text));
  if(!parts[0]||!parts[1])return '0';
  const scale=(parts[0][3]?.length??0)+(parts[1][3]?.length??0);
  const units=parts.map(p=>BigInt(p![1]+p![2]+(p![3]??''))).reduce((x,y)=>x*y,1n);
  const digits=(units<0n?-units:units).toString().padStart(scale+1,'0');
  return (units<0n?'-':'')+digits.slice(0,digits.length-scale)+(scale?'.'+digits.slice(-scale):'');
}
export function money(value:string,currency=''){
  const [whole,fraction='']=value.split('.');
  const text=whole.replace(/\B(?=(\d{3})+$)/g,' ')+'.'+(fraction+'00').slice(0,Math.max(2,fraction.replace(/0+$/,'').length));
  return currency?text+' '+currency:text;
}

export function curl(method:string,path:string,auth:string,parameters:Row[],request?:Row){
  const query=parameters.filter(p=>p.in==='query'&&p.required===true).map(p=>words(p.name)+'=…').join('&');
  const quote=(text:string)=>"'"+text.replaceAll("'","'\\''")+"'";
  const lines=['curl'+(method&&method!=='GET'?' -X '+method:'')+' '+quote('https://api.example.com'+path+(query?'?'+query:''))];
  if(auth)lines.push('-H '+quote('Authorization: '+(/bearer/i.test(auth)?'Bearer $TOKEN':'$TOKEN')));
  for(const p of parameters)if(p.in==='header')lines.push('-H '+quote(words(p.name)+': …'));
  const body=words(request?.example);
  if(body)lines.push('-H '+quote('Content-Type: '+(words(request?.contentType)||'application/json')),'-d '+quote(body));
  return lines.join(' \\\n  ');
}
