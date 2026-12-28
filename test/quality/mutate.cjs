const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { mutations } = require('./mutations.cjs');

const project = path.resolve(__dirname,'../..');
const worker = 'test/quality/mutations.cjs';
const core = [worker,'core/project.cjs','prototype/folder.js','prototype/lore.js','prototype/starters.js','studio/home/library.ts'];
const assets = ['core/preview.cjs','brand/LORE.png','sketches/atlas.png',
  ...['index.html','style.css','editor.css','vendor/force.min.js','world.js','board.js','preview.js',
    'game.js','host.js','editor.js','sea.png','build/home.js','build/home.css'].map(name=>'prototype/'+name)];

function execute(item, original) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'lore-mutation-'));
  const {id,file,from,to,assertion} = item;
  const entry = {id,file,assertion,...(original?{}:{from,to})};
  const result = (status,detail,exitCode=null)=>({...entry,status,exitCode,detail});
  try {
    // Copy ordinary files into an empty tree, never edit a path in the checkout.
    const files = item.browser ? [...core,...assets] : core;
    for (const name of files) {
      const dest = path.join(root,name);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.copyFileSync(path.join(project,name),dest);
    }
    const options = {cwd:root,encoding:'utf8',timeout:30000,killSignal:'SIGKILL',
      env:{...process.env,TMPDIR:root,TMP:root,TEMP:root,NODE_PATH:path.join(project,'node_modules')}};
    if (!original) {
      if (!files.includes(file) || file===worker || !from || from===to) return result('invalid','Invalid target or edit');
      const source = fs.readFileSync(path.join(root,file),'utf8');
      if (source.split(from).length!==2) return result('invalid','Expected one exact match');
      const changed = source.replace(from,()=>to);
      try { require('esbuild').transformSync(changed,{loader:file.endsWith('.ts')?'ts':'js',sourcefile:file}); }
      catch (error) {
        if (error.errors?.length) return result('invalid',error.message);
        throw error;
      }
      fs.writeFileSync(path.join(root,file),changed);
    }
    const child = spawnSync(process.execPath,[worker,id],{...options,
      timeout:original ? options.timeout : item.timeout ?? options.timeout});
    if (child.error) throw child.error;
    let output;
    try { output = JSON.parse(child.stdout); } catch { /* A broken worker cannot pass. */ }
    if (output?.status==='timeout') return result('timeouts',output.detail,child.status);
    if (child.status===0 && output?.status==='passed') return result(original?'passed':'survived','',0);
    if (!original && child.status===1 && output?.status==='detected') return result('killed',output.detail,1);
    return result('errors',output?.detail || child.stderr || child.stdout || child.signal,child.status);
  } catch (error) {
    return result(error.code==='ETIMEDOUT'?'timeouts':'errors',error.stack);
  } finally {
    fs.rmSync(root,{recursive:true,force:true});
  }
}

function run(cases,reportFile) {
  const checks = cases.map(item=>execute(item,true));
  const original = {exitCode:checks.length && checks.every(m=>m.status==='passed') ? 0 : 1,checks};
  const report = {original,killed:[],survived:[],invalid:[],errors:[],timeouts:[]};
  if (!original.exitCode) {
    for (const item of cases) {
      const result = execute(item,false);
      report[result.status].push(result);
    }
  }
  report.exitCode = !original.exitCode && report.killed.length===cases.length ? 0 : 1;
  if (reportFile) {
    fs.mkdirSync(path.dirname(reportFile),{recursive:true});
    fs.writeFileSync(reportFile,JSON.stringify(report,null,2)+'\n');
  }
  return report;
}

if (require.main===module) {
  const { values } = parseArgs({options:{report:{type:'string',default:'.cache/quality/mutations.json'}}});
  const report = run(mutations,values.report);
  for (const check of report.original.checks) console.log('original',check.id,check.status,check.detail);
  for (const status of ['killed','survived','invalid','errors','timeouts']) {
    for (const m of report[status]) console.log(status,m.id,status==='killed'?m.assertion:m.detail);
  }
  console.log(report.killed.length+'/'+mutations.length+' killed. Report saved to '+values.report);
  process.exitCode = report.exitCode;
}
module.exports = {run};
