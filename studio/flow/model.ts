import type {Ref} from '../host';
import type {Edge,Entity} from '../entities/Drafts';
import type {ValueChange,Flow,FlowIssue,FlowStep,Reason,Variable} from '../pages/types';
import {words} from '../planning/changes';

export type Operand={input:string}|{field:{ref:Ref|'subject',path:string}}|{completed:Ref}|{rank:{tree:Ref,node:string}}|{value:unknown,type?:string,unit?:string,anyUnit?:boolean};
export type Compare={op:'eq'|'gt'|'gte'|'lt'|'lte',left?:Operand,right?:Operand};
export type Group={op:'all'|'any',of:Expr[]};
export type Expr=Group|Compare;
export type StepEdge=Edge & {outcome?:string,label?:string,when?:unknown,changes?:ValueChange[],order?:number};
export type StepDoc=Entity & {step?:Record<string,unknown>};
export type FlowDoc=Entity & {scenario?:{inputs?:Variable[],variables?:Variable[],outputs?:Variable[],requires?:unknown}};

export const isGroup=(value:unknown):value is Group=>!!value&&typeof value==='object'&&'of' in value;
const has=<K extends string>(value:unknown,key:K):value is Record<K,any>=>!!value&&typeof value==='object'&&key in value;
export const comparisons:{id:Compare['op'],name:string,sign:string}[]=[{id:'eq',name:'is',sign:'is'},{id:'gt',name:'is more than',sign:'>'},{id:'gte',name:'is at least',sign:'≥'},{id:'lt',name:'is less than',sign:'<'},{id:'lte',name:'is at most',sign:'≤'}];
export type Names={record:(id:string)=>string|undefined,field:(path:string,ref:Ref|'subject')=>string|undefined,variable:(key:string)=>Variable|undefined,option?:(source:Operand,value:unknown)=>string|undefined};
export const plural=(count:number,one:string)=>count+' '+one+(count===1?'':'s');
export function tell(source:Operand|undefined,names:Names):string{
  if(!source)return '…';
  if(has(source,'input')){const known=names.variable(source.input);return known?.name??words(source.input)}
  if(has(source,'completed'))return names.record(source.completed.id)??'another process';
  if(has(source,'rank'))return names.record(source.rank.node)??'a skill';
  if(has(source,'field')){
    const {ref,path}=source.field;
    return (names.field(path,ref)??words(String(path).split('.').at(-1)!))+(ref==='subject'?'':' of '+(names.record((ref as Ref).id)??'a record'));
  }
  const {value,unit}=source as {value:unknown,unit?:string};
  return typeof value==='boolean'?value?'yes':'no':value===undefined||value===''?'…':String(value)+(unit?' '+unit:'');
}
// A saved condition as a sentence. Nobody should need to read an expression.
export function describe(expr:unknown,names:Names,inner=false):string{
  if(isGroup(expr)){
    const text=expr.of.map(item=>describe(item,names,true)).filter(Boolean).join(expr.op==='all'?' and ':' or ');
    return inner&&expr.of.length>1?'('+text+')':text;
  }
  const {op,left,right}=(expr??{}) as Compare;
  if(!op||!left||!right)return '';
  const flag=has(right,'value')&&typeof right.value==='boolean'&&op==='eq'?right.value as boolean:undefined;
  if(has(left,'completed')&&flag!==undefined)return tell(left,names)+(flag?' is completed':' is not completed');
  const shown=has(right,'value')?names.option?.(left,right.value):undefined;
  return tell(left,names)+' '+comparisons.find(item=>item.id===op)?.sign+' '+(shown??tell(right,names));
}

export const isNumber=(type?:string)=>type==='integer'||type==='decimal'||type==='number';
export const changeSigns:Record<ValueChange['op'],string>={add:'+',subtract:'−',multiply:'×',set:'='};
export function shownValue(item:Variable|undefined,value:unknown):string{
  if(value===undefined)return '…';
  if(typeof value==='boolean')return value?'Yes':'No';
  const own=value&&typeof value==='object'?value as {value?:unknown,unit?:string}:{value,unit:item?.unit};
  const option=item?.options?.find(option=>typeof option!=='string'&&option.key===own.value);
  return String(typeof option==='object'?option.name??option.key:own.value)+(own.unit?' '+own.unit:'');
}
// A line names a value in braces, by the name a person gave it or by its key. Anything else stays as written.
export function fill(text:string,variables:Variable[],values:Record<string,unknown>={}):string{
  return text.replace(/\{([^{}]{1,120})\}/g,(whole,name:string)=>{
    const key=name.trim(),low=key.toLowerCase();
    const item=variables.find(item=>item.key===key)??variables.find(item=>item.name?.trim().toLowerCase()===low);
    return item&&values[item.key]!==undefined?shownValue(item,values[item.key]):whole;
  });
}
// All changes of a step in a few words: Your life − 3, Score + 1.
export const tellChanges=(changes:ValueChange[]|undefined,names:Names)=>(Array.isArray(changes)?changes:[]).map(({key,op,by})=>{
  const option=by&&typeof by==='object'&&'value' in by?names.option?.({input:key},by.value):undefined;
  return (names.variable(key)?.name??words(key))+' '+(changeSigns[op]??'?')+' '+(option??tell(by as Operand,names));
}).join(', ');

export const kindNames:Record<string,string>={start:'Start',step:'Step',input:'Ask for data',condition:'Decision',choice:'Choice',action:'Action',subscenario:'Another process',output:'Result',end:'End'};
export const outcomeName=(kind:string,outcome:string)=>kind==='condition'?({true:'Yes',false:'No',unknown:'Not known'})[outcome]??outcome:outcome;
// The way out that a new arrow takes. An answer is always a new one.
export function freeOutcome(kind:string,used:string[]):string|undefined{
  if(kind==='end')return undefined;
  if(kind==='choice')return '';
  return kind==='condition'?['true','false','unknown'].find(outcome=>!used.includes(outcome))??'false':'next';
}
// Every way out leads to one place, except the answers of a choice.
export function connect(doc:StepDoc,type:string,target:Ref,kind:string,outcome:string,id:string,label?:string):StepDoc{
  const list=(doc.relations??[]) as StepEdge[];
  const same=kind==='choice'?undefined:list.find(edge=>edge.type===type&&(edge.outcome??'next')===outcome);
  if(same)return {...doc,relations:list.map(edge=>edge===same?{...edge,target}:edge)};
  const name=kind==='choice'?id:outcome;
  return {...doc,relations:[...list,{id,type,target,weight:1,...name!=='next'&&{outcome:name},...label&&{label}} as StepEdge]};
}
export const disconnect=(doc:StepDoc,gone:(edge:StepEdge)=>boolean):StepDoc=>({...doc,relations:((doc.relations??[]) as StepEdge[]).filter(edge=>!gone(edge))});

const latin:Record<string,string>=Object.fromEntries('а:a б:b в:v г:g д:d е:e ё:e ж:zh з:z и:i й:y к:k л:l м:m н:n о:o п:p р:r с:s т:t у:u ф:f х:h ц:c ч:ch ш:sh щ:sch ъ: ы:y ь: э:e ю:yu я:ya'.split(' ').map(pair=>pair.split(':') as [string,string]));
// A stable key from a name in any alphabet. People only ever see the name.
export function keyFrom(name:string,taken:string[]):string{
  const text=[...name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'')].map(letter=>latin[letter]??letter).join('').replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,40);
  const base=/^[a-z]/.test(text)?text:text?'v_'+text:'value';
  let key=base;
  for(let i=2;taken.includes(key);i++)key=base+'_'+i;
  return key;
}

export function explainIssue({code,step,detail}:FlowIssue,flow:Flow):string{
  const node=step?flow.steps[step]:undefined;
  const value=(key?:string)=>[...flow.inputs,...flow.variables,...flow.outputs].find(item=>item.key===key)?.name??(key?words(key):'a value');
  switch(code){
    case 'MISSING_START':return 'Nothing starts this process. Add a Start step.';
    case 'DUPLICATE_START':return 'There is more than one start.';
    case 'MISSING_OUTCOME':return node?.kind==='choice'?'Add at least one answer.':node?.kind==='condition'?'Connect what happens on “'+outcomeName('condition',detail??'')+'”.':'Connect the next step.';
    case 'DUPLICATE_BRANCH':return 'Two arrows leave the same way.';
    case 'UNKNOWN_OUTCOME':return 'An arrow leaves in a way this step does not have.';
    case 'UNREACHABLE':return 'No arrow leads here.';
    case 'UNCONDITIONAL_LOOP':return 'This circle never stops by itself. Let a person answer or enter data in it.';
    case 'UNKNOWN_TARGET':return 'An arrow leads to a step that is not in this process.';
    case 'MISSING_INPUT':return 'Choose what to ask for.';
    case 'UNDECLARED_VARIABLE':return '“'+value(detail)+'” is not in the list of values.';
    case 'WRONG_VALUE':return 'The assumed “'+value(detail)+'” does not fit its kind.';
    case 'INVALID_EXPRESSION':return detail==='TYPE_MISMATCH'?'The condition compares two different kinds of values.':detail==='UNDECLARED_INPUT'?'The condition uses a value that was removed.':'Finish the condition.';
    case 'INVALID_CHANGE':return detail?'Finish how “'+value(detail)+'” changes: the amount has to be of the same kind.':'Finish how the values change.';
    case 'WRONG_START':return 'The first value of “'+value(detail)+'” does not fit its kind or its limits.';
    case 'RECURSIVE_CALL':return 'This process ends up calling itself.';
    case 'UNKNOWN_FLOW':return 'Choose which process to run here.';
    case 'MISSING_INPUT_MAPPING':return 'Fill in what the other process needs.';
    case 'TYPE_MISMATCH':return 'A value of another kind is passed on.';
    case 'UNKNOWN_INPUT':case 'UNKNOWN_OUTPUT':return 'It passes a value that no longer exists.';
    case 'DUPLICATE_VARIABLE':return 'Two values have the same name.';
    case 'UNKNOWN_BLOCK':return 'Choose a kind for this step.';
    default:return 'This step needs attention.';
  }
}
export const stops:Record<string,string>={STEP_LIMIT:'It took too many steps without asking anybody. There may be an endless circle.',RUN_LIMIT:'The run became too long and was stopped.',
  STACK_LIMIT:'Processes call each other too deeply.',NO_CHOICE:'None of the answers is available now.',BLOCKED:'The process it calls may not start yet.',UNKNOWN_VALUE:'A change could not be counted, because a value is not known yet or became too large.',FEATURE_DISABLED:'Processes were turned off.'};
export function explainReason(reason:Reason,names:Names):string{
  const source=has(reason,'input')?{input:reason.input as string}:has(reason,'field')?{field:reason.field}:has(reason,'completed')?{completed:reason.completed}:has(reason,'rank')?{rank:reason.rank}:undefined;
  return source?tell(source as Operand,names)+' is not known':'Something it compares is not known';
}
// One line under the name: the part of the step that matters at a glance.
export function summary(step:FlowStep,flow:Flow,names:Names):string{
  return [about(step,flow,names),tellChanges(step.changes,names)].filter(Boolean).join(' · ');
}
function about(step:FlowStep,flow:Flow,names:Names):string{
  const list=(keys:unknown)=>Array.isArray(keys)?keys.map(key=>names.variable(String(key))?.name??words(String(key))).join(', '):'';
  return step.kind==='condition'?describe(step.when,names):step.kind==='input'?list(step.inputs):step.kind==='action'?words(step.action?.name??''):
    step.kind==='subscenario'?names.record((step.call as Ref|undefined)?.id??'')??'':step.kind==='choice'?plural(step.transitions.length,'answer'):step.kind==='end'?words(String(step.result??'')):
    step.kind==='output'?Object.keys((step.outputs??{}) as object).map(key=>flow.outputs.find(item=>item.key===key)?.name??words(key)).join(', '):'';
}

// An edit is made on the document of a step. What is drawn comes from the project
// a moment later, so the same edit is made on the picture of it as well.
export function redrawStep(step:FlowStep,change:(doc:StepDoc)=>StepDoc,type='transition'):FlowStep{
  const {id,name,description,kind,transitions,...rest}=step;
  const doc=change({id,name,description,body:'',step:{type:kind,...rest},
    relations:transitions.map(({id,to,outcome,label,when,order})=>({id,type,weight:1,target:{project:'',id:to},outcome,label,when,order}))} as unknown as StepDoc);
  const {type:next,...own}=doc.step??{};
  return {...own,id,name:doc.name,description:doc.description as string|undefined,kind:String(next??kind),
    transitions:((doc.relations??[]) as StepEdge[]).flatMap((edge,i)=>edge.target?.id?[{id:edge.id,to:edge.target.id,outcome:edge.outcome??'next',label:edge.label,when:edge.when,order:edge.order??i}]:[]).sort((a,b)=>a.order-b.order)} as FlowStep;
}
// Who a process runs for is kept beside its values.
export type Drawn={flow:Flow,subject?:string};
export function redrawFlow({flow,subject}:Drawn,change:(scenario:NonNullable<FlowDoc['scenario']>)=>Record<string,unknown>):Drawn{
  const {inputs,variables,outputs,requires}=flow,next=change({inputs,variables,outputs,requires,subject} as NonNullable<FlowDoc['scenario']>) as Partial<Flow> & {subject?:string};
  return {subject:next.subject,flow:{...flow,inputs:next.inputs??[],variables:next.variables??[],outputs:next.outputs??[],requires:next.requires}};
}
