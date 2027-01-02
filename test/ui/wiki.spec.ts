import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {Page} from '@playwright/test';
import {test,expect,find} from './session';
const {formatDoc,pathFor}=require('../../core/v2/document.cjs');

async function put(root:string,docs:object[]){
  for(const doc of docs){const path=join(root,pathFor(doc));await mkdir(join(path,'..'),{recursive:true});await writeFile(path,formatDoc(doc))}
}
const mode=(page:Page,name:string)=>page.getByRole('group',{name:'Project view'}).getByRole('button',{name,exact:true}).click();
const wiki=(page:Page)=>page.getByRole('region',{name:'Wiki'});
const crumbs=(page:Page)=>wiki(page).getByRole('navigation',{name:'Breadcrumb'});
const category=(id:string,name:string,parent?:string)=>({lore:2,kind:'category',id,name,...parent&&{parent},body:''});
const record=(id:string,name:string,of:string,more={})=>({lore:2,kind:'entity',id,name,category:of,...more,body:''});
const drawing=(id:string,name:string,of?:{project:string,id:string})=>({lore:2,kind:'sheet',id,name,view:{mode:'drawing',layout:'manual'},placements:[],links:[],
  drawing:{...of&&{of},unit:'m',sheets:[{id:'map',name:'Map',kind:'plan'}],shapes:[]},body:''});

test('the wiki begins with the project and leads down to a record and back up',async({example})=>{
  const {page}=await example('emberfall');
  await mode(page,'Wiki');
  // The root says what the project is and lists every section with its records.
  await expect(wiki(page).getByRole('heading',{name:'Emberfall',level:1})).toBeVisible();
  await expect(wiki(page).getByRole('region',{name:'About the project'})).not.toBeEmpty();
  // A section below the fold is filled once it comes into view.
  await wiki(page).getByRole('region',{name:'Places'}).scrollIntoViewIfNeeded();
  await expect(wiki(page).getByRole('region',{name:'Places'}).getByRole('button',{name:/^Port Ember/})).toBeVisible();
  await wiki(page).getByRole('heading',{name:'Places'}).getByRole('button').click();
  await expect(wiki(page).getByRole('heading',{name:'Places',level:1})).toBeVisible();
  await expect(crumbs(page)).toHaveText('EmberfallPlaces');
  await wiki(page).getByRole('button',{name:/^Port Ember/}).click();
  await expect(wiki(page).getByRole('heading',{name:'Port Ember',level:2})).toBeVisible();
  await expect(crumbs(page)).toHaveText('EmberfallPlacesPort Ember');
  await crumbs(page).getByRole('button',{name:'Places'}).click();
  await crumbs(page).getByRole('button',{name:'Emberfall'}).click();
  await expect(wiki(page).getByRole('heading',{name:'Emberfall',level:1})).toBeVisible();
  // The way back is the same.
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await expect(wiki(page).getByRole('heading',{name:'Places',level:1})).toBeVisible();
});

test('the structure panel opens a section inside the wiki, with the sections below it',async({fixture:{page,root}})=>{
  await put(root,[category('land','Land'),category('ports','Ports','land'),record('plain','Salt plain','land'),record('mira','Mira port','ports')]);
  await mode(page,'Wiki');
  await page.getByRole('treeitem',{name:'Knowledge base'}).click();
  await page.getByRole('treeitem',{name:'Land',exact:true}).click();
  await expect(wiki(page).getByRole('heading',{name:'Land',level:1})).toBeVisible();
  await expect(page.getByRole('treeitem',{name:'Land',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(wiki(page).getByRole('button',{name:/^Salt plain/})).toBeVisible();
  await wiki(page).getByRole('region',{name:'Ports'}).getByRole('button',{name:/^Mira port/}).click();
  await expect(crumbs(page)).toHaveText(/LandPortsMira port$/);
});

test('every mode shows the same record, the same section or the whole project',async({fixture:{page,root}})=>{
  const project=/^id: ['"]?(.+?)['"]?$/m.exec(await readFile(join(root,'project.md'),'utf8'))![1];
  await put(root,[category('places','Places'),category('items','Items'),record('port','Port','places'),record('mine','Mine','places'),record('blade','Blade','items'),
    drawing('world','World'),drawing('blade-drawing','Blade drawing',{project,id:'blade'})]);
  const tab=(name:RegExp)=>page.getByRole('navigation',{name:'Categories'}).getByRole('button',{name});
  const chosen=page.getByRole('treeitem',{selected:true});
  // Nothing is chosen: each mode shows the whole project and no record of its own accord.
  await expect(page.locator('.la-node[data-focus]')).toHaveCount(0);
  await mode(page,'Wiki');
  await expect(wiki(page).getByRole('region',{name:'Places'})).toBeVisible();
  await mode(page,'Graph');
  await expect(page.locator('.la-node[data-focus]')).toHaveCount(0);
  // One record: every mode shows it and the panel marks it.
  await find(page,'Blade');
  await expect(page.locator('.la-node[data-focus][data-entity=blade]')).toBeVisible();
  await expect(chosen).toHaveAccessibleName('Blade');
  await mode(page,'Drawing');
  await expect(page.getByRole('heading',{name:'Blade drawing',level:1})).toBeVisible();
  await mode(page,'Wiki');
  await expect(wiki(page).getByRole('heading',{name:'Blade',level:2})).toBeVisible();
  await expect(chosen).toHaveAccessibleName('Blade');
  await mode(page,'Table');
  await expect(tab(/^Items/)).toHaveAttribute('aria-current','page');
  await expect(page.locator('.la-inspector')).toContainText('Blade');
  await page.keyboard.press('Escape');
  // One section: the table and the wiki open the same one, the graph shows it alone.
  await tab(/^Places/).click();
  await mode(page,'Wiki');
  await expect(wiki(page).getByRole('heading',{name:'Places',level:1})).toBeVisible();
  await mode(page,'Graph');
  await expect(page.locator('.la-node[data-entity=port]')).toBeVisible();
  await expect(page.locator('.la-node[data-entity=blade]')).toHaveCount(0);
  // The choice of a section is not left behind as a filter.
  await mode(page,'Table');
  await tab(/^All/).click();
  await mode(page,'Graph');
  await expect(page.locator('.la-node[data-entity=blade]')).toBeVisible();
});

test('a project can be read and walked through without a single tool or field',async({example})=>{
  const {page,root}=await example('emberfall'),before=await readFile(join(root,'project.md'),'utf8');
  await mode(page,'Wiki');
  // The icon stands right beside the name, and it is the same for who only reads.
  const card=wiki(page).getByRole('region',{name:'Characters',exact:true}).getByRole('button',{name:'Mira Holt'});
  const look=()=>card.evaluate(node=>{const icon=node.querySelector('.li-glyph')!,name=node.querySelector('strong')!;
    return {gap:Math.round(name.getBoundingClientRect().left-icon.getBoundingClientRect().right),icon:icon.querySelector('svg')?.innerHTML,color:getComputedStyle(icon).color}});
  await card.scrollIntoViewIfNeeded();
  const people=await page.getByRole('treeitem',{name:'Mira Holt'}).locator('svg').first().innerHTML();
  await expect.poll(async()=>(await look()).icon).toBe(people);
  const edited=await look();
  expect(edited.gap).toBeLessThanOrEqual(12);
  await page.getByRole('button',{name:'View',exact:true}).click();
  await expect.poll(look).toEqual(edited);
  await expect(page.getByRole('button',{name:'Create',exact:true})).toHaveCount(0);
  await mode(page,'Wiki');
  await expect(wiki(page).getByRole('region',{name:'Drawings'}).getByRole('button',{name:/The world/}).first()).toBeVisible();
  await expect(page.locator('[contenteditable]:not([contenteditable=false])')).toHaveCount(0);
  // A table shows its values too, and nothing in it opens for typing.
  await mode(page,'Table');
  const height=page.getByRole('gridcell',{name:'Mira Holt · Height'});
  await expect(height).toContainText(/\d/);
  await height.dblclick();
  await expect(page.getByRole('gridcell').getByRole('textbox')).toHaveCount(0);
  await mode(page,'Wiki');
  await page.getByRole('treeitem',{name:/^Knowledge base/}).click();
  await expect(wiki(page)).toBeVisible();
  // The records of a section stand under its name.
  await page.getByRole('treeitem',{name:/^Characters/}).click();
  const left=(part:string)=>wiki(page).locator(part).first().evaluate(node=>Math.round(node.getBoundingClientRect().left));
  await expect.poll(async()=>await left('.wiki-list .li-glyph')-await left('.wiki-page h2, .wiki-page header')).toBeLessThanOrEqual(1);
  await page.getByRole('treeitem',{name:/^Knowledge base/}).click();
  // A section below the fold is filled once it comes into view.
  await wiki(page).getByRole('region',{name:'Places'}).scrollIntoViewIfNeeded();
  await wiki(page).getByRole('region',{name:'Places'}).getByRole('button',{name:/^Port Ember/}).click();
  await expect(wiki(page).getByRole('heading',{name:'Port Ember',level:2})).toBeVisible();
  await expect(page.locator('[contenteditable]:not([contenteditable=false])')).toHaveCount(0);
  await mode(page,'Drawing');
  await expect(page.locator('.dw-svg').first()).toBeVisible();
  await expect(page.getByRole('toolbar',{name:'Drawing tools'})).toHaveCount(0);
  // The choice stays after a reload, and editing is one press away.
  await page.reload();
  await page.getByRole('button',{name:'Edit',exact:true}).click();
  await expect(page.getByRole('button',{name:'Create',exact:true})).toBeVisible();
  expect(await readFile(join(root,'project.md'),'utf8')).toBe(before);
});
