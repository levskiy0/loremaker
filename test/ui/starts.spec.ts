import {test,expect,studio} from './session';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

// Home is the first screen of the desktop app. A ready start is one name away
// from a working project, and Home lists it afterwards.
test('a ready start opens as a private project, with samples or only its structure',async({},info)=>{
  test.skip(info.project.name!=='electron','Home creates projects on this computer only in the desktop app');
  const base=await mkdtemp(join(tmpdir(),'lore-starts-')),profile=join(base,'profile');
  const home=await studio({host:'electron',root:base,home:true,profile});
  try{
    const {page}=home;
    page.setDefaultTimeout(8000);
    const button=(name:string)=>page.getByRole('button',{name,exact:true});
    for(const name of ['Blank project','Game world','Database','Small company','Software project'])await expect(button(name)).toBeVisible();
    await page.screenshot({path:'dist/starts-home.png'});
    await button('Small company').click();
    const dialog=page.getByRole('dialog',{name:'Small company'});
    await expect(dialog).toContainText('Five people');
    await expect(dialog.getByLabel('Include the sample records')).toBeChecked();
    await page.screenshot({path:'dist/starts-dialog.png'});
    await dialog.getByLabel('Project name').fill('Our studio');
    await button('Create project').click();
    const pages=page.getByRole('region',{name:'Pages'});
    await expect(page.locator('.ls-modes')).toBeVisible({timeout:15000});
    await pages.getByRole('button',{name:'Money',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Waiting for a decision'})).toBeVisible();
    await expect(page.getByText('Our studio').first()).toBeVisible();

    await page.getByRole('button',{name:'Search and commands'}).click();
    await page.getByRole('combobox',{name:'Search records and commands'}).fill('Home');
    await page.getByRole('option',{name:/^(Go )?Home/}).first().click();
    await expect(page.getByRole('listitem').getByRole('button',{name:'Our studio',exact:true})).toBeVisible();
    await button('Game world').click();
    await page.getByLabel('Project name').fill('Empty world');
    await page.getByLabel('Include the sample records').uncheck();
    await button('Create project').click();
    await expect(page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'World map',exact:true})).toBeVisible({timeout:15000});
    await expect(page.locator('body')).not.toContainText('Port Ember');
    await page.getByRole('region',{name:'Pages'}).getByRole('button',{name:'World map',exact:true}).click();
    await expect(page.getByRole('button',{name:'Add records'}).first()).toBeVisible();
    expect((await readdir(join(profile,'Projects'))).length).toBe(2);
  }finally{await home.close();await rm(base,{recursive:true,force:true})}
});
