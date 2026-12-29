import {KeyRound,Plus,Trash2} from 'lucide-react';
import {Button} from '../kit/Controls';
import {RadioGroup} from '../kit/Inputs';
import {useWorkspace} from '../entities/data';
import {curl,rowsOf,isRow,words,type Layout,type Row} from './model';
import {useAttributes,useBound} from './data';
import {Code,CopyButton,Heading,Inline,UndoButton,Verb} from './Parts';
import {RecordGrid,type RecordColumn} from './RecordGrid';
import './endpoint.css';

const required:RecordColumn={key:'required',label:'Required',type:'boolean',width:'76px',
  display:value=>value===true?<span className="lp-required">required</span>:<span className="lp-blank">optional</span>};
const locations=['path','query','header','cookie'].map(id=>({id,name:id}));
const parameterColumns:RecordColumn[]=[{key:'name',label:'Name',required:true,mono:true,width:'minmax(110px,1.1fr)'},{key:'in',label:'In',type:'enum',options:locations,width:'72px'},
  {key:'type',label:'Type',mono:true,width:'minmax(70px,.6fr)',empty:'any'},required,{key:'description',label:'Description',below:true,width:'minmax(150px,1.8fr)',empty:'No description'}];
const bodyColumns:RecordColumn[]=[{key:'name',label:'Field',required:true,mono:true,width:'minmax(110px,1fr)'},{key:'type',label:'Type',mono:true,width:'minmax(80px,.9fr)',empty:'any'},required,
  {key:'description',label:'Description',below:true,width:'minmax(150px,1.8fr)',empty:'No description'}];
const statusNames:Record<number,string>={200:'OK',201:'Created',202:'Accepted',204:'No content',301:'Moved permanently',304:'Not modified',400:'Bad request',401:'Unauthorized',403:'Forbidden',404:'Not found',409:'Conflict',410:'Gone',422:'Unprocessable content',429:'Too many requests',500:'Internal server error',502:'Bad gateway',503:'Service unavailable'};
export const tone=(status:unknown)=>{const n=Number(status);return n>=500?'server':n>=400?'client':n>=300?'redirect':n>=200?'success':'info'};
const bodyless=(status:unknown)=>[204,205,304].includes(Number(status));

function Path({value}:{value:string}){
  return <code className="lp-path">{value.split(/(\{[^}]+\})/g).map((part,i)=>part.startsWith('{')?<em key={i}>{part}</em>:part)}</code>;
}
export function EndpointPage({refId,category,layout,full}:{refId:string,category?:string,layout:Layout,full:boolean}){
  const bound=useBound(category,refId,['method','path','auth','parameters','request','responses'].flatMap(key=>typeof layout[key]==='string'?[layout[key] as string]:[]));
  const edit=useAttributes(refId);
  // Panel and Wiki are two sizes of one page. Keep the chosen status in both.
  const {tableViews,chooseView}=useWorkspace();
  const memory='status/'+refId;
  const pane=tableViews.get('pane/'+refId)??'request';
  if(!bound.ready)return bound.error?<p role="alert">This method is unavailable. Try again after the project refreshes.</p>:<p className="lp-blank">Reading method…</p>;
  const read=(key:string)=>bound.get(layout[key]);
  const write=(key:string)=>edit.editable&&typeof layout[key]==='string'&&read(key)?(value:unknown)=>edit.set(layout[key] as string,value):undefined;
  const method=words(read('method')?.value),path=words(read('path')?.value),auth=words(read('auth')?.value);
  const parameters=rowsOf(read('parameters')?.value);
  const request=isRow(read('request')?.value)?read('request')!.value as Row:undefined;
  const responses=rowsOf(read('responses')?.value);
  const chosen=tableViews.get(memory)??'';
  const index=Math.max(0,responses.findIndex(r=>String(r.status)===chosen));
  const response=responses[index] as Row|undefined;
  const setRequest=write('request'),setResponses=write('responses');
  const select=(status:string)=>chooseView(memory,status);
  const patchRequest=setRequest&&((patch:Row)=>setRequest((old:unknown)=>({...isRow(old)?old:{},...patch})));
  const patchResponse=setResponses&&((patch:Row)=>setResponses((old:unknown)=>rowsOf(old).map(r=>r.status===response?.status?{...r,...patch}:r)));
  const reads=['GET','HEAD'].includes(method);
  const command=curl(method,path||'/',auth,parameters,request);
  const statusBar=<div className="lp-statuses" role="group" aria-label="Response status">{responses.map((r,i)=>
    <Button key={i} aria-pressed={i===index} data-tone={tone(r.status)} title={words(r.title)} onClick={()=>select(String(r.status))}>{words(r.status)}</Button>)}
    {setResponses&&<Inline label="Add response" value="" onSave={async text=>{
      const status=Number(text);
      if(!Number.isInteger(status)||status<100||status>599)throw Error('Enter a status between 100 and 599.');
      if(responses.some(r=>r.status===status))throw Error('This status is already documented.');
      await setResponses((old:unknown)=>[...rowsOf(old),{status,...(statusNames[status]&&{title:statusNames[status]})}].sort((a:Row,b:Row)=>Number(a.status)-Number(b.status)));
      select(text);
    }}><Plus size={14}/>{!responses.length&&' Add response'}</Inline>}</div>;
  const requestCode=!reads&&(request||patchRequest)&&<Code label="Request example" text={words(request?.example)} title={<>Request body <small>{words(request?.contentType)||'application/json'}</small></>}
    empty="No example yet" onSave={patchRequest&&(text=>patchRequest({example:text||undefined}))}/>;
  const responseCode=response&&<Code label="Response example" text={words(response.example)} title={<><b data-tone={tone(response.status)}>{words(response.status)}</b> {words(response.title)}</>}
    empty={bodyless(response.status)?'No response body':'Response body not documented'} onSave={bodyless(response.status)?undefined:patchResponse&&(text=>patchResponse({example:text||undefined}))}/>;
  const requestSection=<section>
    <Heading>Request</Heading>
    {!!(parameters.length||write('parameters'))&&<><Heading level={4}>Parameters</Heading>
      <RecordGrid label="Parameters" noun="parameter" columns={parameterColumns} rows={parameters} editable={edit.editable} compact={!full} onChange={write('parameters')}/></>}
    {!parameters.length&&!write('parameters')&&<p className="lp-blank">No parameters</p>}
    {reads?<p className="lp-blank">No request body</p>:<><Heading level={4}>Body</Heading>
      {!request&&!patchRequest&&<p className="lp-blank">Request body not documented</p>}
      <RecordGrid label="Request body fields" noun="field" columns={bodyColumns} rows={rowsOf(request?.fields)} editable={edit.editable} compact={!full}
        onChange={patchRequest&&(fields=>patchRequest({fields}))}/>{!full&&requestCode}</>}
  </section>;
  const responseSection=<section>
    <Heading actions={!full&&response&&setResponses&&<Button variant="icon" aria-label={'Delete response '+response.status} title="Delete response" onClick={()=>{select('');void setResponses((old:unknown)=>rowsOf(old).filter(r=>r.status!==response.status)).catch(()=>{})}}><Trash2 size={14}/></Button>}>Responses</Heading>
    {statusBar}
    {!responses.length&&<p className="lp-blank">No responses documented</p>}
    {response&&<div className="lp-response" key={words(response.status)}>
      <div className="lp-response-title"><Inline label="Response title" value={words(response.title)} onSave={patchResponse&&(title=>patchResponse({title:title||undefined}))}/>
        {(words(response.headers)||patchResponse)&&<Inline label="Response headers" mono value={words(response.headers)} placeholder="Add headers" onSave={patchResponse&&(headers=>patchResponse({headers:headers||undefined}))}/>}
        {full&&setResponses&&<Button variant="icon" aria-label={'Delete response '+response.status} title="Delete response" onClick={()=>{select('');void setResponses((old:unknown)=>rowsOf(old).filter(r=>r.status!==response.status)).catch(()=>{})}}><Trash2 size={14}/></Button>}</div>
      {!bodyless(response.status)&&<RecordGrid label="Response body fields" noun="field" columns={bodyColumns} rows={rowsOf(response.fields)} editable={edit.editable} compact={!full}
        onChange={patchResponse&&(fields=>patchResponse({fields}))}/>}
      {!full&&responseCode}
    </div>}
  </section>;
  const setMethod=write('method'),setPath=write('path'),setAuth=write('auth');
  return <div className="lp-endpoint" data-full={full||undefined}>
    <div className="lp-signature">
      <Inline label="Method" value={method} options={read('method')?.options} onSave={setMethod}><Verb value={method}/></Inline>
      <Inline label="Path" mono value={path} placeholder="Add a path" onSave={setPath}>{path?<Path value={path}/>:undefined}</Inline>
      <CopyButton label="Copy path" text={path}/>
    </div>
    <div className="lp-auth"><KeyRound size={14}/><Inline label="Authorization" value={auth} placeholder="No authorization" onSave={setAuth}/>{!auth&&!setAuth&&<span className="lp-blank">No authorization</span>}<UndoButton edit={edit}/></div>
    {full?<div className="lp-columns"><div>{requestSection}{responseSection}</div>
      <div className="lp-examples"><Code label="cURL command" title="cURL" json={false} text={command}/>{requestCode}{responseCode}</div></div>:<>
      <RadioGroup segmented label="Method details" value={pane} onChange={value=>chooseView('pane/'+refId,value)} options={[{id:'request',name:'Request'},{id:'response',name:'Response'}]}/>
      {pane==='request'?requestSection:responseSection}</>}
  </div>;
}
