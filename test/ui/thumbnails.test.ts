import {beforeEach,expect,test,vi} from 'vitest';
import {Thumbnails,thumbnailsOf} from '../../studio/entities/thumbnails';

const revoked:string[]=[];
let made=0;
beforeEach(()=>{
  revoked.length=0;made=0;
  vi.stubGlobal('URL',Object.assign(URL,{createObjectURL:()=>'blob:'+ ++made,revokeObjectURL:(url:string)=>{revoked.push(url)}}));
});
const asset=(id:string)=>({collection:'c',id});
const image=(bytes:number)=>({state:'ready',type:'image/webp',data:btoa('x'.repeat(bytes))});

test('never holds more than its limit and frees the picture used longest ago',async()=>{
  const cache=new Thumbnails(async()=>image(40),100);
  await cache.want(asset('a'),64);await cache.want(asset('b'),64);
  cache.get(asset('a'),64);
  await cache.want(asset('d'),64);
  expect(cache.bytes).toBe(80);
  expect(revoked).toEqual(['blob:2']);
  expect(cache.get(asset('a'),64).state).toBe('ready');
  expect(cache.get(asset('b'),64).state).toBe('loading');
});
test('reads one image once however many places show it, four at a time',async()=>{
  let running=0,most=0;
  const load=vi.fn(async()=>{most=Math.max(most,++running);await new Promise(r=>setTimeout(r,2));running--;return image(1)});
  const cache=new Thumbnails(load);
  await Promise.all(Array.from({length:30},(_,i)=>cache.want(asset(String(i%10)),64)));
  expect(load).toHaveBeenCalledTimes(10);
  expect(most).toBe(4);
});
test('a replaced image is read again without a blank moment',async()=>{
  const cache=new Thumbnails(async()=>image(3));
  await cache.want(asset('a'),64);
  cache.forget(asset('a'));
  const again=cache.want(asset('a'),64);
  expect(cache.get(asset('a'),64)).toEqual({state:'ready',url:'blob:1'});
  await again;
  expect(cache.get(asset('a'),64).url).toBe('blob:2');
  expect(cache.bytes).toBe(3);
});
test('a lost connection is not a missing image',async()=>{
  const load=vi.fn(async():Promise<{state:string,type?:string,data?:string}>=>{throw Error('offline')});
  const cache=new Thumbnails(load);
  await cache.want(asset('a'),64);
  expect(cache.get(asset('a'),64).state).toBe('loading');
  load.mockResolvedValue({state:'missing'});
  await cache.want(asset('a'),64);
  expect(cache.get(asset('a'),64).state).toBe('missing');
});
test('a picture asked for during a save appears by itself once the save is over',async()=>{
  let left=2;
  const query=vi.fn(async()=>{if(left-->0)throw Error('INDEX_PENDING');return image(3)});
  const cache=thumbnailsOf({query,subscribe:()=>()=>{}} as never,'p');
  await cache.want(asset('a'),64);
  expect(cache.get(asset('a'),64).state).toBe('ready');
  expect(query).toHaveBeenCalledTimes(3);
});
