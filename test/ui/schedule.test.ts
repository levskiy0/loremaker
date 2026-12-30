import {describe,expect,test} from 'vitest';
import {addDays,daysBetween,guess,lanesOf,laneOf,readable,span,ticks} from '../../studio/views/scheduleModel';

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
describe('the header and its edges',()=>{
  test('the first and the last year of the calendar end instead of running forever',()=>{
    const first=span([{start:'0000-06-01'}],'2026-04-01'),last=span([{start:'9999-12-31'}],'2026-04-01');
    expect(first.from).toBe('0001-01-01');
    expect(daysBetween(first.from,first.to)).toBeGreaterThan(100);
    expect(ticks(first.from,first.to,'month').length).toBeGreaterThan(2);
    expect(ticks(last.from,last.to,'day').at(-1)?.at).toBe('9999-12-31');
  });
  test('a day outside the calendar stays where it was',()=>{
    expect(addDays('9999-12-31',1)).toBe('9999-12-31');
    expect(addDays('9999-12-30',1)).toBe('9999-12-31');
    expect(addDays('not a day',1)).toBe('not a day');
  });
  test('weeks start on Monday, years on the first of January, days are all there',()=>{
    expect(ticks('2026-12-28','2027-01-12','week').map(item=>item.at)).toEqual(['2026-12-28','2027-01-04','2027-01-11']);
    expect(ticks('2025-06-01','2027-02-01','year')).toEqual([{at:'2026-01-01',label:'2026'},{at:'2027-01-01',label:'2027'}]);
    expect(ticks('2026-02-27','2026-03-01','day').map(item=>item.label)).toEqual(['27','28','1']);
  });
  test('January carries its year, other months do not',()=>{
    const labels=ticks('2026-11-15','2027-02-02','month').map(item=>item.label);
    expect(labels.map(label=>/2027/.test(label))).toEqual([false,true,false]);
    expect(labels.some(label=>/2026/.test(label))).toBe(false);
  });
  test('few bars still get four months, and today is in the middle of a very long span',()=>{
    const {from,to}=span([],'2026-04-01');
    expect(from<'2026-04-01'&&to>'2026-04-01').toBe(true);
    expect(daysBetween(from,to)).toBe(120);
    const long=span([{start:'1900-01-01'},{start:'2100-01-01'}],'2026-04-01');
    expect(long.from<'2026-04-01'&&long.to>'2026-04-01').toBe(true);
    expect(span([{start:'1900-01-01'},{start:'1950-01-01'}],'2026-04-01').from<'1900-01-01').toBe(true);
  });
});
test('a value on a card reads like a person wrote it',()=>{
  const thin='\u202f',wide='\u00a0';
  expect([readable(1234567.5),readable(999),readable('1234.50',{name:'Sum',type:'decimal',unit:'USD'}),readable(3,{name:'Height',type:'number',unit:'cm'})])
    .toEqual(['1'+thin+'234'+thin+'567.5','999','1'+thin+'234.50'+wide+'USD','3'+wide+'cm']);
  expect([readable('1234'),readable(null),readable(''),readable(0)]).toEqual(['1234','','','0']);
  expect([readable(true,{name:'Urgent',type:'boolean'}),readable(true),readable(false,{name:'Urgent',type:'boolean'})]).toEqual(['Urgent','Yes','']);
  const stage={name:'Stage',type:'enum',options:[{key:'a',label:'In work'}]};
  expect([readable('a',stage),readable('own',stage)]).toEqual(['In work','own']);
  expect(readable('2026-05-31',{name:'Due',type:'date'})).toMatch(/31/);
  expect(readable('2026-05-31',{name:'Due',type:'date'})).not.toMatch(/2026/);
  expect([readable({ref:{project:'p',id:'1'},name:'Ana'}),readable({ref:{project:'p',id:'1'}}),readable(['a',null,'b']),readable({a:1})]).toEqual(['Ana','Untitled','a, b','']);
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
