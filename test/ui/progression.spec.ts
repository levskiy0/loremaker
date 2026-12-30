import {test,expect,stored} from './session';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});

test('a skill tree is rehearsed without a trace, then learned for real and taken back',async({fixture:{page,root}})=>{
  const file='project.md',manifest=parseDoc(file,await readFile(join(root,file))),project=manifest.id;
  const needs=(target:string,rank=1)=>({id:'needs-'+target,type:'needs',weight:1,target:{project,id:target},attributes:{rank}});
  const skill=(id:string,name:string,order:number,progression:Doc,relations:Doc[]=[])=>make('entity',id,{name,order,category:'skills',parent:'sea',progression,relations});
  const mara=make('entity','mara',{name:'Mara',category:'people'});
  for(const doc of [{...manifest,modules:['progression']},make('category','people',{name:'People'}),make('category','trees',{name:'Trees',role:'tree'}),make('category','skills',{name:'Skills',role:'rank'}),
    make('relation','needs',{name:'Learn first',role:'prerequisite',attributes:[{key:'rank',name:'Rank',type:'integer',default:1}]}),
    make('entity','sea',{name:'Seamanship',category:'trees',progression:{points:3,subjectCategory:'people'}}),
    skill('sail','Sailing',0,{maxRank:2,cost:1}),skill('storm','Storm watch',1,{maxRank:1,cost:1},[needs('sail',2)]),mara]){
    const path=join(root,pathFor(doc));await mkdir(dirname(path),{recursive:true});await writeFile(path,formatDoc(doc));
  }
  await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'Seamanship',exact:true}).click();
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
