import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ImagePlus, RotateCcw, X } from 'lucide-react';
import { Button } from '../kit/Controls';
import { Modal } from '../kit/Overlays';
import { decodeImage } from '../kit/image';
import { covers, type Project } from './library';
import { Preview } from './Previews';

export function useCovers(rows:Project[]) {
  const [images,setImages] = useState(new Map<string,Blob|undefined>());
  const [refresh,reload] = useState(0);
  const page = JSON.stringify(rows.map(row=>row.id));
  useEffect(()=>{
    let active=true;
    const ids:string[]=JSON.parse(page);
    if(ids.length) covers.read(ids).then(result=>{
      if(active) setImages(result);
    }).catch(()=>{
      // A library with disabled storage can still use the starter drawings.
      if(active) setImages(new Map());
    });
    else setImages(new Map());
    return ()=>{active=false;};
  },[page,refresh]);
  const channel=useRef<BroadcastChannel|null>(null);
  useEffect(()=>{
    const update=()=>reload(n=>n+1);
    const changes=typeof BroadcastChannel==='function'?new BroadcastChannel('lore.covers'):null;
    channel.current=changes;
    changes?.addEventListener('message',update);
    window.addEventListener('focus',update);
    return ()=>{
      window.removeEventListener('focus',update);
      channel.current=null;
      changes?.close();
    };
  },[]);
  return {images,refresh:()=>{
    reload(n=>n+1);
    channel.current?.postMessage('changed');
  }};
}

function encode(canvas:HTMLCanvasElement) {
  return new Promise<Blob>((resolve,reject)=>{
    canvas.toBlob(blob=>{
      if(blob?.type==='image/webp') resolve(blob);
      else reject(Error('Could not create a cover.'));
    },'image/webp',.88);
  });
}

export function CoverDialog({project,current,close,saved}:{
  project:Project, current?:Blob, close:()=>void, saved:()=>void
}) {
  const picker=useRef<HTMLInputElement>(null);
  const upload=useRef<HTMLButtonElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const [source,setSource]=useState<ImageBitmap>();
  const [offset,move]=useState(.5);
  const [reset,setReset]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState<'loading'|'saving'>();
  const [dropping,highlight]=useState(false);
  const drag=useRef<{start:number,position:number}|null>(null);
  const mounted=useRef(false);
  useLayoutEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;};
  },[]);
  useEffect(()=>()=>source?.close(),[source]);

  // A cover fills a 2:1 frame. Only the axis with excess pixels can move.
  const wide=source && source.width>2*source.height;
  const width=source?Math.min(source.width,2*source.height):0;
  const height=width/2;
  const travel=source?(wide?source.width-width:source.height-height):0;
  useLayoutEffect(()=>{
    if(!source||!canvas.current) return;
    const ctx=canvas.current.getContext('2d')!;
    ctx.clearRect(0,0,768,384);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(source,(source.width-width)*offset,(source.height-height)*offset,width,height,0,0,768,384);
  },[source,offset,width,height]);

  async function choose(file?:File){
    if(!file||busy) return;
    setBusy('loading');setError('');
    try{
      const image=await decodeImage(file);
      if(!mounted.current){image.close();return;}
      move(.5);setSource(image);setReset(false);
    }catch(e){
      setError(e instanceof Error?e.message:'Could not read this image.');
    }finally{setBusy(undefined);}
  }
  async function save(){
    if(busy||(!source&&!reset)) return;
    setBusy('saving');setError('');
    let image:Blob|undefined;
    try{
      if(source)image=await encode(canvas.current!);
    }catch{
      setError('Could not create a cover. Try another image.');
      setBusy(undefined);
      return;
    }
    try{
      await covers.save(project.id,image);
    }catch{
      setError('Could not save the cover. Check available storage and try again.');
      setBusy(undefined);
      return;
    }
    saved();
  }
  const dismiss=()=>{if(busy!=='saving')close();};
  const position=(value:number)=>move(Math.max(0,Math.min(1,value)));
  return <Modal label="Project cover" onClose={dismiss}>
    <div className="lh-cover-dialog" onDragOver={e=>{e.preventDefault();highlight(!busy);}}
      onDragLeave={e=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))highlight(false);}}
      onDrop={e=>{e.preventDefault();highlight(false);void choose(e.dataTransfer.files[0]);}}>
      <header>
        <h2>Project cover</h2>
        <Button variant="icon" aria-label="Close" disabled={busy==='saving'} onClick={dismiss}><X size={18}/></Button>
      </header>
      <section>
        <strong>{project.name}</strong>
        <div className="lh-frame" data-drop={dropping}>
          {source?<canvas ref={canvas} width="768" height="384" tabIndex={travel?0:-1}
            role={travel?'slider':'img'} aria-label={travel?'Cover position':'Cover preview'}
            aria-valuenow={travel?Math.round(offset*100):undefined} aria-orientation={travel?(wide?'horizontal':'vertical'):undefined}
            onPointerDown={e=>{
              if(!travel||busy||e.button!==0)return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current={start:wide?e.clientX:e.clientY,position:offset};
            }}
            onLostPointerCapture={()=>{drag.current=null;}}
            onPointerMove={e=>{
              if(!drag.current||!travel||busy||!e.currentTarget.hasPointerCapture(e.pointerId))return;
              const delta=(wide?e.clientX:e.clientY)-drag.current.start;
              position(drag.current.position-delta*width/(e.currentTarget.clientWidth*travel));
            }}
            onKeyDown={e=>{
              if(!travel||busy)return;
              if(e.key==='Home')position(0);
              else if(e.key==='End')position(1);
              else if(e.key==='ArrowLeft'||e.key==='ArrowUp')position(offset-.05);
              else if(e.key==='ArrowRight'||e.key==='ArrowDown')position(offset+.05);
              else return;
              e.preventDefault();
            }}/>:<Preview kind={project.starter} image={reset?undefined:current}/>}
        </div>
        <div className="lh-cover-buttons">
          <input type="file" ref={picker} hidden aria-label="Cover image file" accept="image/png,image/jpeg,image/webp"
            onChange={e=>{const file=e.target.files?.[0];e.target.value='';void choose(file);}}/>
          <Button ref={upload} variant="secondary" data-initial-focus disabled={!!busy} onClick={()=>picker.current?.click()}>
            <ImagePlus size={16}/>{busy==='loading'?'Preparing…':source||current&&!reset?'Replace image':'Upload image'}
          </Button>
          {(source||current&&!reset)&&<Button disabled={!!busy} onClick={()=>{
            upload.current?.focus();
            setSource(undefined);setReset(!!current);setError('');
          }}><RotateCcw size={14}/>Use default</Button>}
        </div>
        <small>{travel?'Drag the image or use the arrow keys to position it.':'Drop a PNG, JPEG or WebP here (up to 10 MB).'}<br/>
          The cover stays in your local library.</small>
        {error&&<div role="alert">{error}</div>}
      </section>
      <footer>
        <Button disabled={busy==='saving'} onClick={dismiss}>Cancel</Button>
        <Button variant="primary" disabled={!!busy||(!source&&!reset)} onClick={save}>
          {busy==='saving'?'Saving…':'Save cover'}
        </Button>
      </footer>
    </div>
  </Modal>;
}
