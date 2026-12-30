import {describe,expect,test} from 'vitest';
import {add,articles,edit,free,move,remove,rename,split} from '../../studio/entities/documents';

const body='Story\n\n<!-- document: Smelting -->\n\nKeep shut.\n\n<!-- document: Trade -->\n\n- one\n- two\n';
const names=(text:string)=>split(text).documents.map(item=>item.name);
describe('documents of a record',()=>{
  test('a text without documents is the article, byte for byte',()=>{
    for(const text of ['','\n# A\r\n\r\ntext  \n\n','see <!-- document: A --> inline','<!-- note: x -->\n<!-- document: -->'])expect(split(text)).toEqual({article:text,documents:[]});
  });
  test('each marker starts a document with its own text',()=>{
    expect(split(body)).toEqual({article:'Story',documents:[{id:'Smelting#0',name:'Smelting',text:'Keep shut.'},{id:'Trade#0',name:'Trade',text:'- one\n- two'}]});
    expect(split(body.replaceAll('\n','\r\n')).documents.map(item=>item.text)).toEqual(['Keep shut.','- one\r\n- two']);
    expect(split('<!--document:A-->\n<!-- document: A -->')).toEqual({article:'',documents:[{id:'A#0',name:'A',text:''},{id:'A#1',name:'A',text:''}]});
  });
  test('one text changes and the others stay',()=>{
    const next=edit(body,'Smelting#0','Keep shut.','Open it.');
    expect(split(next)).toEqual({...split(body),documents:[{id:'Smelting#0',name:'Smelting',text:'Open it.'},split(body).documents[1]]});
    expect(split(edit(body,undefined,'Story','Tale')).article).toBe('Tale');
    expect(names(edit(body,undefined,'Story',''))).toEqual(['Smelting','Trade']);
    // Without documents nothing is trimmed or added.
    expect(edit('a\n',undefined,'a\n','b\n\n')).toBe('b\n\n');
  });
  test('what is being typed keeps every space and empty line',()=>{
    for(const text of ['word ','word\n','word\n\n','\n','\n\nword','  indented',' ','a\r\n'])for(const id of [undefined,'Smelting#0','Trade#0']){
      const {article,documents}=split(body),before=id?documents.find(item=>item.id===id)!.text:article,next=edit(body,id,before,text),now=split(next);
      expect(id?now.documents.find(item=>item.id===id)!.text:now.article,JSON.stringify([id,text])).toBe(text);
      expect(edit(next,id,text,before)).toBe(body);
    }
  });
  test('an answer to an older text is refused, the same answer twice is not',()=>{
    expect(()=>edit(body,'Smelting#0','Older','Mine')).toThrow('somewhere else');
    expect(()=>edit(body,'Gone#0','','Mine')).toThrow('somewhere else');
    expect(edit(body,'Smelting#0','Older','Keep shut.')).toBe(body);
  });
  test('documents are added, named, moved and removed',()=>{
    expect(add('','Notes')).toBe('<!-- document: Notes -->\n');
    expect(split(add('\nStory\n','Notes'))).toEqual({article:'\nStory\n',documents:[{id:'Notes#0',name:'Notes',text:''}]});
    expect(names(rename(body,'Trade#0','  Who\n buys --> it '))).toEqual(['Smelting','Who buys –> it']);
    expect(rename(body,'Trade#0',' ')).toBe(body);
    expect(names(move(body,'Trade#0',-1))).toEqual(['Trade','Smelting']);
    expect(move(body,'Trade#0',1)).toBe(body);
    expect(names(remove(body,'Smelting#0'))).toEqual(['Trade']);
    expect(remove(remove(body,'Smelting#0'),'Trade#0')).toBe('Story');
  });
  test('the first article is named, moved and removed like any other',()=>{
    const all=(text:string)=>articles(text).map(item=>[item.name,item.text]);
    expect(all(body).map(([name])=>name)).toEqual(['Article','Smelting','Trade']);
    expect(articles('\n')).toEqual([]);
    const named=rename(body,'','Origins');
    expect(named.startsWith('<!-- document: Origins -->\n\nStory\n')).toBe(true);
    expect(all(named)).toEqual([['Origins','Story'],['Smelting','Keep shut.'],['Trade','- one\n- two']]);
    expect(rename(body,'','Article')).toBe(body);
    expect(all(move(body,'',1))).toEqual([['Smelting','Keep shut.'],['Article','Story'],['Trade','- one\n- two']]);
    expect(all(move(body,'Smelting#0',-1))).toEqual(all(move(body,'',1)));
    // The name it gets in the file is not taken by another article.
    expect(all(move(rename(body,'Trade#0','Article'),'',1)).map(([name])=>name)).toEqual(['Smelting','Article 2','Article']);
    expect(all(remove(body,''))).toEqual([['Smelting','Keep shut.'],['Trade','- one\n- two']]);
    expect(remove('Story','')).toBe('');
  });
  test('a document that is already gone never takes another one with it',()=>{
    expect(()=>remove(body,'Gone#0')).toThrow('somewhere else');
    expect(()=>move(body,'Gone#0',1)).toThrow('somewhere else');
  });
  test('a new name never repeats another one',()=>{
    expect(free([],'Document')).toBe('Document');
    expect(free(['Document','document 2'],'Document')).toBe('Document 3');
  });
  test('the page and the search read the same marker',()=>{
    const {documentLine}=require('../../core/v2/texts.cjs');
    for(const line of ['<!-- document: A -->','<!--document:A b-->  ','<!-- document: -->',' <!-- document: A -->','<!-- document: A --> x','<!-- Document: A -->'])
      expect(split(line).documents.length>0,line).toBe(new RegExp('^'+documentLine+'$').test(line));
  });
});
