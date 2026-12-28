const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { PNG } = require('pngjs');

function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'lore-quality-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('Production model and launcher mutants fail their own assertions after a clean original', () => {
  const { run } = require('./quality/mutate.cjs');
  const { mutations } = require('./quality/mutations.cjs');
  const core = mutations.filter(m=>!m.browser);
  const report = run(core);
  assert.equal(report.original.exitCode,0);
  assert.equal(report.survived.length,0);
  assert.ok(report.killed.length>0);
  assert.deepEqual(report.killed.map(m=>m.id),core.map(m=>m.id));
  assert.equal(report.exitCode,0);
});

test('An equivalent change fails the gate and invalid code, crashes and hangs never count as kills', t => {
  const { run } = require('./quality/mutate.cjs');
  const { mutations } = require('./quality/mutations.cjs');
  const inheritance = mutations.find(m=>m.id==='inheritance');
  const source = path.resolve(__dirname,'..',inheritance.file);
  const before = fs.readFileSync(source,'utf8');
  const file = path.join(temporary(t),'report.json');
  const survivor = run([{...inheritance,to:'[...ancestry(w,group)].flatMap'}],file);
  assert.equal(survivor.original.exitCode,0);
  assert.equal(survivor.survived.length,1);
  assert.equal(survivor.exitCode,1);
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),survivor);

  const bad = run([
    {...inheritance,to:'[].('},
    {...inheritance,to:'noSuchArray.flatMap'},
    {...inheritance,to:'(setTimeout(()=>{},30000),ancestry(w,group)).flatMap',timeout:500}
  ]);
  assert.equal(bad.original.exitCode,0);
  assert.equal(bad.killed.length,0);
  assert.equal(bad.invalid.length,1);
  assert.equal(bad.errors.length,1);
  assert.equal(bad.timeouts.length,1);
  assert.equal(bad.exitCode,1);
  assert.equal(fs.readFileSync(source,'utf8'),before);
});

test('A visible change fails comparison, preserves the approved image and records all three artifacts', t=>{
  const { compare } = require('./quality/screenshots.cjs');
  const dir = temporary(t);
  const png = new PNG({width:100,height:100});
  png.data.fill(255);
  const expected = PNG.sync.write(png);
  const normal = compare(expected, expected, dir);
  assert.equal(normal.passed,true);
  assert.equal(normal.diffPixels,0);
  png.data.fill(0,0,400);
  const actual = PNG.sync.write(png);
  const changed = compare(expected,actual,dir);
  assert.equal(changed.passed,false);
  assert.ok(changed.diffPixels>normal.diffPixels);
  assert.equal(changed.diffPixels,100);
  assert.deepEqual(fs.readFileSync(path.join(dir,'expected.png')),expected);
  assert.deepEqual(fs.readFileSync(path.join(dir,'actual.png')),actual);
  assert.equal(PNG.sync.read(fs.readFileSync(path.join(dir,'diff.png'))).width,100);
});

test('A failed original stops the run and an unrelated exception is not a detected ownership bug', ()=>{
  const { run } = require('./quality/mutate.cjs');
  const { mutations } = require('./quality/mutations.cjs');
  const ownership = mutations.find(m=>m.id==='ownership');
  const missing = run([ownership,{...ownership,id:'missing'}]);
  assert.equal(missing.original.exitCode,1);
  assert.equal(missing.killed.length,0);
  assert.equal(missing.exitCode,1);
  const crash = run([{...ownership,to:'throw Error("unexpected")'}]);
  assert.equal(crash.original.exitCode,0);
  assert.equal(crash.errors.length,1);
  assert.equal(crash.killed.length,0);
  assert.equal(crash.exitCode,1);
});

test('Allow only isolated rounding noise and reject size changes or strong single-pixel differences', t=>{
  const { compare } = require('./quality/screenshots.cjs');
  const dir = temporary(t);
  const png = new PNG({width:100,height:100});
  png.data.fill(255);
  const expected = PNG.sync.write(png);
  const check = image=>compare(expected,PNG.sync.write(image),dir).passed;
  png.data[0] = 254;
  assert.equal(check(png),true);
  png.data[0] = 253;
  assert.equal(check(png),false);
  png.data.fill(254,0,400);
  assert.equal(check(png),false);
  assert.equal(check(new PNG({width:101,height:99})),false);
});
