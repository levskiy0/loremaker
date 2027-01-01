import {expect,test} from 'vitest';
import {nudge} from '../../studio/views/layout';

test('a spot in sight moves nothing, up to the very edge',()=>{
  for(const at of [-400,-399,0,400])expect(nudge(at,400)).toBe(0);
});
test('a covered spot returns by the shortest way and leaves room for its card',()=>{
  expect(450+nudge(450,400)).toBe(320);
  expect(-450+nudge(-450,400)).toBe(-320);
});
test('a board smaller than a card puts the spot in the middle',()=>{
  expect(70+nudge(70,50)).toBe(0);
  expect(-70+nudge(-70,50)).toBe(0);
});
