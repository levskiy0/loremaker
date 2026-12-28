#!/usr/bin/env node
const path = require('node:path');
const {parseArgs} = require('node:util');
const {spawn} = require('node:child_process');
const {existsSync} = require('node:fs');

function openURL(url) {
  const [exe,args] = process.platform === 'darwin' ? ['open',[url]] :
    process.platform === 'win32' ? ['rundll32.exe',['url.dll,FileProtocolHandler',url]] : ['xdg-open',[url]];
  const child=spawn(exe,args,{detached:true,stdio:'ignore'});
  child.on('error',error=>console.error('Open the URL manually. '+error.message));
  child.unref();
}

async function main(){
  const {positionals:[cmd,dir,...extra],values}=parseArgs({allowPositionals:true, options:{
    port:{type:'string'},'no-open':{type:'boolean'},json:{type:'boolean'},help:{type:'boolean',short:'h'}
  }});
  if (!cmd||values.help){
    console.log('lore preview [project] [--port 4000] [--no-open] [--json]\nlore mcp <project>\nlore validate <project>');
    return;
  }
  if(extra.length)throw Error('Укажи одну папку проекта.');
  const root=path.resolve(dir||'.');
  if(cmd==='mcp'){
    if(!dir)throw Error('Укажи папку проекта для MCP.');
    return require('../mcp/server.cjs').startMcp(root);
  }
  if(cmd==='validate'){
    const {model,revision}=await require('../core/project.cjs').readProject(root);
    console.log(JSON.stringify({valid:true,title:model.title,revision,objects:model.objects.length,links:model.links.length}));
    return;
  }
  if(cmd!=='preview')throw Error('Используй preview, validate или mcp.');
  const port=Number(values.port||0);
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('Неверный номер порта.');
  const selected=dir||existsSync(path.join(root,'project.md'))?root:path.join(__dirname,'../examples/sea-of-glass');
  const session=await require('../core/preview.cjs').preview(selected,port);
  const url=session.url;
  console.log(values.json?JSON.stringify({url,root:session.root}):'LORE · '+session.root+'\n'+url+'\nCtrl+C — остановить');
  if(!values['no-open'])openURL(url);
  const close=()=>session.close().then(()=>process.exit(0));
  process.once('SIGINT',close);
  process.once('SIGTERM',close);
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
