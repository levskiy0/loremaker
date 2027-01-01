import {lazy,Suspense,useRef,useState,type ReactNode} from 'react';
import {Check,Copy,Pencil} from 'lucide-react';
import {Button,Combobox,type Option} from '../kit/Controls';
import {useWorkspace} from '../entities/data';
import {caretAt} from '../entities/inline';
import {PlainText,usePlainText} from '../entities/PlainText';

const JsonEditor=lazy(()=>import('../kit/JsonEditor').then(module=>({default:module.JsonEditor})));

export function CopyButton({text,label}:{text:string,label:string}){
  const {notice}=useWorkspace();
  const [done,set]=useState(false);
  return <Button variant="icon" aria-label={label} title={label} onClick={async()=>{
    try{await navigator.clipboard.writeText(text);set(true);setTimeout(()=>set(false),1400)}catch{notice('Copying is unavailable.')}
  }}>{done?<Check size={14}/>:<Copy size={14}/>}</Button>;
}
export function Verb({value}:{value:string}){return <span className="lp-verb" data-method={value}>{value||'—'}</span>}
export function Heading({children,actions,level=3}:{children:ReactNode,actions?:ReactNode,level?:3|4}){
  const Tag=level===3?'h3':'h4';
  return <div className="lp-heading"><Tag>{children}</Tag>{actions}</div>;
}

const token=/("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
export function highlight(text:string):ReactNode{
  if(text.length>60000)return text;
  const out:ReactNode[]=[];
  let at=0;
  for(const match of text.matchAll(token)){
    if(match.index>at)out.push(text.slice(at,match.index));
    const kind=match[1]?match[2]?'key':'string':match[3]?'word':'number';
    out.push(<span key={match.index} data-token={kind}>{match[1]??match[0]}</span>);
    if(match[2])out.push(match[2]);
    at=match.index+match[0].length;
  }
  out.push(text.slice(at));
  return out;
}
export function Code({label,text,title,json=true,onSave,empty,actions}:{
  label:string,text:string,title?:ReactNode,json?:boolean,onSave?:(text:string)=>Promise<unknown>,empty?:string,actions?:ReactNode
}){
  const [draft,edit]=useState<string>();
  const [error,warn]=useState('');
  const [busy,setBusy]=useState(false);
  let invalid='';
  if(json&&draft?.trim())try{JSON.parse(draft)}catch{invalid='This is not valid JSON yet.'}
  async function save(){
    setBusy(true);warn('');
    try{await onSave!(draft!);edit(undefined)}catch(e){warn((e as Error).message)}finally{setBusy(false)}
  }
  return <section className="lp-code" aria-label={label} data-editing={draft!==undefined||undefined}>
    <header><span>{title??label}</span>{actions}
      {draft===undefined&&<>{!!text&&<CopyButton text={text} label={'Copy '+label.toLowerCase()}/>}
        {onSave&&<Button variant="icon" aria-label={(text?'Edit ':'Add ')+label.toLowerCase()} title={text?'Edit':'Add'} onClick={()=>edit(text)}><Pencil size={14}/></Button>}</>}
    </header>
    {draft===undefined?text?<pre tabIndex={0} aria-label={label}><code>{json?highlight(text):text}</code></pre>:<p>{empty??'Nothing documented yet'}</p>:<>
      <Suspense fallback={<p>Opening editor…</p>}>{json?<JsonEditor id={'code-'+label.toLowerCase().replaceAll(' ','-')} label={label} value={draft} onChange={edit}/>:
        <textarea className="lk-input" aria-label={label} value={draft} rows={6} onChange={e=>edit(e.target.value)}/>}</Suspense>
      {(error||invalid)&&<p role="alert" className="lk-error">{error||invalid}</p>}
      <footer><Button disabled={busy} onClick={()=>edit(undefined)}>Cancel</Button>
        <Button variant="primary" disabled={busy||!!invalid} onClick={save}>Save</Button></footer></>}
  </section>;
}

// Text that turns into its own input. Enter saves, Escape restores.
export function Inline({label,value,onSave,placeholder,mono,options,children}:{
  label:string,value:string,onSave?:(value:string)=>Promise<unknown>,placeholder?:string,mono?:boolean,options?:Option[],children?:ReactNode
}){
  const [draft,edit]=useState<string>();
  const [error,warn]=useState('');
  const {notice}=useWorkspace(),caret=useRef<number>(undefined);
  usePlainText(!!onSave&&!options);
  async function save(text:string){
    edit(undefined);
    if(text===value)return;
    try{await onSave!(text)}catch(e){if(options)notice((e as Error).message);else{edit(text);warn((e as Error).message)}}
  }
  const view=children??(value?mono?<code>{value}</code>:value:<span className="lp-blank">{placeholder??'Add '+label.toLowerCase()}</span>);
  if(!onSave)return value||children?<span className="lp-inline">{view}</span>:null;
  if(draft===undefined)return <button type="button" className="lp-inline" aria-label={label+(value?' '+(options?.find(o=>o.id===value)?.name??value):'')} title={'Edit '+label.toLowerCase()} onClick={e=>{warn('');caret.current=e.detail&&value?caretAt(e.currentTarget,e.clientX,e.clientY):undefined;edit(value)}}>{view}</button>;
  if(options)return <span className="lp-inline-picker"><Combobox label={label} open options={options} value={draft}
    onOpenChange={open=>{if(!open)edit(undefined)}} onChange={next=>void save(next)}/></span>;
  return <span className="lp-inline-edit"><PlainText label={label} value={draft} mono={mono} caret={caret.current} invalid={!!error} placeholder={placeholder??'Add '+label.toLowerCase()}
    onChange={edit} onBlur={()=>void save(draft)} onKeyDown={e=>{
      if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();(e.target as HTMLElement).blur()}
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();edit(undefined)}
    }}/>{error&&<span role="alert" className="lk-error">{error}</span>}</span>;
}
