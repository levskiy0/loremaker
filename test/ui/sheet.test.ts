import {expect,test} from 'vitest';
import {settle} from '../../studio/kit/sheet';

test('a released sheet settles where the finger was taking it',()=>{
  const at=(shown:number,speed=0)=>settle(shown,speed,400,800);
  expect([at(400),at(300),at(239),at(590),at(610)]).toEqual(['rest','rest','closed','rest','tall']);
  // A quick flick decides more than the place.
  expect([at(390,.6),at(700,.6),at(400,-.6),at(390,.4)]).toEqual(['closed','rest','tall','rest']);
});
