import {describe,expect,test} from 'vitest';
import {addDays,daysBetween,guess,lanesOf,laneOf,span,ticks} from '../../studio/views/scheduleModel';

describe('days',()=>{
  test('cross months, leap years and summer time without losing a day',()=>{
    expect(addDays('2028-02-28',1)).toBe('2028-02-29');
    expect(addDays('2026-01-01',-1)).toBe('2025-12-31');
    for(let day='2026-03-20';day<'2026-04-05';day=addDays(day,1))expect(daysBetween(day,addDays(day,1))).toBe(1);
  });
  test('the time of a moment survives a move by days',()=>expect(addDays('2026-05-31T09:30:00Z',1)).toBe('2026-06-01T09:30:00Z'));
  test('the shown span holds every bar with room around it',()=>{
    const {from,to}=span([{start:'2026-03-10',end:'2026-03-12'},{start:'2026-05-01'}],'2026-04-01');
    expect(from<'2026-03-10'&&to>'2026-05-01').toBe(true);
  });
  test('a far date does not make a page of a million columns',()=>{
    const {from,to}=span([{start:'0001-01-01'},{start:'9999-12-31'}],'2026-04-01');
    expect(daysBetween(from,to)).toBeLessThanOrEqual(3700);
  });
  test('month labels start on the first of the month',()=>
    expect(ticks('2026-01-20','2026-03-10','month').map(item=>item.at)).toEqual(['2026-02-01','2026-03-01']));
});
describe('choosing fields',()=>{
  const field=(key:string,type:string,rest={})=>({key,label:key,type,definition:{key,type,name:key,...rest}});
  test('a list wins over a link, and a link over yes and no',()=>{
    const columns=[field('late','boolean'),field('who','reference'),field('stage','enum',{options:['a']})];
    expect(guess(columns).lanes).toBe('stage');
    expect(guess(columns.slice(0,2)).lanes).toBe('who');
  });
  test('two dates are a start and an end, in the order they are named',()=>{
    expect(guess([field('due','date'),field('start','date')])).toMatchObject({start:'start',end:'due'});
    expect(guess([field('due','date')])).toMatchObject({start:'due'});
    expect(guess([field('due','date')]).end).toBeUndefined();
  });
  test('own words get a column of their own after the listed ones',()=>{
    const lanes=lanesOf({name:'Stage',type:'enum',options:[{key:'a',label:'A'}]},[{stage:'b'},{stage:'a'},{stage:null}],'stage');
    expect(lanes.map(lane=>lane.name)).toEqual(['A','b','Not set']);
    expect(lanes[0].value).toBe('a');
  });
  test('people are columns by their record, not by their name',()=>{
    const ana={ref:{project:'p',id:'1'},name:'Ana'},other={ref:{project:'p',id:'2'},name:'Ana'};
    const lanes=lanesOf({name:'Who',type:'reference'},[{who:ana},{who:other}],'who');
    expect(lanes.map(lane=>lane.id)).toEqual(['1','2']);
    expect(laneOf(ana)).toBe('1');
    expect(lanes[0].value).toEqual({project:'p',id:'1'});
  });
  test('no is an answer, an empty field is not',()=>{
    const lanes=lanesOf({name:'Ready',type:'boolean'},[{ready:false},{ready:null}],'ready');
    expect(lanes.map(lane=>[lane.name,lane.value])).toEqual([['Yes',true],['No',false],['Not set',undefined]]);
    expect(laneOf(false)).not.toBe(laneOf(null));
  });
});
