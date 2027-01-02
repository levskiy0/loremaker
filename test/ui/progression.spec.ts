import {test,expect,fling,stored,openRow,readSaved} from './session';
import type {ElectronApplication,Page} from 'playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});

test('a skill tree is rehearsed without a trace, then learned for real and taken back',async({fixture:{page,root}})=>{
  const file='project.md',manifest=parseDoc(file,await readSaved(join(root,file))),project=manifest.id;
  const needs=(target:string,rank=1)=>({id:'needs-'+target,type:'needs',weight:1,target:{project,id:target},attributes:{rank}});
  const skill=(id:string,name:string,order:number,progression:Doc,relations:Doc[]=[])=>make('entity',id,{name,order,category:'skills',parent:'sea',progression,relations});
  const mara=make('entity','mara',{name:'Mara',category:'people'});
  for(const doc of [{...manifest,modules:['progression']},make('category','people',{name:'People'}),make('category','trees',{name:'Trees',role:'tree'}),make('category','skills',{name:'Skills',role:'rank'}),
    make('relation','needs',{name:'Learn first',role:'prerequisite',attributes:[{key:'rank',name:'Rank',type:'integer',default:1}]}),
    make('entity','sea',{name:'Seamanship',category:'trees',progression:{points:3,subjectCategory:'people'}}),
    skill('sail','Sailing',0,{maxRank:2,cost:1}),skill('storm','Storm watch',1,{maxRank:1,cost:1},[needs('sail',2)]),mara]){
    const path=join(root,pathFor(doc));await mkdir(dirname(path),{recursive:true});await writeFile(path,formatDoc(doc));
  }
  await openRow(page,'Seamanship');
  const tree=page.getByRole('group',{name:'Whose progress'}),box=(name:RegExp)=>page.getByRole('button',{name}),learn=page.getByRole('group',{name:'Progress',exact:true});
  await tree.getByRole('button',{name:'Show for…'}).click();
  await page.getByRole('dialog').getByText('Mara',{exact:true}).click();
  await expect(tree.getByLabel('Points left')).toHaveText('3 points');
  await box(/^Storm watch, locked/).click();
  await expect(learn).toContainText('Learn Sailing at rank 2 first');
  await expect(learn.getByRole('button',{name:/^Learn/})).toBeDisabled();
  await box(/^Sailing, can be learned/).click();
  await learn.getByRole('button',{name:/^Learn/}).click();
  await learn.getByRole('button',{name:/^Raise/}).click();
  await expect(box(/^Sailing, complete/)).toBeVisible();
  await box(/^Storm watch, can be learned/).click();
  await expect(tree.getByLabel('Points left')).toHaveText('1 point');
  expect(await stored(root,mara)).toEqual(mara);
  // The saved mode starts from what the person really has.
  await tree.getByText('Saved').click();
  await expect(tree.getByLabel('Points left')).toHaveText('3 points');
  await box(/^Sailing, can be learned/).click();
  await learn.getByRole('button',{name:/^Learn/}).click();
  await expect(tree.getByLabel('Points left')).toHaveText('2 points');
  await expect.poll(async()=>JSON.stringify(await stored(root,mara))).toContain('"sail":1');
  await tree.getByRole('button',{name:'Take back the last skill'}).click();
  await expect(tree.getByLabel('Points left')).toHaveText('3 points');
  // A line that would close a circle is refused in words, and the tree stays.
  await box(/^Storm watch/).click();
  await expect(page.getByRole('combobox',{name:'Add what to learn first'})).toHaveCount(0);
});

// start - near - far - crown, and a dear short cut start - dear - crown
async function constellation(root:string,places=true){
  const file='project.md',manifest=parseDoc(file,await readSaved(join(root,file))),project=manifest.id;
  const skill=(id:string,name:string,at:number[],cost:number,needs:string[]=[],more:Doc={})=>({doc:make('entity',id,{name,category:'skills',parent:'sky',...more,progression:{cost,maxRank:1,...more.progression},
    relations:needs.map(need=>({id:need+'-'+id,type:'needs',weight:1,target:{project,id:need},attributes:{rank:1}}))}),at});
  const stars=[skill('start','First light',[0,0],0),skill('near','Near star',[160,-90],1,['start'],{attributes:{speed:2},progression:{maxRank:2}}),skill('far','Far star',[320,-90],1,['near'],{attributes:{speed:3}}),
    skill('dear','Dear star',[230,100],5,['start']),skill('crown','Crown',[470,0],1,['far','dear'],{description:'Everything bows.',progression:{size:'keystone'}})];
  const tree=make('entity','sky',{name:'Night sky',category:'trees',progression:{points:4,look:'web',...places&&{places:Object.fromEntries(stars.map(({doc,at})=>[doc.id,at]))}}});
  for(const doc of [{...manifest,modules:['progression']},make('category','trees',{name:'Trees',role:'tree'}),make('category','skills',{name:'Skills',role:'rank',symbol:'star',attributes:[{key:'speed',name:'speed',type:'integer',unit:'%'}]}),
    make('relation','needs',{name:'Learn first',role:'prerequisite',attributes:[{key:'rank',name:'Rank',type:'integer',default:1}]}),tree,...stars.map(({doc})=>doc)]){
    const path=join(root,pathFor(doc));await mkdir(dirname(path),{recursive:true});await writeFile(path,formatDoc(doc));
  }
  return {tree,crown:stars[4].doc};
}

test('the builder shows the way, takes it whole, keeps builds and writes nothing else',async({fixture:{page,root}})=>{
  const {tree,crown}=await constellation(root);
  await openRow(page,'Night sky');
  await page.getByRole('button',{name:'Builder',exact:true}).click();
  const bar=page.getByRole('group',{name:'Builder'}),star=(name:RegExp)=>page.getByRole('button',{name}),card=page.locator('.lx-card');
  await expect(bar.getByLabel('Points left')).toContainText('4 left');
  await star(/^Crown,/).hover();
  await expect(card).toContainText('Everything bows.');
  await expect(card).toContainText('Take · 3 points, 3 steps on the way');
  await expect(page.locator('[data-way=true]')).toHaveCount(4);
  await star(/^Crown,/).click();
  await expect(star(/^Crown, complete/)).toBeVisible();
  await expect(star(/^Dear star, locked/)).toBeVisible();
  await expect(bar.getByLabel('Points left')).toContainText('1 left');
  await bar.getByRole('button',{name:'Summary'}).click();
  const summary=page.getByRole('complementary',{name:'Summary of the build'});
  await expect(summary.getByRole('list',{name:'In total'})).toHaveText('+5% speed');
  await expect(summary.getByRole('list',{name:'Learned skills'}).getByRole('listitem')).toHaveCount(4);
  await summary.getByRole('button',{name:'Close panel'}).click();
  // What holds the rest stays. What is too dear says how much is missing.
  await star(/^Far star,/).click();
  await card.getByRole('button',{name:'Take back'}).click();
  await expect(page.getByText('Another learned skill needs it.')).toBeVisible();
  await star(/^Dear star,/).click();
  await expect(card).toContainText('4 points short');
  await expect(star(/^Dear star, .*rank 0/)).toBeVisible();
  await bar.getByRole('textbox',{name:'Points to spend'}).or(bar.getByRole('spinbutton',{name:'Points to spend'})).first().fill('8');
  await page.keyboard.press('Enter');
  await expect(bar.getByLabel('Points left')).toContainText('5 left');
  await star(/^Dear star,/).click();
  await expect(star(/^Dear star, complete/)).toBeVisible();
  // Saved under a name, thrown away and brought back.
  await bar.getByRole('button',{name:'Builds'}).click();
  await page.getByRole('menuitem',{name:'Save this build…'}).click();
  await page.getByLabel('Name',{exact:true}).fill('Queen');
  await page.getByRole('button',{name:'Save build'}).click();
  await expect.poll(async()=>(await stored(root,tree)).progression.builds?.[0]).toMatchObject({name:'Queen',points:8,steps:['start','near','far','crown','dear']});
  await bar.getByRole('button',{name:'Start over'}).click();
  await expect(star(/^Crown, locked/)).toBeVisible();
  await bar.getByRole('button',{name:'Builds'}).click();
  await page.getByRole('menuitem',{name:/^Queen/}).click();
  await expect(star(/^Crown, complete/)).toBeVisible();
  await expect(bar.getByLabel('Points left')).toContainText('0 left');
  expect(await stored(root,crown)).toEqual(crown);
});

test('a skill gets a picture and a size, and stands where it was put',async({fixture:{page,root}})=>{
  const {tree,crown}=await constellation(root);
  await openRow(page,'Night sky');
  const star=page.getByRole('button',{name:/^Crown,/});
  await star.click();
  const panel=page.getByRole('complementary',{name:'Skill Crown'});
  await panel.getByText('Notable',{exact:true}).click();
  await expect.poll(async()=>(await stored(root,crown)).progression.size).toBe('notable');
  await panel.getByRole('button',{name:'Choose a picture'}).click();
  await panel.getByRole('button',{name:'Icons',exact:true}).click();
  await panel.getByRole('searchbox').first().fill('crown');
  await panel.getByRole('button',{name:/crown/i}).or(panel.getByRole('option',{name:/crown/i})).first().click();
  await expect.poll(async()=>(await stored(root,crown)).symbol).toBe('crown');
  await expect(star.locator('.icon')).toBeVisible();
  await panel.getByRole('button',{name:'Close panel'}).click();
  const near=page.getByRole('button',{name:/^Near star,/}),before=(await near.boundingBox())!,first=(await star.boundingBox())!;
  await page.mouse.move(before.x+20,before.y+20);await page.mouse.down();await page.mouse.move(before.x+60,before.y-40,{steps:6});await page.mouse.up();
  await expect.poll(async()=>(await stored(root,tree)).progression.places.near).not.toEqual([160,-90]);
  const after=(await near.boundingBox())!;
  expect(Math.abs(after.x-before.x-40)).toBeLessThan(4);expect(Math.abs(after.y-before.y+60)).toBeLessThan(4);
  // The others stay exactly where they were, and nothing jumps after saving.
  await page.waitForTimeout(500);
  expect(await star.boundingBox()).toEqual(first);
  expect(await near.boundingBox()).toEqual(after);
  await page.getByRole('button',{name:'Settings'}).click();
  await page.getByRole('button',{name:'Arrange again'}).click();
  await expect.poll(async()=>(await stored(root,tree)).progression.places).toBeUndefined();
});

test('on a phone the builder works by touch and stays inside the screen',async({fixture:{page,root}})=>{
  await constellation(root,false);
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Show structure'}).click();
  await openRow(page,'Night sky');
  await page.getByRole('button',{name:'Builder',exact:true}).click();
  await page.getByRole('button',{name:/^Crown,/}).click();
  await expect(page.getByRole('button',{name:/^Crown, complete/})).toBeVisible();
  for(const item of [page.locator('.lx-card'),page.getByRole('group',{name:'Builder'})]){
    const box=(await item.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(390);expect(box.y+box.height).toBeLessThanOrEqual(844);
  }
  await page.screenshot({path:'dist/phone-builder.png'});
});

// What a person sees of an edit comes before the project has written it.
// Holds or refuses the saves where the page hands them over. In the browser that
// is a request, in the desktop app a call to the host.
async function saving(page:Page,app?:ElectronApplication){
  if(app){
    await app.evaluate(({app})=>{
      const load=process.getBuiltinModule('node:module').createRequire(app.getAppPath()+'/package.json');
      const session=load('./core/session.cjs'),dispatch=session.dispatch,state=globalThis as any;
      session.dispatch=async(binding:unknown,op:string,...args:unknown[])=>{
        if(op==='commit'){await state.saveGate;if(state.saveRefused)throw Object.assign(Error('FORBIDDEN'),{code:'FORBIDDEN'})}
        return dispatch(binding,op,...args);
      };
    });
    return {
      hold:()=>app.evaluate(()=>{const state=globalThis as any;state.saveGate=new Promise<void>(done=>{state.openGate=done})}),
      release:()=>app.evaluate(()=>{(globalThis as any).openGate()}),
      refuse:()=>app.evaluate(()=>{(globalThis as any).saveRefused=true})
    };
  }
  let open!:()=>void,refused=false,gate=Promise.resolve();
  await page.route('**/api/v2/commit',async route=>{
    await gate;
    if(refused)await route.fulfill({status:403,contentType:'application/json',body:'{"error":"FORBIDDEN"}'});
    else await route.fallback();
  });
  return {hold:async()=>{gate=new Promise<void>(done=>{open=done})},release:async()=>open(),refuse:async()=>{refused=true}};
}

test('a choice in the panel is on the control and on the tree at once, and goes back when it is refused',async({fixture:{page,root,app}})=>{
  const {crown}=await constellation(root);
  await openRow(page,'Night sky');
  await page.getByRole('button',{name:/^Crown,/}).click();
  const panel=page.getByRole('complementary',{name:'Skill Crown'}),size=panel.getByRole('radiogroup',{name:'Size'});
  await size.getByText('Notable',{exact:true}).waitFor();
  // The save does not get through until the test lets it.
  const saves=await saving(page,app);await saves.hold();
  const seen=()=>page.evaluate(()=>({size:[...document.querySelectorAll('[role=radiogroup][aria-label=Size] label')].find(item=>item.querySelector('input')!.checked)?.textContent,star:[...document.querySelectorAll<HTMLElement>('.lx-star')].map(star=>star.dataset.size).join()}));
  const before=await seen();
  const spent=await size.getByText('Notable',{exact:true}).evaluate(async label=>{
    const from=performance.now();(label as HTMLElement).click();
    for(;;){await new Promise(done=>requestAnimationFrame(done));if(document.querySelector('.lx-star[data-size=notable]')||performance.now()-from>3000)return performance.now()-from}
  });
  expect(spent,'the choice is on screen').toBeLessThan(250);
  expect(await seen()).toMatchObject({size:'Notable'});
  expect((await seen()).star).not.toBe(before.star);
  expect((await stored(root,crown)).progression.size).toBe('keystone');
  await saves.release();
  await expect.poll(async()=>(await stored(root,crown)).progression.size).toBe('notable');
  await saves.refuse();
  await size.getByText('Small',{exact:true}).click();
  await expect(page.getByText(/Not saved/)).toBeVisible();
  await expect(size.getByRole('radio',{name:'Notable'})).toBeChecked();
});

test('a star thrown faster than the screen draws stays where it was let go',async({fixture:{page,root}})=>{
  const {tree}=await constellation(root);
  await openRow(page,'Night sky');
  const near=page.getByRole('button',{name:/^Near star,/});
  await expect(near).toBeVisible();
  await page.waitForTimeout(500);
  const before=(await near.boundingBox())!;
  await fling(page,{x:before.x+20,y:before.y+20},{x:40,y:-60});
  await expect.poll(async()=>(await stored(root,tree)).progression.places.near).not.toEqual([160,-90]);
  const after=(await near.boundingBox())!;
  expect(Math.abs(after.x-before.x-40)).toBeLessThan(2);expect(Math.abs(after.y-before.y+60)).toBeLessThan(2);
});
