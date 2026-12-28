const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {readProject}=require('../core/project.cjs');
const {recents}=require('../desktop/recents.cjs');

async function fixture(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'lore-recents-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const profile=path.join(dir,'profile');
  await fs.mkdir(profile);
  async function project(folder){
    const root=path.join(dir,folder);
    await fs.mkdir(root);
    await fs.writeFile(path.join(root,'project.md'),'<!-- LORE 1 · project -->\n# 森 🌲\n');
    return readProject(root);
  }
  return {profile,project};
}

test('A new profile has no sample or recent project and paths cannot substitute for IDs',async t=>{
  const {profile,project}=await fixture(t);
  const {list,openRecent,star}=recents(profile);
  const initialHistory=await list();
  assert.equal(initialHistory.length,0);
  assert.deepEqual(await fs.readdir(profile),[]);
  const {root}=await project('outside');
  await assert.rejects(openRecent('unknown-id'),/UNKNOWN/);
  await assert.rejects(openRecent(root),/UNKNOWN/);
  await assert.rejects(star('unknown-id',true),/UNKNOWN/);
});

test('Distinct folders with equal titles keep separate opaque IDs and persistent stars',async t=>{
  const {profile,project}=await fixture(t);
  const a=await project('first'),b=await project('second');
  const history=recents(profile);
  const before=Date.now();
  await history.remember(a,'blank');
  const [first]=await history.list();
  assert.equal(first.name,'森 🌲');
  assert.ok(first.opened>=before && first.opened<=Date.now());
  assert.equal(first.starred,false);
  assert.equal(first.starter,'blank');
  assert.doesNotMatch(JSON.stringify(first),/first|root|profile|project\.md/);
  await history.star(first.id,true);
  await history.remember(b);
  await history.remember(a);
  const restarted=recents(profile);
  const summaries=await restarted.list();
  assert.equal(summaries.length,2);
  const starred=summaries.find(row=>row.starred);
  assert.equal(starred.id,first.id);
  assert.equal(starred.starter,'blank');
  assert.equal((await restarted.openRecent(first.id)).root,a.root);
  const other=summaries.find(row=>!row.starred);
  assert.notEqual(other.id,first.id);
  assert.equal((await restarted.openRecent(other.id)).root,b.root);
  assert.deepEqual(await fs.readdir(a.root),['project.md']);
});

test('A legacy last path becomes a recent, even offline, and remains available after recovery',async t=>{
  const {profile,project}=await fixture(t);
  const {root}=await project('Original');
  await fs.writeFile(path.join(profile,'project-path.json'),JSON.stringify({root}));
  await fs.rename(root,root+'-offline');
  const history=recents(profile);
  const [legacy]=await history.list();
  assert.equal(legacy.name,'Original');
  await assert.rejects(history.openRecent(legacy.id),error=>
    /Open folder/.test(error.message)&&!error.message.includes(root));
  await fs.rename(root+'-offline',root);
  const restarted=recents(profile);
  const opened=await restarted.openRecent(legacy.id);
  await restarted.remember(opened);
  const [updated]=await restarted.list();
  assert.equal(updated.id,legacy.id);
  assert.equal(updated.name,'森 🌲');
});

test('External edits update only the matching summary and keep recency and stars intact',async t=>{
  const {profile,project}=await fixture(t);
  const older=await project('first'),newer=await project('second');
  const history=recents(profile);
  await history.remember(older,'blank');
  const [first]=await history.list();
  await history.star(first.id,true);
  await history.remember(newer);
  const [recent,starred]=await history.list();
  await fs.writeFile(path.join(older.root,'project.md'),'<!-- LORE 1 · project -->\n# New name\n');
  await history.refresh(await readProject(older.root));
  assert.deepEqual(await recents(profile).list(),[recent,{...starred,name:'New name'}]);
});
