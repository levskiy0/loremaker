import {getSchema,type JSONContent} from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {TableKit} from '@tiptap/extension-table';
import {TaskItem,TaskList} from '@tiptap/extension-list';
import {MarkdownManager} from '@tiptap/markdown';
import type {Node} from '@tiptap/pm/model';

// Only what plain Markdown can hold.
// Lists and quotes are left with Enter, so only blocks without another way out
// keep an empty line after them. An added line would move the page.
const leavable=['bulletList','orderedList','taskList','heading','blockquote'];
export const extensions=[StarterKit.configure({trailingNode:{notAfter:leavable},underline:false,link:{openOnClick:false,defaultProtocol:'https'}}),TableKit.configure({table:{resizable:false}}),TaskList,TaskItem.configure({nested:true})];
const manager=new MarkdownManager({extensions}),schema=getSchema(extensions);
const unix=(source:string)=>source.replace(/\r\n?/g,'\n');

export function read(source:string):Node{
  const json=manager.parse(unix(source));
  return schema.nodeFromJSON({...json,content:json.content?.length?json.content:[{type:'paragraph'}]});
}
const key=(node:Node)=>JSON.stringify(node.toJSON());
const blocksOf=(doc:Node)=>{
  const list:Node[]=[];
  doc.forEach(node=>{if(node.type.name!=='paragraph'||node.childCount)list.push(node)});
  return list;
};
const equal=(left:Node[],right:Node[])=>left.length===right.length&&left.every((node,i)=>key(node)===key(right[i]));
const parsed=(text:string)=>{try{return blocksOf(read(text))}catch{return []}};

// The serializer escapes every sign that could mean something. Most of them
// do not, so the plain spelling is used whenever it reads back the same.
const spelled=new WeakMap<Node,string>();
function spell(node:Node):string{
  let text=spelled.get(node);
  if(text===undefined){
    const strict=manager.serialize({type:'doc',content:[node.toJSON() as JSONContent]}).replace(/^\n+|\s+$/g,'');
    const open=strict.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'),bare=open.replace(/\\([\\`*_{}\[\]()#+\-.!|~<>])/g,'$1');
    const guarded=strict.replace(/^(\s*)([#>+\-*|]|\d+(?=[.)]))/,(_,space,sign)=>/\d/.test(sign)?space+sign+'\\':space+'\\'+sign);
    text=[bare,open,strict,guarded].find(text=>equal(parsed(text),[node]))??strict;
    spelled.set(node,text);
  }
  return text;
}

type Piece={key:string,start:number,end:number};
let last:{source:string,pieces:Piece[]}|undefined;
function piecesOf(source:string):Piece[]{
  if(last?.source===source)return last.pieces;
  const pieces:Piece[]=[];
  let at=0;
  for(const token of manager.instance.lexer(source)){
    if(token.type!=='space'){
      const nodes=parsed(token.raw);
      pieces.push({key:nodes.map(key).join(),start:at,end:at+token.raw.trimEnd().length});
    }
    at+=token.raw.length;
  }
  // A lexer that rewrote the text gives no reliable positions.
  last={source,pieces:at===source.length?pieces:[]};
  return last.pieces;
}
// Blocks nobody touched keep their own spelling and the gaps between them.
export function write(doc:Node,original:string):string{
  const source=unix(original),blocks=blocksOf(doc),pieces=piecesOf(source),used=new Set<number>();
  if(!blocks.length)return '';
  const byKey=new Map<string,number[]>();
  pieces.forEach((piece,i)=>{const list=byKey.get(piece.key);if(list)list.push(i);else byKey.set(piece.key,[i])});
  let out='',before=-2;
  blocks.forEach((node,i)=>{
    const known=byKey.get(key(node))?.filter(index=>!used.has(index))??[];
    const index=known.includes(before+1)?before+1:known[0]??-2,piece=pieces[index];
    if(piece)used.add(index);
    out+=i?piece&&index===before+1?source.slice(pieces[before].end,piece.start):'\n\n':index===0?source.slice(0,piece.start):'';
    out+=piece?source.slice(piece.start,piece.end):spell(node);
    before=piece?index:-2;
  });
  out+=/\s*$/.exec(source)![0];
  return equal(parsed(out),blocks)?out:blocks.map(spell).join('\n\n');
}

const letters=(text:string)=>text.replace(/^[\s>]*(?:[-*+]\s+)*\d+[.)]\s/gm,'').replace(/[^\p{L}\p{N}]+/gu,'');
// False when the text holds something this editor cannot show, such as raw
// HTML, a picture or a reference link. It would be lost on the first save.
export function keeps(source:string):boolean{
  try{return letters(unix(source))===letters(write(read(source),''))}catch{return false}
}
