const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const Lore = require('../../prototype/lore.js');
const Starters = require('../../prototype/starters.js');
const { writeProject, readProject, snapshot } = require('../../core/project.cjs');

// Let unexpected exceptions reach the worker as errors. Only accepting the
// invalid operation should fail the named assertion.
const expectedError = pattern=>error=>{
  if (!pattern.test(error.message)) throw error;
  return true;
};

// Each entry pairs one production edit with an independently observable result.
// The worker runs the identical check against the original and the isolated edit.
const mutations = [
  {
    id:'inheritance', file:'prototype/lore.js',
    from:'ancestry(w,group).flatMap', to:'[group].flatMap',
    assertion:'Indexed columns inherit SQL type from Columns',
    check(message) {
      const model = Starters.create('Inventory','database');
      model.groups.push({...model.groups[1],id:'indexed',name:'Indexed',parent:'columns'});
      assert.deepEqual(Lore.fields(model,'indexed').map(f=>[f.group,f.key,f.initial]),
        [['columns','sqlType','BIGINT'],['columns','primaryKey','нет'],
          ['columns','nullable','нет'],['columns','defaultValue','']],message);
    }
  },
  {
    id:'ownership', file:'prototype/lore.js',
    from:"acyclic(w.objects,'id','parent')", to:"acyclic([...w.objects,...w.groups],'id','parent')",
    assertion:'Category IDs cannot own an entity',
    check(message) {
      const model = Starters.create('Inventory','database');
      model.objects[2].parent = 'tables';
      assert.throws(()=>Lore.pack(model),expectedError(/Unknown parent entity/),message);
    }
  },
  {
    id:'save', file:'core/project.cjs',
    from:'if (before.revision !== payload.revision) conflict();',
    to:'if (!payload.revision) conflict();',
    assertion:'A stale write cannot replace a saved project',
    async check(message) {
      const root = await fs.mkdtemp(path.join(os.tmpdir(),'lore-save-'));
      try {
        const first = await writeProject(root,{files:[...Lore.pack(Starters.create('First'))]},true);
        const stale = snapshot(first);
        await writeProject(root,{...stale,files:[...Lore.pack(Starters.create('Latest'))]});
        await assert.rejects(writeProject(root,stale),error=>{
          if (error.code!=='PROJECT_CONFLICT') throw error;
          return true;
        },message);
        assert.equal((await readProject(root)).model.title,'Latest');
      } finally {
        await fs.rm(root,{recursive:true,force:true});
      }
    }
  },
  {
    id:'home', file:'studio/home/library.ts',
    from:'matches.slice(index*pageSize, (index+1)*pageSize)', to:'matches.slice(0, (index+1)*pageSize)',
    assertion:'Page two contains only the oldest remaining project',
    check(message) {
      const { projectsPage } = require('../../studio/home/library.ts');
      const projects = Array.from({length:51},(_,i)=>({id:String(i),name:'Project',opened:i,starred:false}));
      assert.deepEqual(projectsPage(projects,'Home','',1).rows.map(p=>p.id),['0'],message);
    }
  },
  {
    id:'decimal', file:'studio/kit/Inputs.tsx', browser:true,
    from:"const number = text.replace(',','.');", to:'const number = text;',
    assertion:'Escape restores the decimal committed with a comma on Tab',
    async check(message) {
      await withPage(async (page,expect,url)=>{
        await page.goto(url+'?kit');
        const decimal = page.getByRole('spinbutton',{name:'Decimal',exact:true});
        await expect(decimal).toHaveValue('3.75');
        await decimal.fill('+2,5');
        await decimal.press('Tab');
        await decimal.fill('-');
        await decimal.press('Escape');
        expect(await decimal.inputValue(),message).toBe('2.5');
      });
    }
  },
  {
    id:'column', file:'studio/editor/columns.ts', browser:true,
    from:'project.values.push({owner:id,key:field.key,value})',
    to:'project.values.push({owner:id,key:field.key,value:field.initial})',
    assertion:'The Wiki keeps the SQL type saved from the inspector after a reload',
    async check(message) {
      await withPage(async (page,expect,url)=>{
        const button = name=>page.getByRole('button',{name,exact:true});
        const inspect = async ()=>{
          const query = page.locator('#query');
          await query.fill('orders');
          await query.press('Enter');
          await page.locator('#details').click();
          await expect(page.locator('#drawer').getByRole('heading',{name:'orders',exact:true})).toBeVisible();
        };
        const type = scope=>page.locator(scope+' [data-row="orders-user"]').getByRole('combobox',{name:'Type for orders.user_id'});
        await page.goto(url);
        await button('Database').click();
        await page.getByLabel('Project name').fill('Orders');
        await button('Create project').click();
        await inspect();
        await expect(type('#drawer')).toHaveValue('BIGINT');
        await type('#drawer').fill('INTEGER');
        await type('#drawer').press('Enter');
        await button('Home').click();
        const recent = page.getByRole('listitem').getByRole('button',{name:'Orders',exact:true});
        await expect(recent).toBeVisible();
        await page.reload();
        await recent.click();
        await inspect();
        await button('Open in Wiki').click();
        await expect(type('#article')).toBeVisible();
        expect(await type('#article').inputValue(),message).toBe('INTEGER');
      });
    }
  },
  {
    id:'view-editor', file:'prototype/lore.js',
    from:'allowed.get(c.key)?.includes(c.type)', to:'allowed.has(c.key)',
    assertion:'Custom table headers cannot bind a checkbox to a SQL type string',
    check(message) {
      const model = Starters.create('Inventory','database');
      model.views=[{id:'columns',name:'Fields',source:'category',owner:'',group:'columns',
        columns:[{key:'name',label:'Name',type:'text'},{key:'attr:columns/sqlType',label:'SQL type',type:'checkbox'}]}];
      assert.throws(()=>Lore.pack(model),expectedError(/Check column/),message);
    }
  },
  {
    id:'wiki-json', file:'studio/kit/JsonEditor.tsx', browser:true,
    from:'const formatted=format(source);', to:'const formatted=JSON.stringify(JSON.parse(source),null,2);',
    assertion:'Formatting JSON in Wiki preserves a reference larger than the JS safe integer limit',
    async check(message) {
      await withPage(async (page,expect,url)=>{
        await page.goto(url+'?kit=api#method-create-booking');
        const article=page.locator('#article');
        await article.getByRole('button',{name:'Edit',exact:true}).click();
        const editor=page.locator('#wikiEditor');
        const field=editor.getByRole('textbox',{name:'Request body',exact:true});
        await field.press('ControlOrMeta+a');
        await page.keyboard.insertText('{"ref":9007199254740993}');
        await editor.getByRole('button',{name:'Expand Request body'}).click();
        await page.getByRole('dialog').getByRole('button',{name:'Format JSON'}).click();
        await page.keyboard.press('Escape');
        await editor.getByRole('button',{name:'Save',exact:true}).click();
        const body=article.locator('.la-request pre');
        await expect(body).toBeVisible();
        expect(await body.innerText(),message).toContain('9007199254740993');
      });
    }
  },
  {
    id:'weight', file:'prototype/editor.js', browser:true,
    from:'{...l,verb:l.verb.trim()}', to:"{...l,verb:l.verb.trim(),weight:'2'}",
    assertion:'The relation keeps weight 5 after saving and reopening',
    async check(message) {
      await withBoard(async (page,expect,node)=>{
        const edit = async ()=>{
          await node.click({button:'right'});
          await page.getByRole('menuitem',{name:'Edit',exact:true}).click();
          await expect(page.getByRole('dialog',{name:'Edit entity'})).toBeVisible();
        };
        await edit();
        await page.getByRole('radio',{name:'5',exact:true}).check();
        await page.getByRole('button',{name:'Save',exact:true}).click();
        await expect(page.getByRole('dialog')).toBeHidden();
        await edit();
        const selected = page.getByRole('radio',{checked:true});
        await expect(selected).toHaveCount(1);
        expect(await selected.inputValue(),message).toBe('5');
      });
    }
  },
  {
    id:'cover', file:'studio/home/Home.tsx', browser:true,
    from:'image={library.images.get(project.id)}', to:'image={[...library.images.values()].find(Boolean)}',
    assertion:'Projects from one starter have independent covers',
    async check(message) {
      await withPage(async (page,expect,url)=>{
        const button=name=>page.getByRole('button',{name,exact:true});
        await page.goto(url);
        for (const name of ['One','Two']) {
          await button('Story').click();
          await page.getByLabel('Project name').fill(name);
          await button('Create project').click();
          await expect(page.locator('#projectName')).toHaveText(name);
          await button('Home').click();
        }
        await button('Change cover for Two').click();
        await page.getByLabel('Cover image file').setInputFiles(path.resolve('sketches/atlas.png'));
        await button('Save cover').click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await page.reload();
        await expect(page.getByRole('listitem').filter({has:button('Two')}).locator('.lh-preview img')).toBeVisible();
        expect(await page.locator('.lh-rows .lh-preview img').count(),message).toBe(1);
      });
    }
  },
  {
    id:'cover-reset', file:'studio/home/library.ts', browser:true,
    from:'else await request(store.delete(id));', to:'else await request(store.clear());',
    assertion:'Reset affects only the chosen project',
    async check(message) {
      await withPage(async (page,expect,url)=>{
        const button=name=>page.getByRole('button',{name,exact:true});
        await page.goto(url);
        for (const name of ['One','Two']) {
          await button('Story').click();
          await page.getByLabel('Project name').fill(name);
          await button('Create project').click();
          await expect(page.locator('#projectName')).toHaveText(name);
          await button('Home').click();
          await button('Change cover for '+name).click();
          await page.getByLabel('Cover image file').setInputFiles(path.resolve('sketches/atlas.png'));
          await button('Save cover').click();
          await expect(page.getByRole('dialog')).toHaveCount(0);
        }
        await expect(page.locator('.lh-rows .lh-preview img')).toHaveCount(2);
        await button('Change cover for One').click();
        await button('Use default').click();
        await button('Save cover').click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await page.reload();
        await expect(page.getByRole('listitem')).toHaveCount(2);
        await expect(page.locator('.lh-rows .lh-preview img'),message).toHaveCount(1,{timeout:2000});
      });
    }
  },
  {
    id:'graph-switch', file:'studio/kit/GraphSettings.tsx', browser:true,
    from:'onChange(patch);', to:"if (!('bridges' in patch)) onChange(patch);",
    assertion:'Disabling links between categories removes lines from the graph',
    async check(message) {
      await withPage(async (page,expect,url)=>{
        await page.goto(url+'?kit=api');
        const edges = page.locator('#edges line');
        await expect(page.locator('#drawer .la-method')).toHaveCount(4);
        await page.getByRole('button',{name:'Graph settings'}).click();
        const toggle = page.getByRole('switch',{name:'Links between categories'});
        await expect(toggle).toBeChecked();
        const before = await edges.count();
        expect(before).toBeGreaterThan(1);
        await toggle.click();
        await expect(toggle).not.toBeChecked();
        expect(await edges.count(),message).toBeLessThan(before);
      });
    }
  },
  {
    id:'hover', file:'prototype/preview.js', browser:true,
    from:'hover=i;paintLinks()', to:"hover=i;badges[i].style.fontSize='22px';paintLinks()",
    assertion:'Hover keeps the visible caption in place',
    async check(message) {
      await withBoard(async (page,expect,node)=>{
        const caption = node.locator('.name');
        await expect(caption).toBeVisible();
        const before = await caption.boundingBox();
        await node.hover();
        await expect(page.locator('#edges line[opacity="0.92"]')).toHaveCount(4);
        expect(await caption.boundingBox(),message).toEqual(before);
      });
    }
  }
];

async function withBoard(check) {
  await withPage(async (page,expect,url)=>{
    await page.goto(url);
    await page.getByRole('button',{name:'Architecture',exact:true}).click();
    await page.getByLabel('Project name').fill('Reservations');
    await page.getByRole('button',{name:'Create project'}).click();
    const node = page.locator('#viewport').getByRole('button',{name:'Capacity service',exact:true});
    await expect(node).toBeVisible();
    await check(page,expect,node);
  });
}

async function withPage(check) {
  const { chromium, expect } = require('playwright/test');
  const { home } = require('../../core/preview.cjs');
  const app = await home(0);
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROMIUM_PATH ?
      {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
    const page = await browser.newPage({viewport:{width:1440,height:844},reducedMotion:'reduce'});
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    try { await check(page,expect,app.url); }
    finally { expect(errors).toEqual([]); }
  } finally {
    await browser?.close();
    await app.close();
  }
}

module.exports = { mutations };

// An uncaught exception, failed setup assertion or locator timeout is never evidence.
if (require.main===module) {
  const item = mutations.find(m=>m.id===process.argv[2]);
  Promise.resolve().then(()=>item.check(item.assertion)).then(()=>{
    console.log(JSON.stringify({status:'passed'}));
  },error=>{
    const assertion = error instanceof assert.AssertionError || error.matcherResult?.pass===false;
    const detected = assertion && error.message.includes(item.assertion);
    const status = error.name==='TimeoutError' ? 'timeout' : detected ? 'detected' : 'error';
    console.log(JSON.stringify({status,detail:error.stack}));
    process.exitCode = 1;
  });
}
