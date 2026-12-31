import {expect,test} from 'vitest';
import {keeps,read,write} from '../../studio/entities/markdown';
import {ordered} from '../../studio/entities/inline';

const again=(source:string)=>write(read(source),source);
const texts=['','One line','a\nb\nc','# H\ntext\n## K\n\n\nmore\n','* a\n* b\n  * c\n\n- [ ] t\n- [x] d\n','| a | b |\n|---|--:|\n| 1 | 2 |','1. a\n1. b\n\n> q\n> r\n\n```js\nlet a_b=1 < 2;\n```',
  'x < y & z, snake_case, C:\\dir and [[Mara]]','text\n***\nmore','- a\n\n- b','a  \nb','same\n\nsame\n\nsame','```\ncode\n\nwith gap\n```\n\nend'];
test('text that was not touched stays in the file letter by letter',()=>{
  for(const source of texts){expect(keeps(source),source).toBe(true);expect(again(source)).toBe(source)}
  expect(again('a\r\n\r\nb')).toBe('a\n\nb');
});
test('an edit rewrites its own paragraph and leaves the others alone',()=>{
  const source='# Title\nfirst\n\n* old\n* list\n\n\nlast_word\n',doc=read(source);
  const blocks=[...doc.content.content],changed=read('new `x_y` & <z>, 2 * 3');
  expect(write(doc.copy(doc.content.replaceChild(1,changed.child(0))),source)).toBe('# Title\n\nnew `x_y` & <z>, 2 * 3\n\n* old\n* list\n\n\nlast_word\n');
  const moved=doc.type.create(null,[blocks[3],blocks[2],blocks[0]]);
  expect(write(moved,source)).toBe('last_word\n\n* old\n* list\n\n# Title\n');
});
test('what a person types is never taken for formatting',()=>{
  const plain=(text:string)=>{const doc=read('x');return doc.type.create(null,[doc.child(0).type.create(null,[doc.type.schema.text(text)])])};
  for(const text of ['*stars* and _lines_','# not a title','1. not a list','- dash','<b>tag</b>','a `tick`','[x](y)','> quote','| a | b |','x &lt; y','***','snake_case']){
    const doc=plain(text),saved=write(doc,'');
    expect(read(saved).textContent,saved).toBe(text);
    expect(read(saved).eq(doc),saved).toBe(true);
  }
  expect(write(plain('snake_case, 5 < 6 & [note]'),'')).toBe('snake_case, 5 < 6 & [note]');
});
test('empty paragraphs at the end are not written',()=>{
  const doc=read('one'),empty=doc.child(0).type.create();
  expect(write(doc.type.create(null,[doc.child(0),empty,empty]),'one')).toBe('one');
  expect(write(doc.type.create(null,[empty]),'one')).toBe('');
});
test('text the editor would damage is recognised',()=>{
  for(const source of ['![map](assets/map.png) here','<!-- keep: agent -->\n\n<div class="x">y</div>','[a][1]\n\n[1]: http://z.z','<img src=x onerror="boom()">','a<br>b'])expect(keeps(source),source).toBe(false);
});
test('a long article is written quickly',()=>{
  const source=Array.from({length:900},(_,i)=>i%9?'Paragraph '+i+' with **bold** and some_name text that goes on for a while.':'## Part '+i).join('\n\n'),doc=read(source);
  write(doc,source);
  const next=doc.copy(doc.content.replaceChild(400,read('changed').child(0))),start=process.cpuUsage();
  expect(write(next,source)).toContain('\n\nchanged\n\n');
  expect(process.cpuUsage(start).user/1000).toBeLessThan(200);
});
test('two quick saves follow each other, and a refused one does not block the next',async()=>{
  const before={current:'a'},seen:string[]=[];
  let stored='a';
  const save=ordered(before,async(from,next)=>{
    await new Promise(done=>setTimeout(done,5));
    seen.push(from+'>'+next);
    if(stored!==from||next==='bad')throw Error('refused');
    stored=next;
  });
  const all=await Promise.allSettled([save('b'),save('bad'),save('c')]);
  expect(all.map(item=>item.status)).toEqual(['fulfilled','rejected','fulfilled']);
  expect(seen).toEqual(['a>b','b>bad','b>c']);
});
