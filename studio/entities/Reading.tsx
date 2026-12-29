import type {ReactNode} from 'react';

// React emits text nodes only. No HTML parser, executable links, embedded
// images or project-provided handlers participate in article rendering.
function inline(text:string){
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((s,i)=>i%2===0?s:s.startsWith('**')?
    <strong key={i}>{s.slice(2,-2)}</strong>:<code key={i}>{s.slice(1,-1)}</code>);
}
export function Reading({source,contents,compact,edit,placeholder}:{source:string,contents?:boolean,compact?:boolean,edit?:()=>void,placeholder?:string}){
  const headings:{text:string,id:string}[]=[];
  const blocks:ReactNode[]=[];
  let fence=false,lines:string[]=[];
  function flush(){
    const text=lines.join('\n');
    if(lines.length)blocks.push(fence?<pre key={blocks.length}><code>{text}</code></pre>:<p key={blocks.length}>{inline(text)}</p>);
    lines=[];
  }
  for(const line of source.split(/\r?\n/)){
    const match=/^(#{1,6})\s+(.+)$/.exec(line);
    if(line.startsWith('```')){flush();fence=!fence}
    else if(fence)lines.push(line);
    else if(match){
      flush();
      const id='section-'+headings.length;
      headings.push({id,text:match[2]});
      blocks.push(<h3 id={id} tabIndex={-1} key={id} aria-level={Math.min(6,match[1].length+1)}>{inline(match[2])}</h3>);
    }else if(line.trim())lines.push(line);else flush();
  }
  flush();
  if(compact&&!source)return edit?<button type="button" className="ld-text ld-empty" onClick={edit}>{placeholder}</button>:null;
  return <>{contents&&headings.length>1&&<nav aria-label="Contents">{headings.map(({text,id})=>
      <a key={id} href={'#'+id} onClick={event=>{event.preventDefault();document.getElementById(id)?.focus()}}>{text}</a>)}</nav>}
    {blocks.length?<div className="ld-reading la-prose" data-compact={compact||undefined} title={edit?'Click to edit':undefined} onClick={compact?edit:undefined} onDoubleClick={edit}>{blocks}</div>:
      edit?<button type="button" className="ld-text ld-empty" onClick={edit}>{placeholder}</button>:<p>No article yet.</p>}</>;
}
