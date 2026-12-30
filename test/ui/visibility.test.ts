import {expect,test} from 'vitest';
import {everything,filtered,flipped,show,showOnly,shownAs,type Filter} from '../../studio/views/visibility';

const all=['places','ores','people','notes'];
const look=(filter:Filter)=>all.map(id=>shownAs(filter,id)).join(' ');

test('a category is hidden and shown again without touching the others',()=>{
  expect(look(everything)).toBe('all all all all');
  expect(filtered(everything)).toBe(false);
  const less=show(everything,['ores','notes'],'off',all);
  expect(look(less)).toBe('all off all off');
  expect(filtered(less)).toBe(true);
  expect(look(show(less,['ores'],'off',all))).toBe('all off all off');
  const back=show(less,['ores','notes'],'all',all);
  expect(look(back)).toBe('all all all all');
  expect(filtered(back)).toBe(false);
  // A category made later is on the graph, as nobody has hidden it.
  expect(shownAs(less,'new')).toBe('all');
});

test('one category can stand alone or bring its links along',()=>{
  const alone=showOnly(['places'],all),linked=showOnly(['places'],all,true);
  expect(look(alone)).toBe('all off off off');
  expect(look(linked)).toBe('all linked linked linked');
  expect([filtered(alone),filtered(linked)]).toEqual([true,true]);
  expect(shownAs(alone,'new')).toBe('off');
  // Places with the ores found there, and nothing else.
  expect(look(show(alone,['ores'],'linked',all))).toBe('all linked off off');
  expect(look(show(linked,['people','notes'],'off',all))).toBe('all linked off off');
  expect(look(show(linked,['ores'],'all',all))).toBe('all all linked linked');
});

test('asking for links keeps what was hidden, and showing everything ends the filter',()=>{
  const less=show(everything,['notes'],'off',all);
  expect(look(show(less,['ores'],'linked',all))).toBe('all linked all off');
  const alone=showOnly(['places'],all);
  expect(show(alone,['ores','people','notes'],'all',all)).toBe(everything);
  expect(look(show(alone,['places'],'off',all))).toBe('off off off off');
  expect(filtered(show(alone,['places'],'off',all))).toBe(true);
});

test('the eye shows a branch that is partly away and hides one that is whole',()=>{
  const less=show(everything,['ores'],'off',all);
  expect(look(flipped(less,['ores','people'],all))).toBe('all all all all');
  expect(look(flipped(less,['places','people'],all))).toBe('off off off all');
  expect(look(flipped(showOnly(['places'],all,true),['ores'],all))).toBe('all all linked linked');
});
