import {describe,expect,it} from 'vitest';
import {accepts,arranged,replaced,childrenOf,dropPlace,movePlaces,moveRecord,pathOf,type StoredPlace,type Subject} from '../../studio/places/model';
import type {Entity} from '../../studio/entities/Drafts';

const all:StoredPlace[]=[{id:'lir',name:'Lir',kind:'records',of:'places'},{id:'port',name:'Port',kind:'records',of:'places',parent:'lir'},
  {id:'pier',name:'Pier',kind:'records',of:'places',parent:'port'},{id:'act',name:'Act',kind:'records',of:'quests'},
  {id:'world',name:'World',kind:'categories'},{id:'maps',name:'Maps',kind:'pages'}];
const doc=(rest:Partial<Entity>&{folder?:string})=>({lore:2,kind:'entity',id:'gate',name:'Gate',body:'',category:'places',...rest}) as Entity;
const lines=(category:string)=>category==='harbours'?['harbours','places']:[category];
const subject=(type:Subject['type'],id='x'):Subject=>({type,id,name:id});

describe('folders',()=>{
  it('keeps the category of a record when the folder belongs to one above it',()=>{
    const moved=moveRecord(doc({category:'harbours',parent:'tower'}),{folder:'port',name:''},all,lines);
    expect(moved).toMatchObject({category:'harbours',folder:'port'});
    expect(moved).not.toHaveProperty('parent');
  });
  it('changes the category only with the place',()=>{
    expect(moveRecord(doc({}),{folder:'act',name:''},all,lines)).toMatchObject({category:'quests',folder:'act'});
    const out=moveRecord(doc({folder:'port'}),{category:'places',name:''},all,lines);
    expect(out.category).toBe('places');expect(out).not.toHaveProperty('folder');
    const nested=moveRecord(doc({folder:'port'}),{record:'tower',name:''},all,lines);
    expect(nested.parent).toBe('tower');expect(nested).not.toHaveProperty('folder');
    expect(()=>moveRecord(doc({}),{folder:'gone',name:''},all,lines)).toThrow();
  });
  it('never puts a folder into itself, below itself or among strangers',()=>{
    for(const target of ['lir','port','pier','act','world'])expect(()=>movePlaces(all,['lir'],target),target).toThrow();
    expect(pathOf(movePlaces(all,['pier'],'lir'),'pier')).toEqual(['lir','pier']);
    expect(movePlaces(all,['port'],undefined).find(item=>item.id==='port')).not.toHaveProperty('parent');
  });
  it('moves what a deleted folder held one level up',()=>{
    expect(dropPlace(all,'port').find(item=>item.id==='pier')?.parent).toBe('lir');
    expect(dropPlace(all,'lir').find(item=>item.id==='port')).not.toHaveProperty('parent');
  });
  it('accepts each thing only where it belongs',()=>{
    expect(accepts(all,subject('record'),{folder:'port',name:''})).toBe(true);
    expect(accepts(all,subject('record'),{folder:'world',name:''})).toBe(false);
    expect(accepts(all,subject('record'),{record:'x',name:''})).toBe(false);
    expect(accepts(all,subject('record'),{name:''})).toBe(false);
    expect(accepts(all,subject('category'),{folder:'world',name:''})).toBe(true);
    expect(accepts(all,subject('category'),{folder:'port',name:''})).toBe(false);
    expect(accepts(all,subject('category'),{category:'y',name:''})).toBe(false);
    expect(accepts(all,subject('page'),{folder:'maps',name:''})).toBe(true);
    expect(accepts(all,subject('page'),{folder:'world',name:''})).toBe(false);
    expect(accepts(all,subject('folder','port'),{category:'places',name:''})).toBe(true);
    expect(accepts(all,subject('folder','port'),{category:'quests',name:''})).toBe(false);
    expect(accepts(all,subject('folder','lir'),{folder:'pier',name:''})).toBe(false);
  });
  it('lists the folders of one place only',()=>{
    const names=(...args:[string|undefined,StoredPlace['kind'],string?])=>childrenOf(all,...args).map(item=>item.id);
    expect(names(undefined,'records','places')).toEqual(['lir']);
    expect(names(undefined,'records','quests')).toEqual(['act']);
    expect(names('lir','records')).toEqual(['port']);
    expect(names(undefined,'pages')).toEqual(['maps']);
  });
  it('puts a folder only into one of its own kind and its own category',()=>{
    expect(accepts(all,subject('folder','pier'),{folder:'lir',name:''})).toBe(true);
    expect(accepts(all,subject('folder','pier'),{folder:'act',name:''})).toBe(false);
    expect(accepts(all,subject('folder','gone'),{folder:'lir',name:''})).toBe(false);
    // Only a record goes inside a record.
    for(const type of ['page','category','drawing'] as const)expect(accepts(all,subject(type),{record:'tower',name:''}),type).toBe(false);
    expect(accepts(all,subject('folder','maps'),{folder:'world',name:''})).toBe(false);
  });
  it('keeps drawings, boards and definitions in sections of their own',()=>{
    const more:StoredPlace[]=[...all,{id:'towns',name:'Towns',kind:'drawings'}];
    expect(accepts(more,subject('drawing'),{folder:'towns',name:''})).toBe(true);
    expect(accepts(more,subject('drawing'),{folder:'maps',name:''})).toBe(false);
    expect(accepts(more,subject('page'),{folder:'towns',name:''})).toBe(false);
    // The top of a section takes only what the section is made of.
    for(const [type,kind] of [['drawing','drawings'],['page','pages'],['category','categories']] as const)
      for(const top of ['drawings','pages','categories'] as const)expect(accepts(more,subject(type),{top,name:''}),type+' to '+top).toBe(kind===top);
    expect(accepts(more,subject('folder','maps'),{top:'pages',name:''})).toBe(true);
    expect(accepts(more,subject('folder','maps'),{top:'drawings',name:''})).toBe(false);
    expect(accepts(more,subject('folder','port'),{top:'categories',name:''})).toBe(false);
    expect(accepts(more,subject('record'),{top:'categories',name:''})).toBe(false);
  });
  it('sorts numbered folders the way people count',()=>{
    const acts=['Act 10','Act 2','Act 1'].map((name,i):StoredPlace=>({id:'a'+i,name,kind:'pages'}));
    expect(childrenOf(acts,undefined,'pages').map(item=>item.name)).toEqual(['Act 1','Act 2','Act 10']);
  });
});

describe('the order of sections',()=>{
  it('keeps what a person arranged and puts a new section beside its usual neighbour',()=>{
    expect(arranged(['a','b','c'],[])).toEqual(['a','b','c']);
    expect(arranged(['a','b','c'],['c','a'])).toEqual(['c','a','b']);
    expect(arranged(['new','a','b'],['b','a'])).toEqual(['new','b','a']);
    expect(arranged(['a'],['gone','a'])).toEqual(['a']);
  });
  it('moves one section to the place of another, in both directions',()=>{
    expect(replaced(['a','b','c','d'],'a','c')).toEqual(['b','c','a','d']);
    expect(replaced(['a','b','c','d'],'d','b')).toEqual(['a','d','b','c']);
    const same=['a','b'];
    expect(replaced(same,'a','a')).toBe(same);
    expect(replaced(same,'a','gone')).toBe(same);
  });
});
