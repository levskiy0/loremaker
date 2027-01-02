import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect,test} from 'vitest';

// A rule like `.bar:has(.switch)>:not(h1)` can speak of any element at all. The
// browser then walks every element of the page after each change of a word, and
// a drawing of five thousand shapes moves at three frames a second.
const split=(text:string,at:RegExp)=>{
  const parts=[''];let deep=0;
  for(const sign of text){if('(['.includes(sign))deep++;if(')]'.includes(sign))deep--;if(!deep&&at.test(sign))parts.push('');else parts[parts.length-1]+=sign}
  return parts.map(part=>part.trim()).filter(Boolean);
};
// Inside of `:where()` or `:is()` a part counts as much as outside.
function broad(selector:string):boolean{
  const last=split(selector,/[\s>+~]/).at(-1)!,inner=[...selector.matchAll(/:(?:is|where)\(/g)].flatMap(found=>{
    let deep=1,end=found.index+found[0].length;const start=end;
    while(deep&&end<selector.length){if(selector[end]==='(')deep++;if(selector[end]===')')deep--;end++}
    return split(selector.slice(start,end-1),/,/);
  });
  return /:has\(/.test(selector)&&/^(\*|:(?!root|is\(|where\())/.test(last)||inner.some(part=>split(part,/[\s>+~]/).length>1&&broad(part));
}
const files=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(item=>item.isDirectory()?files(join(dir,item.name)):item.name.endsWith('.css')?[join(dir,item.name)]:[]);

test('the check knows a rule about any element from a rule about a known one',()=>{
  expect(['.a:has(.b)>:not(h1)','.a:has(.b) *','.a:has(.b) :hover','.m:where(.a *,.a:has(.b)>*)'].map(broad)).toEqual([true,true,true,true]);
  expect(['.a:has(.b)>:is(.c,.d)','.a:has(.b) .c:not(h1)','.a:has(> .b)','.a>:not(h1)','.a:is(:hover,:has(input:not(:focus)))'].map(broad)).toEqual([false,false,false,false,false]);
});
test('no style makes the browser walk the whole page after every change',()=>{
  const found=files('studio').flatMap(file=>[...readFileSync(file,'utf8').replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/([^{}]+)\{/g)]
    .flatMap(([,list])=>split(list,/,/)).filter(broad).map(one=>file+' '+one));
  expect(found).toEqual([]);
});
