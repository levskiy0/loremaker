import {describe,expect,test} from 'vitest';
import {legs,labelsOf,dimensionLine,inside,apply,followed,fitted,onWall,bent,top,away,along,area,bendOf,bounds,boundsOf,convert,copies,cut,flatten,footprints,hit,length,mark,measure,mirrored,moved,path,snap,square,stretch,withPoint,withoutPoint,inserted,spanWall,widened,thickened,backwards,marksOf,nextMark,type Corner,type Shape,type Sheet} from '../../studio/drawing/model';
import {sideView} from '../../studio/drawing/section';
import {findIssues} from '../../studio/drawing/checks';
import {inUnit,readExchange,writeExchange} from '../../studio/drawing/exchange';
import {afloat,layered,natureOf,terrainOf} from '../../studio/drawing/terrain';
import {withoutRecord} from '../../studio/pages/detach';

const line=(id:string,points:number[][],rest={})=>({id,type:'line',points,...rest}) as Shape;
const room=(id:string,x:number,y:number,w:number,h:number,rest={})=>({id,type:'room',points:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],...rest}) as Shape;
const wall=(id:string,a:number[],b:number[],rest={})=>({id,type:'wall',points:[a,b],width:.2,...rest}) as Shape;
const item=(id:string,at:number[],size:number[],rest={})=>({id,type:'item',at,size,...rest}) as Shape;
const round=(value:unknown):unknown=>typeof value==='number'?Math.round(value*1000)/1000+0:Array.isArray(value)?value.map(round):value;

describe('lines and arcs',()=>{
  test('a bend of one is a half circle that bulges to the left of the way',()=>{
    const half=[[0,0,1],[10,0]] as [number,number,number?][];
    expect(length(half)).toBeCloseTo(Math.PI*5,1);
    const box=bounds(flatten(half));
    expect([box.x,box.width]).toEqual([0,10]);
    expect(box.y).toBeCloseTo(-5,1);
    expect(path(half)).toBe('M0 0A5 5 0 0 1 10 0');
    expect(path([[0,0,-1],[10,0]])).toBe('M0 0A5 5 0 0 0 10 0');
    // More than half of a circle takes the long way round.
    expect(path([[0,0,2],[10,0]])).toBe('M0 0A6.25 6.25 0 1 1 10 0');
  });
  test('a corner pulled aside gives its bend back',()=>{
    expect(bendOf([0,0],[10,0],[5,-5])).toBeCloseTo(1);
    expect(bendOf([0,0],[10,0],[5,2.5])).toBeCloseTo(-.5);
    expect(bendOf([0,0],[10,0],[5,.01],.1)).toBe(0);
    expect(bendOf([3,3],[3,3],[9,9])).toBe(0);
  });
  test('a closed outline measures its area, with arcs as well',()=>{
    expect(area([[0,0],[4,0],[4,3],[0,3]])).toBe(12);
    expect(area([[0,3],[4,3],[4,0],[0,0]])).toBe(12);
    expect(area([[0,0,1],[2,0,1]])).toBeCloseTo(Math.PI,1);
    expect(path([[0,0],[4,0],[4,3]],true)).toBe('M0 0L4 0L4 3Z');
    expect(length([[0,0],[4,0],[4,3]],true)).toBe(12);
  });
});

describe('drawing with precision',()=>{
  const shapes=[line('a',[[0,0],[10,0]]),item('i',[20,20],[4,2])];
  test('a corner wins over a line, a line over the grid',()=>{
    expect(snap([10.3,.2],{shapes,step:1,near:.5})).toEqual({at:[10,0],on:'point',shape:'a'});
    expect(snap([4.4,.3],{shapes,step:1,near:.5})).toEqual({at:[4,0],on:'line',shape:'a'});
    expect(snap([4.4,3.6],{shapes,step:1,near:.5})).toEqual({at:[4,4],on:'grid'});
    expect(snap([4.44,3.66],{shapes,near:.5})).toEqual({at:[4.44,3.66],on:undefined});
    expect(snap([17.8,19.1],{shapes,step:5,near:.5})).toEqual({at:[18,19],on:'point',shape:'i'});
    // The shape in hand never sticks to itself.
    expect(snap([10.3,.2],{shapes,step:1,near:.5,skip:new Set(['a'])}).on).toBe('grid');
  });
  test('a grid of a tenth leaves no crumbs behind the point',()=>{
    expect(snap([.31,.69],{shapes:[],step:.1,near:0}).at).toEqual([.3,.7]);
  });
  test('Shift keeps the way straight or at 45 degrees and a typed length is exact',()=>{
    expect(round(square([0,0],[10,1]))).toEqual([10,0]);
    expect(round(square([0,0],[1,-10]))).toEqual([0,-10]);
    expect(round(square([0,0],[5,6]))).toEqual([5.5,5.5]);
    expect(round(along([0,0],[3,4],10))).toEqual([6,8]);
    expect(along([1,1],[1,1],5)).toEqual([6,1]);
  });
  test('the smallest thing under the pointer is picked first',()=>{
    const all=[room('r',0,0,10,10),item('t',[5,5],[2,2]),{id:'p',type:'place',at:[5,5]} as Shape,wall('w',[0,0],[10,0],{width:1})];
    expect(hit(all,[5,5],.2)?.id).toBe('p');
    expect(hit(all,[5.8,5.8],.2)?.id).toBe('t');
    expect(hit(all,[8,8],.2)?.id).toBe('r');
    expect(hit(all,[5,.4],.05)?.id).toBe('w');
    expect(hit(all,[20,20],.2)).toBeUndefined();
    expect(hit([line('l',[[0,0],[10,0]])],[5,.3],.2)).toBeUndefined();
  });
});

describe('changing shapes',()=>{
  test('points are moved, added and taken away, never below what the shape needs',()=>{
    const way=line('a',[[0,0,.5],[10,0],[10,10]]);
    expect(withPoint(way,0,[1,1])).toMatchObject({points:[[1,1,.5],[10,0],[10,10]]});
    expect(inserted(way,1,[10,5])).toMatchObject({points:[[0,0,.5],[10,0],[10,5],[10,10]]});
    expect(withoutPoint(way,1)).toMatchObject({points:[[0,0,.5],[10,10]]});
    expect(withoutPoint(line('b',[[0,0],[1,1]]),0)).toBeUndefined();
    expect(withoutPoint(room('r',0,0,1,1),0)).toMatchObject({points:[[1,0],[1,1],[0,1]]});
  });
  test('moving and mirroring keep sizes, and arcs turn over',()=>{
    expect(moved(line('a',[[0,0,.5],[10,0]]),2,3)).toMatchObject({points:[[2,3,.5],[12,3]]});
    expect(moved({id:'d',type:'dimension',from:[0,0],to:[4,0]} as Shape,1,1)).toMatchObject({from:[1,1],to:[5,1]});
    expect(mirrored(line('a',[[1,0,.5],[3,2]]),0,'x')).toMatchObject({points:[[-1,0,-.5],[-3,2]]});
    expect(mirrored(item('i',[2,3],[4,1],{turn:30}),5,'y')).toMatchObject({at:[2,7],turn:-30});
    expect(mirrored({id:'d',type:'dimension',from:[0,0],to:[4,0],offset:2} as Shape,0,'y')).toMatchObject({offset:-2});
  });
  test('a longer blade moves only its tip, with everything that meets there',()=>{
    const blade={id:'blade',type:'area',points:[[0,0],[80,0],[90,2.5],[80,5],[0,5]]} as Shape;
    const size={id:'size',type:'dimension',from:[0,2.5],to:[90,2.5]} as Shape,grip=line('grip',[[-20,2.5],[0,2.5]]);
    const next=stretch([blade,size,grip],size,100);
    expect(next.map(shape=>shape.id).sort()).toEqual(['blade','size']);
    expect(next.find(shape=>shape.id==='blade')).toMatchObject({points:[[0,0],[80,0],[100,2.5],[80,5],[0,5]]});
    expect(next.find(shape=>shape.id==='size')).toMatchObject({from:[0,2.5],to:[100,2.5]});
    expect(stretch([blade,size],size,90)).toEqual([]);
    expect(stretch([blade,size],size,0)).toEqual([]);
  });
  test('a sword is one body: what touches behind the blade goes along',()=>{
    const area=(id:string,x:number,y:number,w:number,h:number)=>room(id,x,y,w,h,{type:'area'});
    const blade=area('blade',0,0,6,80),guard=area('guard',-5,80,16,3),grip=area('grip',1,83,4,12),away=area('away',30,80,4,12),size={id:'size',type:'dimension',from:[0,0],to:[0,80]} as Shape;
    const next=new Map(stretch([blade,guard,grip,away,size],size,90,true).map(shape=>[shape.id,shape.points?.[0]]));
    expect(Object.fromEntries(next)).toEqual({blade:[0,0],guard:[-5,90],grip:[1,93],size:undefined});
    expect(stretch([blade,guard,grip,away,size],size,90).map(shape=>shape.id).sort()).toEqual(['blade','size']);
  });
  test('a wider room takes its wall along, and a sized thing grows on one side',()=>{
    const hall=room('hall',0,0,6,4),right=wall('right',[6,0],[6,4]),far=wall('far',[9,0],[9,4]),size={id:'s',type:'dimension',from:[0,0],to:[6,0]} as Shape;
    const next=stretch([hall,right,far,size],size,8);
    expect(next.find(shape=>shape.id==='hall')).toMatchObject({points:[[0,0],[8,0],[8,4],[0,4]]});
    expect(next.find(shape=>shape.id==='right')).toMatchObject({points:[[8,0],[8,4]]});
    expect(next.some(shape=>shape.id==='far')).toBe(false);
    const table=item('table',[2,1],[4,2]),of={id:'s',type:'dimension',from:[0,0],to:[4,0]} as Shape;
    expect(stretch([table,of],of,6).find(shape=>shape.id==='table')).toMatchObject({at:[3,1],size:[6,2]});
  });
  test('shapes of another sheet stay as they are',()=>{
    const upper=room('up',0,0,6,4,{sheet:'f2'}),size={id:'s',type:'dimension',sheet:'f1',from:[0,0],to:[6,0]} as Shape;
    expect(stretch([upper,size],size,8).map(shape=>shape.id)).toEqual(['s']);
  });
});

test('units are converted, unknown ones are refused',()=>{
  expect(convert(1.2,'m','cm')).toBe(120);
  expect(convert(95,'cm','m')).toBe(.95);
  expect(convert(.1,'m','mm')).toBe(100);
  expect(convert(3,'CM','cm')).toBe(3);
  expect(convert(3,'kg','cm')).toBeUndefined();
  expect(convert(3,'constructor','cm')).toBeUndefined();
  expect([measure(1.256,'m'),measure(95,'cm'),measure(1e-9,'m')]).toEqual(['1.26 m','95 cm','0 m']);
});

test('a row of shelves stands along its own turn',()=>{
  const row=item('s',[0,0],[1,.4],{count:3,step:2,turn:90});
  expect(copies(row).map(at=>round(at))).toEqual([[0,0],[0,2],[0,4]]);
  expect(footprints(row)).toHaveLength(3);
  const {x,y,width,height}=boundsOf(row);
  expect(round([x,y,width,height])).toEqual([-.2,-.5,.4,5]);
});
test('a line is cut into the parts inside an outline',()=>{
  // A room with a niche is met twice.
  const niche=[[0,0],[10,0],[10,4],[7,4],[7,2],[3,2],[3,4],[0,4]] as [number,number][];
  expect(round(cut(niche,[-5,3],[15,3]))).toEqual([[5,8],[12,15]]);
  expect(cut(niche,[-5,9],[15,9])).toEqual([]);
});
test('a mark stands in the middle of what it names',()=>{
  expect(mark(room('r',0,0,4,2))).toEqual([2,1]);
  expect(mark(line('l',[[0,0],[10,0],[10,2]]))).toEqual([6,0]);
  // The middle of an L lies outside of it, so the name moves inside.
  const [x,y]=mark({id:'l',type:'room',points:[[0,0],[10,0],[10,1],[1,1],[1,10],[0,10]]} as Shape);
  expect(cut([[0,0],[10,0],[10,1],[1,1],[1,10],[0,10]],[x-20,y],[x+20,y]).some(([a,b])=>a<20&&b>20)).toBe(true);
});

describe('side views',()=>{
  const sheets=[{id:'f1',name:'Ground',kind:'plan',level:0,height:3},{id:'f2',name:'Upper',kind:'plan',level:3.5,height:2.5}] as const;
  const house=[room('hall',0,0,6,4,{sheet:'f1',name:'Hall'}),room('loft',2,0,4,4,{sheet:'f2',name:'Loft'}),
    wall('left',[0,0],[0,4],{sheet:'f1'}),wall('right',[6,0],[6,4],{sheet:'f1',high:2.4}),wall('back',[0,0],[6,0],{sheet:'f1'}),
    {id:'door',type:'door',sheet:'f1',at:[6,2],turn:90,width:1,high:2} as Shape,item('table',[3,2],[2,1],{sheet:'f1',high:.8}),item('lamp',[3,1],[.4,.4],{sheet:'f1',up:2,high:.5})];
  const find=(view:ReturnType<typeof sideView>,id:string)=>view.filter(part=>part.shape===id).map(part=>[part.kind,part.cut,...round([part.x,part.y,part.width,part.height]) as number[]]);
  test('a section meets the levels, heights and things on its line',()=>{
    const view=sideView([...house],{id:'a',kind:'section',line:[[-1,2],[7,2]]},[...sheets]);
    // Up is minus: the floor of the loft lies 3.5 over the ground.
    expect(find(view,'hall')).toEqual([['room',true,1,-3,6,3]]);
    expect(find(view,'loft')).toEqual([['room',true,3,-6,4,2.5]]);
    expect(find(view,'left')).toEqual([['wall',true,.9,-3,.2,3]]);
    expect(find(view,'right')).toEqual([['wall',true,6.9,-2.4,.2,2.4]]);
    expect(find(view,'door')).toEqual([['door',true,6.9,-2,.2,2]]);
    expect(find(view,'table')).toEqual([['item',true,3,-.8,2,.8]]);
    // Behind the line, so it is seen but not cut. In front of the back wall.
    expect(find(view,'lamp')).toEqual([['item',false,3.8,-2.5,.4,.5]]);
    expect(find(view,'back')).toEqual([['wall',false,1,-3,6,3]]);
    const order=view.map(part=>part.shape);
    expect(order.indexOf('back')).toBeLessThan(order.indexOf('lamp'));
    expect(order.indexOf('lamp')).toBeLessThan(order.indexOf('table'));
    expect(order.indexOf('right')).toBeLessThan(order.indexOf('door'));
  });
  test('the way of the line decides what is seen, and the depth how far',()=>{
    const back=sideView(house,{id:'a',kind:'section',line:[[7,2],[-1,2]]},[...sheets]);
    expect(find(back,'lamp')).toEqual([]);
    expect(find(back,'left')).toEqual([['wall',true,6.9,-3,.2,3]]);
    const near=sideView(house,{id:'a',kind:'section',line:[[-1,2],[7,2]],depth:1.1},[...sheets]);
    expect(find(near,'lamp')).toHaveLength(1);
    expect(find(near,'back')).toEqual([]);
  });
  test('a facade shows the outside only, a wall is unrolled around its corner',()=>{
    const facade=sideView(house,{id:'f',kind:'facade',line:[[-1,5],[7,5]]},[...sheets]);
    // The ground floor has walls, so its hall stays inside. The loft has none and is seen itself.
    expect(facade.filter(part=>part.kind==='room').map(part=>part.shape)).toEqual(['loft']);
    expect(find(facade,'back')).toEqual([['wall',false,1,-3,6,3]]);
    const around=sideView(house,{id:'w',kind:'wall',line:[[0,4],[0,0],[6,0]],depth:.5},[...sheets]);
    expect(find(around,'back').some(part=>part[2]===4&&part[4]===6)).toBe(true);
    expect(find(around,'table')).toEqual([]);
  });
  test('a plan drawn with rooms only still has an outside',()=>{
    const bare=[room('near',0,0,4,4),room('far',5,0,4,4),item('table',[2,2],[1,1])].map(shape=>({...shape,sheet:sheets[0].id}));
    const facade=sideView(bare,{id:'f',kind:'facade',line:[[-1,5],[10,5]]},[...sheets]);
    expect(find(facade,'near')).toEqual([['room',false,1,-3,4,3]]);
    const order=facade.map(part=>part.shape);
    expect(order.indexOf('table')).toBeLessThan(order.indexOf('near'));
    // Inside a section a room behind the line stays unseen.
    expect(sideView(bare,{id:'a',kind:'section',line:[[-1,5],[10,5]]},[...sheets]).some(part=>part.kind==='room')).toBe(false);
  });
  test('the plan changes and the view with it; a sheet without a line builds nothing',()=>{
    const higher=house.map(shape=>shape.id==='table'?{...shape,high:1.2}:shape);
    expect(find(sideView(higher,{id:'a',kind:'section',line:[[-1,2],[7,2]]},[...sheets]),'table')).toEqual([['item',true,3,-1.2,2,1.2]]);
    expect(sideView(house,{id:'front',kind:'view'},[...sheets])).toEqual([]);
    // Drawn on every floor: it stands on each of them.
    const lift=[{id:'lift',type:'lift',at:[3,2],width:2} as Shape];
    expect(sideView(lift,{id:'a',kind:'section',line:[[0,2],[6,2]]},[...sheets]).map(part=>round(part.y))).toEqual([-3,-6]);
  });
});

describe('a check of the plan',()=>{
  const drawing=(shapes:Shape[])=>({unit:'m' as const,sheets:[{id:'f1',kind:'plan' as const,name:'Ground'}],shapes:shapes.map(shape=>({sheet:'f1',...shape}))});
  const codes=(shapes:Shape[],value?:(field:unknown)=>number|undefined)=>findIssues(drawing(shapes),value as never).map(issue=>[issue.code,...issue.shapes]);
  test('finds things in walls and in each other',()=>{
    expect(codes([wall('w',[0,0],[10,0]),item('a',[5,.3],[1,1])])).toEqual([['in-wall','a','w']]);
    expect(codes([wall('w',[0,0],[10,0]),item('a',[5,.6],[1,1])])).toEqual([]);
    expect(codes([item('a',[0,0],[1,1]),item('b',[.5,0],[1,1])])).toEqual([['overlap','a','b']]);
    // A lamp over a table is no collision, and neither is another floor.
    expect(codes([item('a',[0,0],[1,1],{high:.8}),item('b',[0,0],[.3,.3],{up:2,high:.3})])).toEqual([]);
    expect(findIssues({unit:'m',sheets:[{id:'f1',kind:'plan'},{id:'f2',kind:'plan'}],shapes:[item('a',[0,0],[1,1],{sheet:'f1'}),item('b',[0,0],[1,1],{sheet:'f2'})]})).toEqual([]);
  });
  test('finds a room without a way in and a passage too narrow',()=>{
    const door={id:'d',type:'door',at:[3,4],width:1} as Shape;
    expect(codes([room('r',0,0,6,4),room('s',10,0,6,4),door])).toEqual([['closed','s']]);
    expect(codes([room('r',0,0,6,4)])).toEqual([]);
    expect(codes([item('a',[0,0],[1,4]),item('b',[1.5,0],[1,4])])).toEqual([['narrow','a','b']]);
    expect(codes([item('a',[0,0],[1,4]),item('b',[2,0],[1,4])])).toEqual([]);
    // Furniture this close stands together, nobody is meant to walk between.
    expect(codes([item('a',[0,0],[1,4]),item('b',[1.35,0],[1,4])])).toEqual([]);
    // Two shelves side by side are one row, nobody walks there.
    expect(codes([item('a',[0,0],[1,4]),item('b',[1.05,0],[1,4])])).toEqual([]);
  });
  test('says in which room the trouble is, the worst first',()=>{
    const list=findIssues(drawing([{...room('r',0,0,9,9),name:'Hall'},{id:'d',type:'door',at:[3,9],width:1} as Shape,item('a',[1,2],[1,1]),item('b',[2.6,2],[1,1]),item('c',[2.8,2],[1,1])]));
    expect(list.map(issue=>[issue.code,issue.where])).toEqual([['overlap','Hall'],['narrow','Hall']]);
  });
  test('finds a size that says something else than its field',()=>{
    const size={id:'s',type:'dimension',from:[0,0],to:[4,0],field:{ref:{project:'p',id:'hall'},path:['width']}} as Shape;
    expect(codes([size],()=>5)).toEqual([['size','s']]);
    expect(codes([size],()=>4)).toEqual([]);
    expect(codes([size],()=>undefined)).toEqual([]);
  });
});

describe('exchange with a game',()=>{
  const drawing={unit:'m' as const,sheets:[{id:'f1',kind:'plan' as const,name:'Ground',level:0,height:3}],shapes:[room('hall',0,0,6,4,{sheet:'f1',name:'Hall'}),item('t',[1,1],[1,1],{sheet:'f1'})]};
  test('a file read back changes nothing',()=>{
    const read=readExchange(writeExchange(drawing,'Hall'));
    expect(read).toEqual({sheets:drawing.sheets,shapes:drawing.shapes,unit:'m'});
  });
  test('a file in other units is converted and a foreign one is refused in words',()=>{
    const read=readExchange(JSON.stringify({format:'lore-drawing',unit:'cm',sheets:[{id:'f1',kind:'plan',level:300}],shapes:[{id:'t',type:'item',sheet:'f1',at:[100,50],size:[120,60],high:75,turn:30},{id:'l',type:'line',points:[[0,0,.5],[200,0]]}]}),'m');
    expect(read.sheets[0].level).toBe(3);
    expect(read.shapes).toEqual([{id:'t',type:'item',sheet:'f1',at:[1,.5],size:[1.2,.6],high:.75,turn:30},{id:'l',type:'line',points:[[0,0,.5],[2,0]]}]);
    expect(()=>readExchange('{')).toThrow('not a JSON file');
    expect(()=>readExchange('{"shapes":[]}')).toThrow('not a drawing');
    expect(()=>readExchange(JSON.stringify({format:'lore-drawing',unit:'yard',shapes:[]}),'m')).toThrow('unit');
  });
});

describe('names on a sheet',()=>{
  const names=(shapes:Shape[],scale:number)=>labelsOf(shapes,scale,'m',shape=>shape.name).map(label=>label.text);
  test('a room shows its name only when the name fits, and more of them from near',()=>{
    const rooms=[{...room('a',0,0,4,8),name:'КАСТРЮЛЯ'},{...room('b',4,0,4,8),name:'БЛЕСТЯШКА'}];
    expect(names(rooms,10)).toEqual([]);
    expect(names(rooms,30)).toEqual(['КАСТРЮЛЯ','БЛЕСТЯШКА']);
  });
  test('two names never lie on each other',()=>{
    const spots=[0,2].map((x,i)=>({id:'p'+i,type:'place',at:[x,0],name:'Harbour '+i}) as Shape);
    expect(names(spots,10)).toHaveLength(1);
    expect(names(spots,60)).toHaveLength(2);
  });
  test('the number of a size keeps the name of the ground away',()=>{
    const size={id:'s',type:'dimension',from:[0,5],to:[10,5]} as Shape,land={id:'l',type:'area',points:[[0,0],[10,0],[10,10],[0,10]],name:'Sea'} as Shape;
    const [plain]=labelsOf([land],20,'m',shape=>shape.name),[moved]=labelsOf([land,size],20,'m',shape=>shape.name);
    expect(plain.at).toEqual([5,5]);expect(moved.at).not.toEqual([5,5]);
  });
});

describe('one edit',()=>{
  const base={unit:'m' as const,sheets:[{id:'f1',kind:'plan' as const},{id:'f2',kind:'plan' as const}],shapes:[room('a',0,0,1,1,{sheet:'f1'}),room('b',2,0,1,1,{sheet:'f2'}),room('c',4,0,1,1)]};
  const ids=(drawing:{shapes?:Shape[]})=>drawing.shapes!.map(shape=>shape.id);
  test('changed shapes keep their place, new ones come on top and the rest is left alone',()=>{
    const next=apply(base,{put:[room('a',9,9,1,1,{sheet:'f1'}),room('d',6,0,1,1),room('e',7,0,1,1)],drop:['b','e']});
    expect(ids(next)).toEqual(['a','c','d']);
    expect(next.shapes![0].points![0]).toEqual([9,9]);expect(next.shapes![1]).toBe(base.shapes[2]);
    expect(ids(apply(next,{put:[room('d',6,0,1,1)]}))).toEqual(['a','c','d']);
    expect(ids(base)).toEqual(['a','b','c']);
  });
  test('shapes go to the front and to the back in their own order',()=>{
    expect(ids(apply(base,{front:['a']}))).toEqual(['b','c','a']);
    expect(ids(apply(base,{back:['b','c']}))).toEqual(['b','c','a']);
  });
  test('a setting is changed or cleared, without a trace of the empty one',()=>{
    const next=apply({...base,category:'places'},{set:{unit:'cm',category:undefined}});
    expect(next.unit).toBe('cm');expect('category' in next).toBe(false);
    expect(next.sheets).toBe(base.sheets);
  });
  test('a sheet leaves with what was drawn on it and with the ways to it',()=>{
    const stairs={id:'s',type:'lift',sheet:'f1',at:[0,0],to:{sheet:'f2'}} as Shape,down={id:'t',type:'lift',sheet:'f1',at:[0,0],to:{sheet:'f1'}} as Shape;
    const way={id:'w',type:'route',points:[[0,0],[1,0]],sheets:['f1','f2']} as Shape,flat={id:'v',type:'route',points:[[0,0],[1,0]],sheets:['f1','f1']} as Shape;
    const next=apply({...base,shapes:[...base.shapes,stairs,down,way,flat]},{sheets:[base.sheets[0]]});
    expect(ids(next)).toEqual(['a','c','s','t','w','v']);
    const by=Object.fromEntries(next.shapes!.map(shape=>[shape.id,shape]));
    expect('to' in by.s).toBe(false);expect(by.t.to).toEqual({sheet:'f1'});
    expect('sheets' in by.w).toBe(false);expect(by.v.sheets).toEqual(['f1','f1']);
  });
});

describe('what holds together',()=>{
  const place=(id:string,at:number[],rest={})=>({id,type:'place',at,...rest}) as Shape;
  const points=(list:Shape[],id:string)=>{const shape=list.find(shape=>shape.id===id);return shape&&(shape.points??shape.at??[shape.from,shape.to])};
  test('a road follows its place, a coast beside it does not',()=>{
    const port=place('port',[10,0]),road=line('road',[[0,0],[10,0]]),far=line('far',[[0,0],[10,1]]),coast=room('coast',10,0,5,5,{type:'area'}),upper=line('upper',[[0,0],[10,0]],{sheet:'f2'});
    const next=followed([port,road,far,coast,upper],[place('port',[12,3])]);
    expect(points(next,'road')).toEqual([[0,0],[12,3]]);
    expect(next.map(shape=>shape.id)).toEqual(['port','road']);
  });
  test('walls hold each other at the corner, a size holds on to everything',()=>{
    const a=wall('a',[0,0],[6,0]),b=wall('b',[6,0],[6,4]),size={id:'s',type:'dimension',from:[0,0],to:[6,0]} as Shape,way=line('way',[[6,0],[9,0]]);
    const next=followed([a,b,size,way],[wall('a',[0,0],[8,0])]);
    expect(points(next,'b')).toEqual([[8,0],[6,4]]);expect(points(next,'s')).toEqual([[0,0],[8,0]]);
    expect(points(next,'way')).toBeUndefined();
  });
  test('a door rides along with a moved wall, and stays when only one end is pulled',()=>{
    const a=wall('a',[0,0],[6,0]),door={id:'d',type:'door',at:[3,0]} as Shape,other={id:'o',type:'door',at:[3,2]} as Shape;
    const next=followed([a,door,other],[wall('a',[1,5],[7,5])]);
    expect(points(next,'d')).toEqual([4,5]);expect(points(next,'o')).toBeUndefined();
    expect(points(followed([a,door],[wall('a',[0,0],[8,0])]),'d')).toBeUndefined();
    // Both ends pulled apart is no move, wherever the wall began.
    const b=wall('b',[2,3],[8,3]),in_b={id:'i',type:'door',at:[5,3]} as Shape;
    expect(points(followed([b,in_b],[wall('b',[4,7],[10,7])]),'i')).toEqual([7,7]);
    expect(points(followed([b,in_b],[wall('b',[1,3],[9,3])]),'i')).toBeUndefined();
    // The last side of a room is a wall as well.
    const hall=room('hall',0,0,6,4),side={id:'e',type:'door',at:[0,2]} as Shape;
    expect(points(followed([hall,side],[room('hall',2,1,6,4)]),'e')).toEqual([2,3]);
  });
  test('nothing follows a shape that is new, unchanged or has got another corner',()=>{
    const a=wall('a',[0,0],[6,0]),b=wall('b',[6,0],[6,4]);
    expect(followed([a,b],[a])).toEqual([a]);
    expect(followed([a,b],[wall('n',[6,0],[9,0])]).map(shape=>shape.id)).toEqual(['n']);
    expect(followed([a,b],[inserted(a,0,[3,3])]).map(shape=>shape.id)).toEqual(['a']);
  });
});

describe('doors in walls',()=>{
  test('a door goes into the nearest wall in reach and turns with it',()=>{
    const walls=[wall('a',[0,0],[6,0]),wall('b',[6,4],[6,0]),room('r',10,0,4,4)];
    expect(onWall(walls,[3,.3],.5)).toEqual({at:[3,0],turn:0});
    expect(onWall(walls,[5.8,2],.5)).toEqual({at:[6,2],turn:90});
    expect(onWall(walls,[10.1,2],.5)).toEqual({at:[10,2],turn:90});
    expect(onWall(walls,[3,.6],.5)).toBeUndefined();
    expect(onWall([line('l',[[0,0],[6,0]])],[3,.1],.5)).toBeUndefined();
  });
  test('a door is as deep as its wall, on its own sheet only',()=>{
    const thick=wall('a',[0,0],[6,0],{width:.6}),door={id:'d',type:'door',at:[3,.3],width:1} as Shape,off={id:'o',type:'door',at:[3,.5],width:1} as Shape,upper={...door,id:'u',sheet:'f2'};
    expect(fitted([thick,door,off,upper]).map(shape=>shape.size)).toEqual([undefined,[1,.6],undefined,undefined]);
    // A wall without a width of its own changes nothing.
    expect(fitted([{...thick,width:undefined},door])[1]).toBe(door);
  });
});

describe('a record is gone',()=>{
  const gone={project:'p',id:'port'},other={project:'p',id:'mill'},far={project:'q',id:'port'};
  test('a drawing keeps the shapes and forgets the record',()=>{
    const shapes=[{id:'a',type:'place',at:[0,0],name:'Port',ref:gone},{id:'b',type:'place',at:[1,0],ref:other},{id:'c',type:'place',at:[2,0],ref:far},
      {id:'r1',type:'line',points:[[0,0],[1,0]],link:{from:gone,to:other,edge:'e'}},{id:'r2',type:'line',points:[[0,0],[1,0]],link:{from:other,to:gone,edge:'e'}},{id:'r3',type:'line',points:[[0,0],[1,0]],link:{from:other,to:far,edge:'e'}},
      {id:'s1',type:'dimension',from:[0,0],to:[1,0],field:{ref:gone,path:['w']}},{id:'s2',type:'dimension',from:[0,0],to:[1,0],field:{ref:other,path:['w']}}] as Shape[];
    const next=withoutRecord({drawing:{of:gone,unit:'m',shapes}},gone);
    expect('of' in next.drawing).toBe(false);
    expect(next.drawing.shapes.map(shape=>[shape.id,!!shape.ref,!!shape.link,!!shape.field])).toEqual([['a',false,false,false],['b',true,false,false],['c',true,false,false],['r1',false,false,false],['r2',false,false,false],['r3',false,true,false],['s1',false,false,false],['s2',false,false,true]]);
    expect(next.drawing.shapes[0]).toEqual({id:'a',type:'place',at:[0,0],name:'Port'});
    expect(withoutRecord({drawing:{of:other,unit:'m'}},gone).drawing).toEqual({of:other,unit:'m',shapes:[]});
  });
  test('a board loses its card and the lines from it, its children stand free',()=>{
    const placements=[{id:'x',ref:gone},{id:'y',ref:other,parentPlacement:'x'},{id:'z',ref:far,parentPlacement:'y'}],links=[{id:'l1',fromPlacement:'x'},{id:'l2',fromPlacement:'y'},{id:'l3'}];
    expect(withoutRecord({placements,links},gone)).toEqual({placements:[{id:'y',ref:other},{id:'z',ref:far,parentPlacement:'y'}],links:[{id:'l2',fromPlacement:'y'},{id:'l3'}]});
    const untouched={placements:placements.slice(1),links};
    expect(withoutRecord(untouched,gone)).toEqual(untouched);
    expect(withoutRecord({placements:[placements[0]]},gone)).toEqual({placements:[]});
  });
});

describe('edges of the rules',()=>{
  test('a thing in reach is hit by its edge, a place more generously',()=>{
    const spot={id:'p',type:'place',at:[0,0]} as Shape;
    expect(hit([spot],[1.6,0],1)?.id).toBe('p');expect(hit([spot],[1.7,0],1)).toBeUndefined();
    expect(hit([item('i',[0,0],[2,2])],[1.5,0],.5)?.id).toBe('i');expect(hit([item('i',[0,0],[2,2])],[1.6,0],.5)).toBeUndefined();
    // Of two rooms the smaller one, of two equal ones the upper.
    expect(hit([room('small',0,0,2,2),room('big',0,0,9,9)],[1,1],.1)?.id).toBe('small');
    expect(hit([item('under',[0,0],[2,2]),item('over',[0,0],[2,2])],[0,0],.1)?.id).toBe('over');
    // A size is taken by its line, wherever that stands.
    const size={id:'s',type:'dimension',from:[0,0],to:[10,0],offset:2} as Shape;
    expect(hit([size],[5,-2],.1)?.id).toBe('s');expect(hit([size],[5,0],.1)).toBeUndefined();
  });
  test('of a place and a corner in one spot the place is taken',()=>{
    const road=line('road',[[0,0],[5,0]]),port={id:'port',type:'place',at:[5,0]} as Shape;
    expect(snap([5.1,0],{shapes:[port,road],near:.5}).shape).toBe('port');
    expect(snap([5.1,0],{shapes:[road,port],near:.5}).shape).toBe('port');
    expect(snap([0,3.8],{shapes:[room('r',0,0,4,8)],step:1,near:.5})).toEqual({at:[0,4],on:'line',shape:'r'});
  });
  test('a bend is set and taken away without touching the other arcs',()=>{
    const way=line('a',[[0,0,.5],[5,0,.2],[9,0]]);
    expect(bent(way,0,0).points).toEqual([[0,0],[5,0,.2],[9,0]]);
    expect(bent(way,1,.7).points).toEqual([[0,0,.5],[5,0,.7],[9,0]]);
    expect(top([0,0,1],[10,0])).toEqual([5,-5]);
  });
  test('the outline of an arc goes through its top',()=>{
    for(const bend of [.3,-.8,2])expect(away(top([0,0,bend],[10,0]),flatten([[0,0,bend],[10,0]]))).toBeLessThan(.05);
  });
  test('the name of a bent way stands on it',()=>{
    expect(mark(line('l',[[0,0],[0,10]]))).toEqual([0,5]);
    expect(mark(line('l',[[2,1],[6,9]]))).toEqual([4,5]);
    expect(mark({id:'d',type:'dimension',from:[1,1],to:[3,5]} as Shape)).toEqual([2,3]);
  });
  test('a line at a slant is cut where it runs inside',()=>{
    expect(round(cut([[0,0],[4,0],[4,4],[0,4]],[-1,-1],[5,5]))).toEqual([[1.414,7.071]]);
    expect(round(cut([[0,0],[4,0],[4,4],[0,4]],[2,2],[2,9]))).toEqual([[0,2]]);
    expect(cut([[0,0],[4,0],[4,4],[0,4]],[2,5],[2,9])).toEqual([]);
  });
});

describe('side views from any side',()=>{
  const sheets=[{id:'f1',name:'Ground',kind:'plan' as const,level:.5,height:3}];
  const outline=(id:string,points:number[][],rest={})=>({id,type:'area',points,sheet:'f1',high:2,...rest}) as Shape;
  const seen=(shapes:Shape[],line:number[][],rest={})=>sideView(shapes,{id:'v',kind:'section',line:line as never,...rest},sheets).map(part=>[part.shape,part.cut,...round([part.x,part.y,part.width,part.height,part.far]) as number[]]);
  // A turn of the whole plan together with its line changes nothing on the view.
  const turnBy=(degrees:number)=>([x,y]:number[])=>{const t=degrees*Math.PI/180;return [x*Math.cos(t)-y*Math.sin(t)+7,x*Math.sin(t)+y*Math.cos(t)-3]};
  const things=[[[1,1],[3,1],[2,3]],[[4,-2],[6,-2],[6,-1],[4,-1]],[[-3,1],[2,4],[-3,4]],[[8,-1],[14,-1],[14,-6]]];
  test('a plan turned with its line shows the same',()=>{
    const byName=(list:unknown[][])=>[...list].sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
    const straight=byName(seen(things.map((points,i)=>outline('t'+i,points)),[[0,2],[10,2]]));
    expect(straight).toEqual([['t0',true,1.5,-2.5,1,2,0],['t1',false,4,-2.5,2,2,3],['t3',false,8,-2.5,2,2,3]]);
    for(const degrees of [35,90,200,301]){
      const turn=turnBy(degrees);
      expect(byName(seen(things.map((points,i)=>outline('t'+i,points.map(turn))),[[0,2],[10,2]].map(turn)))).toEqual(straight);
    }
  });
  test('only the part within the depth and beside the line is seen',()=>{
    // A slope runs away from the line: at a depth of one, one metre of it is left.
    const slope=outline('s',[[0,2],[4,-2],[4,2]]);
    expect(seen([slope],[[-1,2.5],[9,2.5]],{depth:1.5})).toEqual([['s',false,1,-2.5,4,2,.5]]);
    expect(seen([outline('s',[[0,2],[4,-2],[0,-2]])],[[-1,2.5],[9,2.5]],{depth:1.5})).toEqual([['s',false,1,-2.5,1,2,.5]]);
    expect(seen([slope],[[2,2.5],[3,2.5]])).toEqual([['s',false,0,-2.5,1,2,.5]]);
    // What lies in front of the line is not there.
    expect(seen([slope],[[9,-3],[-1,-3]])).toEqual([['s',false,5,-2.5,4,2,1]]);
    expect(seen([slope],[[-1,-3],[9,-3]])).toEqual([]);
  });
  test('doors, windows, things and stairs have usual heights, a flat area has none',()=>{
    const at=(id:string,type:string,rest={})=>({id,type,at:[2,0],sheet:'f1',...rest}) as Shape;
    const view=(shape:Shape)=>seen([shape],[[0,0],[4,0]]).map(part=>[part[3],part[5]]);
    expect(view(at('d','door',{width:1}))).toEqual([[-2.6,2.1]]);
    expect(view(at('w','door',{width:1,look:'window'}))).toEqual([[-2.6,1.2]]);
    expect(view(at('w','door',{width:1,look:'window',up:.2,high:2}))).toEqual([[-2.7,2]]);
    expect(view(at('i','item',{size:[1,1]}))).toEqual([[-1.5,1]]);
    expect(view(at('l','lift'))).toEqual([[-3.5,3]]);
    expect(view(outline('a',[[1,-1],[2,-1],[2,1],[1,1]],{high:undefined}))).toEqual([]);
    expect(view(line('n',[[0,0],[4,0]],{sheet:'f1',high:2}))).toEqual([]);
  });
  test('a part remembers how its shape looks and whom it names, and nothing else',()=>{
    const [full]=sideView([item('i',[2,0],[1,1],{look:'table',color:'#fff',name:'Desk',ref:{project:'p',id:'desk'}})],{id:'v',kind:'section',line:[[0,0],[4,0]]},sheets);
    expect(full).toMatchObject({look:'table',color:'#fff',name:'Desk',ref:{project:'p',id:'desk'},sheet:'f1'});
    const [bare]=sideView([item('i',[2,0],[1,1])],{id:'v',kind:'section',line:[[0,0],[4,0]]},sheets);
    expect(Object.keys(bare).filter(key=>['look','color','name','ref'].includes(key))).toEqual([]);
    expect(sideView([item('i',[2,0],[1,1])],{id:'v',kind:'plan',line:[[0,0],[4,0]]},sheets)).toEqual([]);
    expect(sideView([item('i',[2,0],[1,1])],{id:'v',kind:'view',line:[[0,0],[4,0]]},sheets)).toEqual([]);
    expect(sideView([item('i',[2,0],[1,1])],{id:'v',kind:'section'},sheets)).toEqual([]);
  });
  test('near things cover far ones, and a point given twice in the line does no harm',()=>{
    const far=item('far',[2,-5],[1,1]),near=item('near',[2,-1],[1,1]),mid=item('mid',[2,-3],[1,1]);
    expect(seen([near,far,mid],[[0,0],[0,0],[4,0]]).map(part=>part[0])).toEqual(['far','mid','near']);
  });
});

describe('the words and limits of the check',()=>{
  const plan=(shapes:Shape[],sheet={id:'f1',kind:'plan' as const})=>findIssues({unit:'m',sheets:[sheet],shapes});
  test('every trouble is told in words',()=>{
    const named=(shape:Shape,name:string)=>({...shape,name});
    expect(plan([named(item('a',[0,0],[1,1]),'Bed'),named(item('b',[1.6,0],[1,1]),'Desk')]).map(issue=>issue.text)).toEqual(['Only 0.6 m between Bed and Desk']);
    expect(plan([named(item('a',[0,0],[1,1]),'Bed'),named(item('b',[.5,0],[1,1]),'Desk')]).map(issue=>issue.text)).toEqual(['Bed and Desk stand in the same place']);
    expect(plan([named(item('a',[0,0],[1,1]),'Bed'),wall('w',[-2,0],[2,0])]).map(issue=>issue.text)).toEqual(['Bed stands in a wall']);
    expect(plan([named(room('r',0,0,2,2),'Cell'),{id:'d',type:'door',at:[9,9]} as Shape]).map(issue=>issue.text)).toEqual(['Cell has no way in']);
    const size={id:'s',type:'dimension',from:[0,0],to:[4,0],field:{ref:{project:'p',id:'x'},path:['w']}} as Shape;
    expect(findIssues({unit:'m',shapes:[size]},()=>5).map(issue=>issue.text)).toEqual(['Drawn 4 m, the record says 5 m']);
    // Rounding in the file is no difference, a centimetre is.
    expect(findIssues({unit:'m',shapes:[size]},()=>4.0004)).toEqual([]);
    expect(findIssues({unit:'m',shapes:[size]},()=>4.01)).toHaveLength(1);
    expect(findIssues({unit:'m',shapes:[{...size,field:undefined},item('i',[0,0],[1,1])]},()=>9)).toEqual([]);
  });
  test('distance counts in every direction, at a slant too',()=>{
    const narrow=(at:number[],rest={})=>plan([item('a',[0,0],[1,1]),item('b',at,[1,1],rest)]).map(issue=>issue.code);
    for(const at of [[1.6,0],[-1.6,0],[0,1.6],[0,-1.6]])expect(narrow(at)).toEqual(['narrow']);
    for(const at of [[1.9,0],[-1.9,0],[0,1.9],[0,-1.9],[1.6,1.6]])expect(narrow(at)).toEqual([]);
    // Turned by 45 degrees its corner comes closer.
    expect(narrow([1.9,0],{turn:45})).toEqual(['narrow']);
    expect(narrow([1.15,0],{turn:45})).toEqual(['overlap']);
    expect(narrow([1.25,1.25],{turn:45})).toEqual(['narrow']);
    // Standing side by side is not standing in each other.
    expect(narrow([1,0])).toEqual([]);expect(narrow([1.01,.5])).toEqual([]);
  });
  test('one thing over another is no trouble, one reaching into it is',()=>{
    const pair=(a:object,b:object)=>plan([item('a',[0,0],[1,1],a),item('b',[0,0],[1,1],b)]).length;
    expect(pair({high:1},{up:1,high:1})).toBe(0);expect(pair({up:1,high:1},{high:1})).toBe(0);
    expect(pair({high:1.2},{up:1,high:1})).toBe(1);expect(pair({up:1,high:1},{high:1.2})).toBe(1);
    expect(pair({up:1,high:1},{up:1.5})).toBe(1);expect(pair({up:3},{up:1,high:1})).toBe(0);
  });
  test('stairs in the middle and a door in any side are ways in, a window is none',()=>{
    const door=(at:number[],rest={})=>({id:'d',type:'door',at,...rest}) as Shape,hall=room('r',0,0,9,9),elsewhere={id:'x',type:'door',at:[50,50]} as Shape;
    for(const at of [[4,0],[9,4],[4,9],[0,4],[4,-.3]])expect(plan([hall,door(at)])).toEqual([]);
    expect(plan([hall,elsewhere,door([4,0],{look:'window'})]).map(issue=>issue.code)).toEqual(['closed']);
    expect(plan([hall,elsewhere,door([4,4])]).map(issue=>issue.code)).toEqual(['closed']);
    expect(plan([hall,{id:'l',type:'lift',at:[4,4]} as Shape])).toEqual([]);
  });
});

describe('a turned sheet behaves like a straight one',()=>{
  const angle=37*Math.PI/180;
  const turn=([x,y,...bend]:any):any=>[x*Math.cos(angle)-y*Math.sin(angle)+40,x*Math.sin(angle)+y*Math.cos(angle)-15,...bend];
  const back=([x,y]:any)=>round([(x-40)*Math.cos(angle)+(y+15)*Math.sin(angle),-(x-40)*Math.sin(angle)+(y+15)*Math.cos(angle)]);
  const all=(shape:Shape):Shape=>({...shape,...shape.points&&{points:shape.points.map(turn)},...shape.at&&{at:turn(shape.at)},...shape.from&&{from:turn(shape.from),to:turn(shape.to as number[])},...shape.type==='item'&&{turn:(shape.turn??0)+37}}) as Shape;
  test('lengths, arcs and sizes',()=>{
    expect(back(along(turn([1,2]),turn([4,6]),10))).toEqual([7,10]);
    expect(back(top(turn([0,0,.4]),turn([10,0])))).toEqual([5,-2]);
    expect(bendOf(turn([0,0]),turn([10,0]),turn([5,-2]))).toBeCloseTo(.4);
    const arc=flatten([turn([0,0,.4]),turn([10,0])]).map(back) as number[][];
    expect(arc).toEqual(round(flatten([[0,0,.4],[10,0]])));
    expect(dimensionLine(all({id:'s',type:'dimension',from:[0,0],to:[10,0],offset:2} as Shape)).map(back)).toEqual([[0,-2],[10,-2]]);
    expect(copies(all(item('r',[1,1],[1,1],{count:3,step:2}))).map(back)).toEqual([[1,1],[3,1],[5,1]]);
    expect(footprints(all(wall('w',[0,0],[4,0],{width:1})))[0].map(back)).toEqual([[0,-.5],[4,-.5],[4,.5],[0,.5]]);
  });
  test('a point is inside or outside of the same outline',()=>{
    const ell=[[0,0],[10,0],[10,3],[3,3],[3,10],[0,10]],shape=all(room('r',0,0,1,1,{points:ell}));
    for(const [at,within] of [[[1,1],true],[[9,2],true],[[2,9],true],[[5,5],false],[[-1,5],false],[[11,1],false],[[1,11],false],[[4,-1],false]] as [number[],boolean][]){
      expect(inside(shape.points as [number,number][],turn(at))).toBe(within);
      expect(!!hit([shape],turn(at),.1)).toBe(within);
    }
    // Every side answers, the one that closes the outline as well.
    for(const at of [[5,-.4],[10.4,1],[6,3.4],[3.4,6],[1,10.4],[-.4,5]])expect(!!hit([shape],turn(at),.5)).toBe(true);
    const [x,y]=back(mark(shape)) as number[];
    expect(inside(ell as [number,number][],[x,y])).toBe(true);
  });
  test('a longer blade pulls its guard along and leaves the rest',()=>{
    const area=(id:string,x:number,y:number,w:number,h:number)=>room(id,x,y,w,h,{type:'area'});
    const size={id:'s',type:'dimension',from:[3,0],to:[3,80]} as Shape;
    const tip=area('blade',0,0,6,80);tip.points=[[0,0],[6,0],[6,70],[3,80],[0,70]];
    const parts=[tip,area('guard',-5,80,16,3),area('grip',1,83,4,12),area('away',30,80,4,12),area('before',0,-5,6,5),size];
    const list=stretch(parts.map(all),all(size),90,true);
    expect(list.map(shape=>shape.id).sort()).toEqual(['blade','grip','guard','s']);
    const by=Object.fromEntries(list.map(shape=>[shape.id,(shape.points??[shape.from!,shape.to as number[]]).map(back)]));
    expect(by.blade).toEqual([[0,0],[6,0],[6,70],[3,90],[0,70]]);expect(by.guard[0]).toEqual([-5,90]);expect(by.grip[2]).toEqual([5,105]);expect(by.s).toEqual([[3,0],[3,90]]);
    const table=stretch([all(item('t',[2,1],[4,2])),all({id:'q',type:'dimension',from:[0,0],to:[4,0]} as Shape)],all({id:'q',type:'dimension',from:[0,0],to:[4,0]} as Shape),6).find(shape=>shape.id==='t')!;
    expect(back(table.at!)).toEqual([3,1]);expect(round(table.size)).toEqual([6,2]);
  });
});

describe('what a new size may change',()=>{
  const size=(from:number[],to:number[],rest={})=>({id:'s',type:'dimension',from,to,...rest}) as Shape;
  test('a thing across the size or turned aside is left alone, and none shrinks to nothing',()=>{
    const across=size([0,0],[4,0]);
    expect(stretch([item('t',[2,1],[4,2],{turn:90}),size([1,-1],[3,-1])],size([1,-1],[3,-1]),5).find(shape=>shape.id==='t')).toMatchObject({size:[4,5],at:[3.5,1]});
    const [corner]=footprints(item('t',[0,0],[4,2],{turn:30}));
    expect(stretch([item('t',[0,0],[4,2],{turn:30}),size([-9,0],corner[0])],size([-9,0],corner[0]),20).map(shape=>shape.id)).toEqual(['s']);
    expect(stretch([item('t',[3,1],[2,2]),across],across,2).map(shape=>shape.id)).toEqual(['s']);
    expect(stretch([item('t',[2,1],[4,2],{count:2}),across],across,6).map(shape=>shape.id)).toEqual(['s']);
  });
  test('a line that ends at a pulled corner follows it there',()=>{
    const hall=room('hall',0,0,6,4),low=line('low',[[6,4],[9,9]]),far=line('far',[[7,4],[9,9]]),of=size([0,0],[6,0]);
    const next=Object.fromEntries(stretch([hall,low,far,of],of,8).map(shape=>[shape.id,shape.points]));
    expect(next.low).toEqual([[8,4],[9,9]]);expect(next.far).toBeUndefined();
  });
});

describe('names that find their place',()=>{
  const label=(shapes:Shape[],scale:number,always?:string[])=>labelsOf(shapes,scale,'m',shape=>shape.name,always&&new Set(always)).map(({shape,text,note,at})=>[shape.id,text,note,...at]);
  const named=(shape:Shape,name:string,rest={})=>({...shape,name,...rest}) as Shape;
  test('a room says its size from near, an area and a silent shape do not',()=>{
    const hall=named(room('r',0,0,6,4),'Hall');
    expect(label([hall],20)).toEqual([['r','Hall','24 m²',3,2]]);expect(label([hall],12)).toEqual([['r','Hall',undefined,3,2]]);
    expect(label([named(room('a',0,0,6,4,{type:'area'}),'Hall')],20)).toEqual([['a','Hall',undefined,3,2]]);
    expect(label([room('r',0,0,6,4)],20)).toEqual([]);
    expect(label([named(wall('w',[0,0],[9,0]),'Wall')],20)).toEqual([]);
    expect(label([{id:'t',type:'text',at:[1,1],text:'North',name:'x'} as Shape],20)).toEqual([['t','North',undefined,1,1]]);
  });
  test('the chosen one is always named, a record goes before a mere shape',()=>{
    const small=named(item('i',[0,0],[1,1]),'Candle');
    expect(label([small],10)).toEqual([]);expect(label([small],10,['i'])).toHaveLength(1);
    const pair=[named(item('a',[0,0],[6,3]),'Bench'),named(item('b',[0,.2],[6,3]),'Altar',{ref:{project:'p',id:'altar'}})];
    expect(label(pair,20).map(([id])=>id)).toEqual(['b']);expect(label(pair,20,['a']).map(([id])=>id)).toEqual(['a']);
    // A place is written under its pin, so a thing right on it still finds room.
    expect(label([named({id:'p',type:'place',at:[0,0]} as Shape,'Port'),named(item('i',[0,-.3],[6,1]),'Quay')],20).map(([id])=>id)).toEqual(['p','i']);
  });
  test('the name of a wide sea stands beside the island in its middle',()=>{
    const sea=named(room('sea',0,0,40,20,{type:'area'}),'Ember Sea'),isle=named(room('isle',15,7,10,6,{type:'area'}),'Lir',{ref:{project:'p',id:'lir'}});
    const [first,second]=label([sea,isle],20);
    expect(first).toEqual(['isle','Lir',undefined,20,10]);expect(second).toEqual(['sea','Ember Sea',undefined,30,10]);
  });
});

describe('a way over several floors',()=>{
  const way={id:'w',type:'route',points:[[0,0],[5,0],[5,0],[5,8],[9,8]],sheets:['f1','f1','f2','f2','f1']} as Shape;
  test('each floor shows its own legs, the rest is only hinted at',()=>{
    expect(legs(way,'f1')).toEqual({here:[[[0,0],[5,0]]],away:[[[5,0],[5,0]],[[5,0],[5,8]],[[5,8],[9,8]]]});
    expect(legs(way,'f2').here).toEqual([[[5,0],[5,8]]]);
    expect(legs({...way,sheets:undefined},'f2')).toEqual({here:[way.points],away:[]});
  });
  test('a step added or taken away keeps the floors in step',()=>{
    expect(inserted(way,0,[2,0]).sheets).toEqual(['f1','f1','f1','f2','f2','f1']);
    expect(withoutPoint(way,2)!.sheets).toEqual(['f1','f1','f2','f1']);
    expect('sheets' in inserted(line('l',[[0,0],[1,0]]),0,[.5,0])).toBe(false);
  });
});
test('another unit writes other numbers for the same drawing',()=>{
  const ref={project:'p',id:'hall'},drawing={unit:'m' as const,grid:{step:.5,snap:false},sheets:[{id:'f1',kind:'plan' as const,level:3,base:{asset:{collection:'c',id:'a'},at:[1,2] as [number,number],width:20,opacity:.5}}],shapes:[room('hall',0,0,6,4,{sheet:'f1',ref}),item('t',[1,1],[1.2,.6],{count:3,step:1.5,turn:30})]};
  const next=inUnit(drawing,'cm');
  expect(next).toEqual({set:{unit:'cm',grid:{step:50,snap:false}},sheets:[{id:'f1',kind:'plan',level:300,base:{asset:{collection:'c',id:'a'},at:[100,200],width:2000,opacity:.5}}],put:[room('hall',0,0,600,400,{sheet:'f1',ref}),item('t',[100,100],[120,60],{count:3,step:150,turn:30})]});
  const back=apply(apply(drawing,next),inUnit(apply(drawing,next),'m'));
  expect(back).toEqual(drawing);
});

describe('openings of any length',()=>{
  const walls=[wall('a',[0,0],[6,0]),wall('b',[6,0],[6,8])];
  test('a pull along a wall makes an opening there, and never leaves that wall',()=>{
    expect(spanWall(walls,[1,.1],[4,.3],.5)).toEqual({at:[2.5,0],turn:0,width:3});
    expect(spanWall(walls,[4,.1],[1,2],.5)).toEqual({at:[2.5,0],turn:0,width:3});
    // Pulled around the corner it ends at the corner.
    expect(spanWall(walls,[5,0],[6,5],.5)).toEqual({at:[5.5,0],turn:0,width:1});
    expect(spanWall(walls,[6.1,2],[6.1,7],.5)).toEqual({at:[6,4.5],turn:90,width:5});
    expect(spanWall(walls,[3,2],[5,2],.5)).toBeUndefined();
    expect(spanWall(walls,[3,0],[3,0],.5)).toBeUndefined();
  });
  test('one end is pulled, the other stays',()=>{
    const door={id:'d',type:'door',at:[3,0],width:1} as Shape;
    expect(widened(door,1,[5,1])).toMatchObject({at:[3.75,0],width:2.5});
    expect(widened(door,0,[1.5,0])).toMatchObject({at:[2.5,0],width:2});
    const upright={...door,at:[6,4],turn:90} as Shape;
    expect(widened(upright,1,[9,6])).toMatchObject({at:[6,4.75],width:2.5});
    // It never turns inside out.
    expect(widened(door,1,[0,0]).width).toBeCloseTo(.05);
  });
  test('the thickness of a wall follows the hand on either side',()=>{
    expect(thickened(walls[0],[3,.3]).width).toBe(.6);
    expect(thickened(walls[0],[3,-.1]).width).toBe(.2);
    expect(thickened(walls[0],[3,0]).width).toBe(.05);
  });
});

describe('solid bodies and liquids from the side',()=>{
  const plan={id:'f',name:'Floor',kind:'plan',level:0,height:4} as Sheet,view={id:'s',name:'Section',kind:'section',line:[[0,0],[20,0]]} as Sheet;
  const body=(look:string,rest={})=>sideView([{id:'x',type:'area',look,points:[[2,-1],[5,-1],[5,1],[2,1]],...rest} as Shape],view,[plan,view]).map(part=>[part.x,part.y,part.width,part.height,part.cut]);
  test('a rock reaches the ceiling until it has a height of its own',()=>{
    expect(body('rock')).toEqual([[2,-4,3,4,true]]);
    expect(body('solid',{high:1.5,up:1})).toEqual([[2,-2.5,3,1.5,true]]);
    expect(body('zone')).toEqual([]);
  });
  test('a liquid hangs down from its surface',()=>{
    expect(body('lava',{high:2})).toEqual([[2,0,3,2,true]]);
    expect(body('water',{high:1,up:1})).toEqual([[2,-1,3,1,true]]);
    expect(body('water')).toEqual([[2,0,3,.5,true]]);
    // Nobody sees a pool behind the line.
    expect(body('water',{points:[[2,-4],[5,-4],[5,-2],[2,-2]]})).toEqual([]);
  });
  test('a thing inside a rock is a mistake, beside it or above it is not',()=>{
    const rock={id:'r',type:'area',look:'rock',name:'Rock',points:[[0,0],[4,0],[4,4],[0,4]],high:2} as Shape,box=(at:number[],rest={})=>({id:'i',type:'item',at,size:[1,1],name:'Box',...rest}) as Shape;
    const found=(thing:Shape)=>findIssues({unit:'m',sheets:[plan],shapes:[rock,thing]}).map(issue=>issue.text);
    expect(found(box([2,2]))).toEqual(['Box stands in Rock']);
    expect(found(box([8,2]))).toEqual([]);
    expect(found(box([2,2],{up:2}))).toEqual([]);
  });
});
describe('lines that are seen from the side',()=>{
  const side=(id:string,name?:string)=>({id,name,kind:'section',line:[[0,0],[4,0]]}) as Sheet;
  const letters=(...names:(string|undefined)[])=>[...marksOf(names.map((name,i)=>side('s'+i,name))).values()].join('');
  test('every line has a letter of its own, and the one in its name stays',()=>{
    expect(letters('Section A','Front','Section C')).toBe('ABC');
    expect(letters('Front','Section A')).toBe('BA');
    expect(letters('Section A','Facade A')).toBe('AB');
    // A Russian А looks like a Latin A, so both never stand on one plan.
    expect(letters('Разрез А','Вход')).toBe('АB');
    expect(letters(undefined,undefined)).toBe('AB');
  });
  test('sheets without a line have no letter',()=>{expect([...marksOf([{id:'p',kind:'plan'},side('s')]).keys()]).toEqual(['s'])});
  test('letters do not run out',()=>{
    const all=Array.from({length:26},(_,i)=>String.fromCharCode(65+i));
    expect(nextMark(all)).toBe('A2');expect(nextMark(['A','C'])).toBe('B');
  });
  test('a line walked from its other end shows its other side and keeps its course',()=>{
    const line:Corner[]=[[0,0,.5],[4,0],[4,3]],back=backwards(line);
    expect(back).toEqual([[4,3],[4,0,-.5],[0,0]]);
    expect(backwards(back)).toEqual([[0,0,.5],[4,0],[4,3]]);
    expect(length(back)).toBeCloseTo(length(line),9);
    const box=(id:string,y:number)=>({id,type:'item',sheet:'p',at:[2,y],size:[1,1]}) as Shape,plan={id:'p',kind:'plan'} as Sheet,view={id:'f',kind:'facade',line:[[0,0],[4,0]]} as Sheet;
    const seen=(view:Sheet)=>sideView([box('up',-3),box('down',3)],view,[plan,view]).map(part=>part.shape);
    expect(seen(view)).toEqual(['up']);
    expect(seen({...view,line:backwards(view.line!)})).toEqual(['down']);
  });
});
describe('open ground is drawn as a map',()=>{
  const ground=(id:string,look:string,points:number[][],rest={})=>({id,type:'area',look,points,...rest}) as Shape,plan={id:'m',kind:'plan'} as Sheet;
  const sea=ground('sea','water',[[0,0],[60,0],[60,40],[0,40]]),isle=ground('isle','land',[[20,10,.3],[30,10,.3],[30,20,.3],[20,20,.3]]),coast=ground('coast','land',[[60,0],[60,40],[45,40,.1],[40,20,.1],[45,0]]);
  const numbers=(d:string)=>[...d.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map(([,x,y])=>[Number(x),Number(y)]);
  test('the sea below everything goes on past the sheet',()=>{
    const terrain=terrainOf(plan,[sea,isle],'km')!;
    expect(terrain).toEqual({base:'sea',open:true,box:{x:0,y:0,width:60,height:40},size:60});
    // A lake is not the sea, and neither is a round bay as large as the sheet.
    expect(terrainOf(plan,[isle,coast],'km')!.base).toBeUndefined();
    expect(terrainOf(plan,[{...sea,points:sea.points!.map(([x,y])=>[x,y,.2])} as Shape,isle],'km')!.base).toBeUndefined();
  });
  test('a building, a side view and a sheet without ground are no maps',()=>{
    expect(terrainOf(plan,[sea,{id:'r',type:'room',points:sea.points} as Shape],'m')).toBeUndefined();
    expect(terrainOf({id:'v',kind:'view'},[sea],'m')).toBeUndefined();
    expect(terrainOf(plan,[{id:'p',type:'place',at:[1,1]} as Shape],'m')).toBeUndefined();
  });
  test('a coast is worn near its corners, always the same way, and a straight edge stays straight',()=>{
    const terrain=terrainOf(plan,[sea,isle],'km')!,d=natureOf(isle,terrain),near=boundsOf(isle,'km');
    expect(numbers(d).length).toBeGreaterThan(60);
    for(const [x,y] of numbers(d)){expect(x).toBeGreaterThan(near.x-2);expect(x).toBeLessThan(near.x+near.width+2);expect(y).toBeGreaterThan(near.y-2);expect(y).toBeLessThan(near.y+near.height+2)}
    expect(natureOf({...isle},terrain)).toBe(d);
    const pier=ground('pier','rock',[[5,5],[9,5],[9,6],[5,6]]);
    expect(natureOf(pier,terrain)).toBe(path(pier.points!,true));
  });
  test('what reaches the edge goes on behind it, and the rest of it stays where it was drawn',()=>{
    const all=numbers(natureOf(coast,terrainOf(plan,[sea,coast],'km')!));
    expect(Math.max(...all.map(([x])=>x))).toBeGreaterThan(300);
    // Inside the sheet the shore keeps its course.
    const inner=all.filter(([,y])=>y>3&&y<37);
    expect(inner.length).toBeGreaterThan(20);
    for(const [x] of inner){expect(x).toBeGreaterThan(36);expect(x).toBeLessThan(48)}
  });
  test('land and water that share the sheet go on past it, an island alone does not',()=>{
    const north=ground('north','land',[[0,0],[60,0],[60,20,.1],[30,22,-.1],[0,20]]),south=ground('south','water',[[0,20,.1],[30,22,-.1],[60,20],[60,40],[0,40]]);
    const shared=terrainOf(plan,[north,south],'km')!;
    expect(shared).toMatchObject({open:true,size:60});expect(shared.base).toBeUndefined();
    const edge=numbers(natureOf(north,shared));
    expect(Math.min(...edge.map(([x])=>x))).toBeLessThan(-300);expect(Math.min(...edge.map(([,y])=>y))).toBeLessThan(-300);
    expect(terrainOf(plan,[isle],'km')!.open).toBeUndefined();
  });
  test('a river begins and ends where it was drawn, a road is not worn at all',()=>{
    const terrain=terrainOf(plan,[sea,isle],'km')!,course=[[21,11,.2],[25,15,.2],[29,19]];
    const river=numbers(natureOf(line('r',course,{look:'river'}),terrain));
    expect(river[0]).toEqual([21,11]);expect(river.at(-1)).toEqual([29,19]);expect(river.length).toBeGreaterThan(20);
    expect(natureOf(line('w',course,{look:'road'}),terrain)).toBe(path(course as Corner[]));
  });
  test('ways lie on rivers, rivers on grounds, and equals keep their order',()=>{
    const list=[line('road',[[0,0],[1,1]],{look:'road'}),{id:'spot',type:'place',at:[0,0]} as Shape,line('river',[[0,0],[1,1]],{look:'river'}),line('ferry',[[0,0],[1,1]],{look:'ferry'}),sea,isle];
    expect(layered(list).map(shape=>shape.id)).toEqual(['sea','isle','river','ferry','road','spot']);
  });
  test('words on open water are its name, words on land are not',()=>{
    const list=[sea,isle],terrain=terrainOf(plan,list,'km')!,words=(at:number[])=>({id:'t',type:'text',at,text:'Sea'}) as Shape;
    expect(afloat(words([5,5]),list,terrain)).toBe(true);expect(afloat(words([25,15]),list,terrain)).toBe(false);
    expect(afloat({id:'p',type:'place',at:[5,5]} as Shape,list,terrain)).toBe(false);
  });
});
