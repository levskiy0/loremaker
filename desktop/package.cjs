const {packager}=require('@electron/packager');
const path=require('node:path');
const root=path.join(__dirname,'..');
packager({
  dir:root, out:path.join(root,'dist'), name:'LORE', appBundleId:'studio.lore.desktop',
  asar:false, overwrite:true, prune:true,
  ignore:[/^\/(?:test|dist|\.git|LORE\.pdf)(\/|$)/, /^\/sketches\/(?!atlas\.png$)/, /^\/prototype\/.+\.test\.js$/],
}).then(paths=>console.log(paths.join('\n'))).catch(err=>{console.error(err);process.exitCode=1});
