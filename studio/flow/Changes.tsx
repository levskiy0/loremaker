import {useEffect,useState} from 'react';
import {ArrowRight,Plus,X} from 'lucide-react';
import {Button,Combobox} from '../kit/Controls';
import {PlainText} from '../entities/PlainText';
import type {ValueChange,Variable} from '../pages/types';
import {words} from '../planning/changes';
import {OperandPicker} from './ConditionEditor';
import type {Lookup} from './names';
import {isNumber,shownValue,type Operand} from './model';

const operations=[{id:'add',name:'Add'},{id:'subtract',name:'Take away'},{id:'multiply',name:'Multiply by'},{id:'set',name:'Becomes'}];
// What a step or an answer does to the values of the process, one row for each.
export function Changes({label,value=[],onChange,create,variables,names,subject,empty='Change a value'}:{
  label:string,value?:ValueChange[],onChange:(value?:ValueChange[])=>void,create:(name:string,changes:(key:string)=>ValueChange[])=>void,variables:Variable[],names:Lookup,subject?:string,empty?:string
}){
  // Rows that are not finished stay here. Finished ones too, until the project has them: the next edit builds on them.
  const [draft,setDraft]=useState<{rows:Partial<ValueChange>[],over:string,sent:string[]}>(),[naming,setNaming]=useState<{at:number,text:string}>();
  const saved=JSON.stringify(value),rows:Partial<ValueChange>[]=draft&&(draft.over===saved||draft.sent.includes(saved))?draft.rows:value;
  useEffect(()=>setDraft(old=>old?.sent.length&&JSON.stringify(old.rows)===saved?undefined:old),[saved]);
  function commit(next:Partial<ValueChange>[]){
    const whole=next.every(row=>row.key&&row.op&&row.by);
    setDraft(old=>({rows:next,over:old?.sent.length?old.over:saved,sent:[...old?.sent??[],...whole?[JSON.stringify(next)]:[]]}));
    if(whole)onChange(next.length?next as ValueChange[]:undefined);
  }
  const put=(at:number,row:Partial<ValueChange>)=>commit(rows.map((old,i)=>i===at?row:old));
  const known=(key?:string)=>variables.find(item=>item.key===key);
  // A number starts with one step down or up, so the row works from the first click.
  const fresh=(item:Variable):Partial<ValueChange>=>isNumber(item.type)?{key:item.key,op:'add',by:{value:item.type==='decimal'?'1':1,...item.type==='decimal'?{type:'decimal'}:{},...item.unit?{unit:item.unit}:{}}}:
    {key:item.key,op:'set',...item.type==='boolean'?{by:{value:true,type:'boolean'}}:{}};
  // The first free value, or a name for a new one. Nothing is written before a person has chosen.
  const begin=()=>variables.length?commit([...rows,{}]):setNaming({at:rows.length,text:''});
  function name(){
    const {at,text}=naming!,title=text.trim();
    setNaming(undefined);
    if(!title)return;
    setDraft(undefined);
    create(title,key=>{
      const next=[...rows];
      next[at]={key,op:'add',by:{value:1,type:'integer'}};
      return next.filter((row):row is ValueChange=>!!(row.key&&row.op&&row.by));
    });
  }
  const asking=<PlainText className="lk-input" label="Name of the new number" placeholder="For example, Score or Boss life" value={naming?.text??''} onChange={text=>setNaming(old=>old&&{...old,text})} onBlur={name}
    onKeyDown={event=>{if(event.key==='Enter')(event.target as HTMLElement).blur();if(event.key==='Escape'){event.stopPropagation();setNaming(undefined)}}}/>;
  return <div className="lw-condition" role="group" aria-label={label}>
    {rows.map((row,at)=>{
      const item=known(row.key),title=item?.name??words(row.key??''),number=isNumber(item?.type);
      return <div key={at} className="lw-row lw-change" role="group" aria-label={'Change '+(at+1)}>
        {naming?.at===at?asking:<Combobox label="Value to change" placeholder="Choose a value" value={row.key??''} options={[...variables.map(item=>({id:item.key,name:item.name??words(item.key)})),{id:'+',name:'New number…'}]}
          onChange={key=>{if(key==='+'){setNaming({at,text:''});return}const next=known(key)!;put(at,next.type===item?.type&&next.unit===item?.unit?{...row,key}:fresh(next))}}/>}
        <Button variant="icon" aria-label={'Remove the change of '+title} title="Remove" onClick={()=>commit(rows.filter((_,i)=>i!==at))}><X size={14}/></Button>
        {item&&<div className="lw-compare">{number?<Combobox label={'What happens to '+title} value={row.op??'add'} options={operations} onChange={op=>put(at,{...row,op:op as ValueChange['op']})}/>:<p className="lw-hint">Becomes</p>}
          <OperandPicker fixed compact label={title+' by'} value={row.by as Operand|undefined} other={{type:item?.type,unit:row.op==='multiply'?undefined:item?.unit,options:item?.options?.map(option=>typeof option==='string'?{id:option,name:option}:{id:option.key,name:option.name??option.key})}}
            onChange={by=>put(at,{...row,by})} {...{variables,names,subject}}/></div>}
      </div>;
    })}
    {naming?.at===rows.length?asking:<Button onClick={begin}><Plus size={14}/>{rows.length?'Change another':empty}</Button>}
  </div>;
}

// The values of a run as they are now. Life and charge are easier to read as a bar.
// A number that begins nowhere is only a step in the counting, and the story tells it.
export function Meters({variables,values,inputs=new Set()}:{variables:Variable[],values:Record<string,unknown>,inputs?:Set<string>}){
  const known=variables.filter(item=>values[item.key]!==undefined&&(!isNumber(item.type)||item.value!==undefined||inputs.has(item.key)));
  if(!known.length)return null;
  return <dl className="lw-meters" aria-label="Values now">{known.map(item=>{
    const value=Number(values[item.key]),low=Number(item.min??0),high=Number(item.max??NaN),bar=isNumber(item.type)&&high>low&&Number.isFinite(value);
    return <div key={item.key}><dt>{item.name??words(item.key)}</dt><dd>{shownValue(item,values[item.key])}{bar&&<small> / {String(item.max)}</small>}</dd>
      {bar&&<i aria-hidden><b style={{width:Math.min(100,Math.max(0,(value-low)/(high-low)*100))+'%'}}/></i>}</div>;
  })}</dl>;
}
// What one step did, under its line in the story.
export function Happened({changes,variables}:{changes:{key:string,from?:unknown,to:unknown}[],variables:Variable[]}){
  // Several changes of one value read as one.
  const keys=[...new Set(changes.map(item=>item.key))];
  return <ul className="lw-happened" aria-label="What changed">{keys.map(key=>{
    const own=changes.filter(item=>item.key===key),item=variables.find(item=>item.key===key),from=own[0].from,to=own.at(-1)!.to;
    const more=isNumber(item?.type)&&from!==undefined?Number(to)-Number(from):0;
    return <li key={key} data-way={more>0?'up':more<0?'down':undefined}>{item?.name??words(key)} {from!==undefined&&<>{shownValue(item&&{...item,unit:undefined},from)} <ArrowRight size={11} aria-label="to"/> </>}<b>{shownValue(item,to)}</b></li>;
  })}</ul>;
}
