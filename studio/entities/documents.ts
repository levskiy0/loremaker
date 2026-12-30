// The body of a record is its article. A line <!-- document: Name --> starts
// another document, so everything about a record stays in one Markdown file.
export type RecordText={id:string,name:string,text:string};
const marker=/^<!--[ \t]*document:[ \t]*(\S[^\r\n]*?)[ \t]*-->[ \t]*$/gm;
const gap=/(?:\r?\n){1,2}$/;
export function split(body:string):{article:string,documents:RecordText[]}{
  const found=[...body.matchAll(marker)];
  if(!found.length)return {article:body,documents:[]};
  const seen=new Map<string,number>();
  // Only the lines that "join" adds are taken off, so a space or an empty line
  // at the end of what is being typed is never lost.
  return {article:body.slice(0,found[0].index).replace(gap,''),documents:found.map((match,i)=>{
    const name=match[1],nth=seen.get(name)??0;
    seen.set(name,nth+1);
    return {id:name+'#'+nth,name,text:body.slice(match.index+match[0].length,found[i+1]?.index).replace(/^[ \t]*(?:\r?\n){1,2}/,'').replace(i<found.length-1?gap:/\r?\n$/,'')};
  })};
}
function join(article:string,documents:{name:string,text:string}[]):string{
  if(!documents.length)return article;
  return [article,...documents.flatMap(({name,text})=>['<!-- document: '+name+' -->',text])].filter(Boolean).join('\n\n')+'\n';
}
const elsewhere=()=>Error('This changed somewhere else. Your text is still here.');
function change(body:string,id:string,run:(list:RecordText[],at:number)=>RecordText[]):string{
  const {article,documents}=split(body),at=documents.findIndex(item=>item.id===id);
  if(at<0)throw elsewhere();
  const next=run(documents,at);
  return next===documents?body:join(article,next);
}

// Only the text that was open is replaced, and only if it is still the same.
export function edit(body:string,id:string|undefined,before:string,next:string):string{
  const {article,documents}=split(body);
  const now=id===undefined?article:documents.find(item=>item.id===id)?.text;
  if(now===undefined||now!==before&&now!==next)throw elsewhere();
  if(now===next)return body;
  return id===undefined?join(next,documents):join(article,documents.map(item=>item.id===id?{...item,text:next}:item));
}
export const cleanName=(name:string)=>name.replace(/\s+/g,' ').replace(/--+/g,'–').trim();
export const add=(body:string,name:string)=>{const {article,documents}=split(body);return join(article,[...documents,{name:cleanName(name),text:''}])};
export const rename=(body:string,id:string,name:string)=>{const next=cleanName(name);return change(body,id,(list,at)=>!next||list[at].name===next?list:list.with(at,{...list[at],name:next}))};
export const remove=(body:string,id:string)=>change(body,id,(list,at)=>list.toSpliced(at,1));
export const move=(body:string,id:string,by:1|-1)=>change(body,id,(list,at)=>list[at+by]?list.with(at,list[at+by]).with(at+by,list[at]):list);
export function free(names:string[],name:string):string{
  const taken=new Set(names.map(item=>item.toLowerCase()));
  let next=name;
  for(let n=2;taken.has(next.toLowerCase());n++)next=name+' '+n;
  return next;
}
