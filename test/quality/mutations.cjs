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
    id:'hover', file:'prototype/preview.js', browser:true,
    from:'hover=i;paintLinks()', to:"hover=i;badges[i].style.fontSize='22px';paintLinks()",
    assertion:'Hover keeps the visible caption in place',
    async check(message) {
      await withBoard(async (page,expect,node)=>{
        const caption = node.locator('.name');
        await expect(caption).toBeVisible();
        const before = await caption.boundingBox();
        await node.hover();
        await expect(page.locator('#edges line[opacity="0.92"]')).toHaveCount(2);
        expect(await caption.boundingBox(),message).toEqual(before);
      });
    }
  }
];

async function withBoard(check) {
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
    await page.goto(app.url);
    await page.getByRole('button',{name:'Architecture',exact:true}).click();
    await page.getByLabel('Project name').fill('Reservations');
    await page.getByRole('button',{name:'Create project'}).click();
    const node = page.locator('#viewport').getByRole('button',{name:'Capacity service',exact:true});
    await expect(node).toBeVisible();
    try { await check(page,expect,node); }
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
