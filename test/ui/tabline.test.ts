import {expect,test} from 'vitest';
import {fitting} from '../../studio/kit/TabLine';

test('all tabs stay when they fit exactly, without room kept for the menu',()=>expect(fitting([50,50,50],154,0,44)).toEqual([0,1,2]));
test('one pixel less moves the last ones under the menu',()=>expect(fitting([50,50,50],153,0,44)).toEqual([0,1]));
test('the open tab stays in sight and in its place',()=>expect(fitting([50,50,50,50],150,3,44)).toEqual([0,3]));
test('nothing jumps over a wide tab',()=>expect(fitting([50,300,20],200,0,44)).toEqual([0]));
test('a very narrow line still shows where the reader is',()=>expect(fitting([80,80,80],60,1,44)).toEqual([1]));
