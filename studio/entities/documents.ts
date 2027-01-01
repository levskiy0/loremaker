// A record has any number of articles in one Markdown file. The text up to the
// first line <!-- document: Name --> is an article without a name of its own.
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
  const list=articles(body),at=list.findIndex(item=>item.id===id);
  if(at<0)throw elsewhere();
  const next=run(list,at);
  if(next===list)return body;
  if(next[0]?.id==='')return join(next[0].text,next.slice(1));
  // Only the first article can do without a name in the file.
  return join('',next.map(item=>item.id?item:{...item,name:free(next.filter(other=>other!==item).map(other=>other.name),item.name)}));
}
// All of them in order. The one without a name is called Article.
export function articles(body:string):RecordText[]{
  const {article,documents}=split(body);
  return article.trim()?[{id:'',name:'Article',text:article},...documents]:documents;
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
export const rename=(body:string,id:string,name:string)=>{const next=cleanName(name);return change(body,id,(list,at)=>!next||list[at].name===next?list:list.with(at,{...list[at],id:next,name:next}))};
export const remove=(body:string,id:string)=>change(body,id,(list,at)=>list.toSpliced(at,1));
export const move=(body:string,id:string,by:1|-1)=>change(body,id,(list,at)=>list[at+by]?list.with(at,list[at+by]).with(at+by,list[at]):list);
export function free(names:string[],name:string):string{
  const taken=new Set(names.map(item=>item.toLowerCase()));
  let next=name;
  for(let n=2;taken.has(next.toLowerCase());n++)next=name+' '+n;
  return next;
}

// A description as plain words, for a card that is a button itself.
export const wordsOf=(text:string)=>text.replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g,'$2')
  .replace(/(?<![\w*])([*_])(?=\S)([^*_]+?)(?<=\S)\1(?![\w*])/g,'$2').replace(/`([^`]+)`/g,'$1').replace(/\\([\\`*_[\]])/g,'$1');
