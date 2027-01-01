import {expect,test} from 'vitest';
import {everything,filtered,flipped,folderOf,question,show,showOnly,shownAs,stateOf,withParts,type Branch,type Filter} from '../../studio/views/visibility';

// Places hold a coast with a cape in it, and hills. Ores have no folders.
const coast=folderOf('coast'),cape=folderOf('cape'),hills=folderOf('hills');
const whole=(id:string,below:string[]=[]):Branch=>({own:[id],below,above:[]});
const places=whole('places',[coast,cape,hills]),ores=whole('ores');
const onCoast:Branch={own:[coast],below:[cape],above:['places']},onCape:Branch={own:[cape],below:[],above:[coast,'places']};
const look=(filter:Filter)=>[['places'],[coast,'places'],[cape,coast,'places'],[hills,'places'],['ores']].map(path=>shownAs(filter,path)).join(' ');

test('a category is hidden and shown again without touching the others',()=>{
  expect(look(everything)).toBe('all all all all all');
  expect(filtered(everything)).toBe(false);
  const less=show(everything,places,'off');
  expect(look(less)).toBe('off off off off all');
  expect(filtered(less)).toBe(true);
  // The records at hand are enough for that.
  expect(question(less)).toBeUndefined();
  expect(show(less,places,'all')).toEqual(everything);
  expect(shownAs(less,['new'])).toBe('all');
});

test('a category or a folder can stand alone or bring its links along',()=>{
  expect(look(showOnly(['places']))).toBe('all all all all off');
  expect(look(showOnly(['places'],true))).toBe('all all all all linked');
  const alone=showOnly([coast]);
  expect(look(alone)).toBe('off all all off off');
  expect(shownAs(alone,['new'])).toBe('off');
  expect(look(show(alone,ores,'linked'))).toBe('off all all off linked');
  expect(question(show(alone,ores,'linked'))).toEqual({type:'around',rest:'off',all:['coast'],linked:['ores'],off:[]});
  expect(question(showOnly(['places'],true))).toEqual({type:'around',rest:'linked',all:['places'],linked:[],off:[]});
});

test('a folder goes with what is around it until it is named',()=>{
  const less=show(everything,onCoast,'off');
  expect(look(less)).toBe('all off off all all');
  expect(question(less)).toEqual({type:'around',rest:'all',all:[],linked:[],off:['coast']});
  const part=show(less,onCape,'all');
  expect(look(part)).toBe('all off all all all');
  // Naming the whole forgets the exceptions in it.
  expect(show(part,onCoast,'all')).toEqual(everything);
  expect(look(show(part,places,'off'))).toBe('off off off off all');
  // The same as around it is no exception.
  expect(show(less,onCape,'off')).toEqual(less);
  expect(question(show(everything,ores,'linked'))).toMatchObject({rest:'all',linked:['ores']});
});

test('the eye shows a branch that is partly away and hides one that is whole',()=>{
  const less=show(everything,onCoast,'off');
  expect([stateOf(less,places),stateOf(less,onCoast),stateOf(less,onCape),stateOf(less,ores)]).toEqual([undefined,'off','off','all']);
  expect(flipped(less,places)).toEqual(everything);
  expect(look(flipped(everything,places))).toBe('off off off off all');
  expect(look(flipped(less,onCoast))).toBe('all all all all all');
  expect(look(flipped(showOnly(['places'],true),ores))).toBe('all all all all all');
  const several:Branch={own:['places','ores'],below:[],above:[]};
  expect(stateOf(showOnly(['places']),several)).toBeUndefined();
  expect(look(flipped(showOnly(['places']),several))).toBe('all all all all all');
});

test('steps and skills stay off the graph and go with their owner',()=>{
  const parts=[{of:'quests',id:'steps'}],as=(filter:Filter,asked=false)=>shownAs(withParts(filter,parts,asked),['steps']);
  expect(as(everything)).toBe('off');
  expect(as(everything,true)).toBe('all');
  // A hidden process hides its steps, whatever the setting says.
  expect(as({rest:'all',set:{quests:'off'}},true)).toBe('off');
  expect(as(showOnly(['quests']))).toBe('all');
  expect(as(showOnly(['people'],true))).toBe('off');
  expect(as(showOnly(['people'],true),true)).toBe('linked');
  // A choice of their own is kept.
  expect(as({rest:'all',set:{steps:'all'}})).toBe('all');
  expect(shownAs(withParts(everything,parts,false),['people'])).toBe('all');
});
