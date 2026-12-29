#!/usr/bin/env node
const path = require('node:path');
const {parseArgs} = require('node:util');
const {spawn} = require('node:child_process');
const {existsSync, mkdtempSync, writeFileSync, realpathSync, unlinkSync, rmdirSync} = require('node:fs');
const os = require('node:os');

function privateLink(session, workspace = []) {
  const temp = realpathSync.native(os.tmpdir());
  if ([session.root,...workspace.map(dir=>realpathSync.native(dir))].some(root=>temp===root || temp.startsWith(root+path.sep))) throw Error('Choose a temporary directory outside this project.');
  const dir = mkdtempSync(path.join(temp, 'lore-preview-'));
  const file = path.join(dir, 'link');
  try {
    writeFileSync(file, session.url + '\n', { mode: 0o600, flag: 'wx' });
    return { file, remove() { unlinkSync(file); rmdirSync(dir); } };
  } catch (error) {
    rmdirSync(dir);
    throw error;
  }
}

function openURL(url) {
  const [exe,args] = process.platform === 'darwin' ? ['open',[url]] :
    process.platform === 'win32' ? ['rundll32.exe',['url.dll,FileProtocolHandler',url]] : ['xdg-open',[url]];
  const child=spawn(exe,args,{detached:true,stdio:'ignore'});
  child.on('error',error=>console.error('Open the URL manually. '+error.message));
  child.unref();
}

async function main(){
  const {positionals:[cmd,dir,...extra],values}=parseArgs({allowPositionals:true, options:{
    port:{type:'string'},workspace:{type:'string',multiple:true},profile:{type:'string'},out:{type:'string'},start:{type:'string'},name:{type:'string'},empty:{type:'boolean'},'no-open':{type:'boolean'},json:{type:'boolean'},help:{type:'boolean',short:'h'}
  }});
  if (!cmd||values.help){
    console.log('lore home [--port 4242] [--no-open]\nlore preview [project] [--workspace <dir>] [--port 4000] [--no-open] [--json]\n  Repeat --workspace for each other v2 project to read during this session.\n  Defaults to the current project. Choose an example with lore preview examples/sea-of-glass.\nlore mcp <project> [--profile support|planner]\n  v2 projects require an owner-configured profile. See docs/agent-access.md.\nlore validate <project>\nlore init <dir> [--name <name>] [--start game|database|company|software] [--empty]\n  --start copies a ready project. --empty keeps its structure without the sample records.\nlore import-v1 <dir> --out <empty-dir>');
    return;
  }
  if(extra.length)throw Error('Specify one project directory.');
  if(values.out!==undefined&&cmd!=='import-v1')throw Error('Only import-v1 accepts --out.');
  if(values.profile!==undefined&&cmd!=='mcp')throw Error('Only mcp accepts --profile.');
  if(values.workspace && cmd!=='preview')throw Error('Only preview accepts --workspace.');
  if(values.workspace?.some(dir=>!dir.trim()))throw Error('Specify a workspace folder.');
  if([values.start,values.name,values.empty].some(value=>value!==undefined)&&cmd!=='init')throw Error('Only init accepts --start, --name and --empty.');
  if(values.empty&&!values.start)throw Error('--empty needs --start.');
  const root=path.resolve(dir||'.');
  if(cmd==='init'){
    if(!dir)throw Error('Usage: lore init <dir>');
    console.log(JSON.stringify(await require('../core/starters.cjs').createProject(root,values.name??path.basename(root),values.start,{samples:!values.empty})));
    return;
  }
  if(cmd==='import-v1'){
    if(!dir||!values.out)throw Error('Usage: lore import-v1 <dir> --out <empty-dir>');
    console.log(JSON.stringify(await require('../core/v2/import.cjs').importV1(root,values.out)));
    return;
  }
  if(cmd==='mcp'){
    if(!dir)throw Error('Укажи папку проекта для MCP.');
    return require('../mcp/server.cjs').startMcp(root, values.profile);
  }
  if(cmd==='validate'){
    console.log(JSON.stringify(await require('../core/v2/import.cjs').validateProject(root)));
    return;
  }
  if(!['preview','home'].includes(cmd))throw Error('Use home, preview, init, import-v1, validate or mcp.');
  const launcher=cmd==='home';
  if(launcher&&dir!==undefined)throw Error('Home does not accept a project directory.');
  const port=Number(values.port??(launcher?4242:0));
  if(!Number.isInteger(port)||port<(launcher?1:0)||port>65535)throw Error('Invalid port.');
  const {home,preview}=require('../core/preview.cjs');
  let session;
  if(launcher) {
    if(!existsSync(path.join(__dirname,'../prototype/build/home.js')))throw Error('Run npm run home:build first.');
    session=await home(port);
  } else {
    if (!dir&&!existsSync(path.join(root,'project.md')))
      throw Error('Choose lore preview <dir>, create a project with lore init <dir>, or open lore home.');
    session=await preview(root,port,undefined,{workspace:values.workspace});
  }
  let link;
  if(session.version===2){
    const url=session.url.split('#')[0];
    try { if(values['no-open'])link=privateLink(session,values.workspace); }
    catch(error){ await session.close(); throw error; }
    const instruction=link?'Open the private URL stored in '+link.file+' in your browser.':'Opening '+url;
    console.log(values.json?JSON.stringify({version:2,url,urlFile:link?.file}):instruction+'\nCtrl+C to stop');
  }else{
    const {url}=session;
    console.log(values.json?JSON.stringify({url,root:session.root}):'LORE · '+(session.root||'Home')+'\n'+url+'\nCtrl+C to stop');
  }
  if(!values['no-open'])openURL(session.url);
  const close=async()=>{
    try { link?.remove(); }
    catch { console.error('Could not remove the private preview link.'); }
    await session.close();
    process.exit(0);
  };
  process.once('SIGINT',close);
  process.once('SIGTERM',close);
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
