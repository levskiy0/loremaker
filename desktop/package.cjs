const {packager}=require('@electron/packager');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const root=path.join(__dirname,'..');
const mac=process.platform==='darwin';

async function build(){
  const dirs=await packager({
    dir:root, out:path.join(root,'dist','local'), name:'LORE', appBundleId:'studio.lore.desktop',
    asar:false, overwrite:true, prune:true,
    // Local builds only. A public macOS release needs Developer ID and notarization.
    osxSign:mac?{identity:'-',identityValidation:false,preAutoEntitlements:false,
      preEmbedProvisioningProfile:false,continueOnError:false,
      // An ad hoc build has no Team ID for hardened library validation.
      optionsForFile:()=>({hardenedRuntime:false,entitlements:[]})}:undefined,
    ignore:[/^\/(?:test|test-results|playwright-report|dist|\.git|\.superpowers|\.cache|\.env|LORE\.pdf)(\/|$)/,
      /^\/sketches\/(?!atlas\.png$)/, /^\/prototype\/.+\.test\.js$/]
  });
  for(const dir of dirs){
    if(mac){
      const bundle=path.join(dir,'LORE.app');
      execFileSync('codesign',['--verify','--strict','--deep',bundle],{stdio:'inherit'});
      const resources=path.join(bundle,'Contents/Resources/app');
      execFileSync(path.join(bundle,'Contents/MacOS/LORE'),[
        path.join(resources,'bin/lore.cjs'),'validate',path.join(resources,'examples/approval')
      ],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},stdio:'inherit'});
    }
    console.log(dir);
  }
}
build().catch(error=>{console.error(error);process.exitCode=1});
