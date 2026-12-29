import {test,expect} from './session';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
const {formatDoc,parseDoc,pathFor}=require('../../core/v2/document.cjs');

type Doc=Record<string,any>;
const make=(kind:string,id:string,rest:Doc={}):Doc=>({lore:2,kind,id,name:id,body:'',...rest});
test('a link is a chip: chosen in its cell, opened by the arrow, removed by the cross',async({fixture:{page,root}})=>{
  const project=parseDoc('project.md',await readFile(join(root,'project.md'))).id,ref=(id:string)=>({project,id});
  const field=(key:string,name:string,rest:Doc)=>({key,name,...rest});
  const docs=[make('category','people',{name:'People'}),...['Mara','Ivar','Nera'].map(name=>make('entity',name.toLowerCase(),{name,category:'people'})),
    make('category','guilds',{name:'Guilds',attributes:[field('head','Head',{type:'reference',target:'people'}),field('crew','Crew',{type:'list',items:{type:'reference',target:'people'}}),field('motto','Motto',{type:'text'})]}),
    make('entity','salt',{name:'House of Salt',category:'guilds',attributes:{head:ref('mara'),crew:[ref('ivar')],motto:'Hold'}})];
  for(const doc of docs){const file=join(root,pathFor(doc));await mkdir(dirname(file),{recursive:true});await writeFile(file,formatDoc(doc))}
  const saved=async()=>parseDoc(pathFor(docs.at(-1)!),await readFile(join(root,pathFor(docs.at(-1)!)))).attributes;
  await page.getByRole('treeitem',{name:'House of Salt'}).click();
  const row=(name:string)=>page.locator('.li-inspector').getByRole('row').filter({has:page.getByRole('rowheader',{name})});
  await expect(row('Head')).toContainText('Mara');
  await expect(row('Crew')).toContainText('Ivar');
  const height=(await row('Head').boundingBox())!.height;
  expect(Math.abs(height-(await row('Motto').boundingBox())!.height)).toBeLessThan(1.5);
  await row('Head').getByRole('combobox',{name:'Head'}).click();
  // The list lies over the card. Nothing below the row moves and there is nothing to confirm.
  expect((await row('Head').boundingBox())!.height).toBe(height);
  await expect(page.getByRole('option')).toHaveText([/^Ivar/,/^Mara/,/^Nera/],{useInnerText:true});
  await page.getByRole('searchbox',{name:'Search Head'}).fill('Ner');
  await page.getByRole('option',{name:/^Nera/}).click();
  await expect(row('Head')).toContainText('Nera');
  await expect.poll(async()=>(await saved()).head).toEqual(ref('nera'));
  await expect(page.getByRole('button',{name:'Done'})).toHaveCount(0);
  await row('Crew').getByRole('combobox',{name:'Add to Crew'}).click();
  await page.getByRole('option',{name:/^Mara/}).click();
  await expect.poll(async()=>(await saved()).crew).toEqual([ref('ivar'),ref('mara')]);
  await row('Crew').getByRole('button',{name:'Remove Ivar'}).click();
  await expect.poll(async()=>(await saved()).crew).toEqual([ref('mara')]);
  await row('Head').getByRole('button',{name:'Remove Nera'}).click();
  await expect.poll(async()=>'head' in await saved()).toBe(false);
  await page.getByRole('button',{name:'Undo last change'}).click();
  await expect(row('Head')).toContainText('Nera');
  expect(await page.locator('.li-inspector [title]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('title')).filter(title=>/project-|\/nera/.test(title??'')))).toEqual([]);
  await row('Head').getByRole('button',{name:'Open Nera'}).click();
  await expect(page.locator('.li-inspector h2')).toHaveText('Nera');
});
