// Inspect encoded dimensions before asking the browser to allocate the bitmap.
function imageSize(bytes:Uint8Array):[number,number]{
  const view=new DataView(bytes.buffer);
  const prefix=String.fromCharCode(...bytes.subarray(0,16));
  if(bytes.length>=24&&prefix.startsWith('\x89PNG\r\n\x1a\n')&&prefix.slice(12)==='IHDR')
    return [view.getUint32(16),view.getUint32(20)];
  if(bytes.length>=30&&prefix.startsWith('RIFF')&&prefix.slice(8,12)==='WEBP'){
    switch(prefix.slice(12)){
      case 'VP8X':return [1+(view.getUint32(24,true)&0xffffff),1+(view.getUint32(26,true)>>>8)];
      case 'VP8L':return [1+(view.getUint32(21,true)&16383),1+((view.getUint32(21,true)>>>14)&16383)];
      case 'VP8 ':return [view.getUint16(26,true)&16383,view.getUint16(28,true)&16383];
    }
  }
  if(prefix.startsWith('\xff\xd8')){
    let offset=2;
    while(offset+9<=bytes.length&&bytes[offset]===255){
      const marker=bytes[offset+1];
      if(marker===255){offset++;continue}
      if(marker===0xda||marker===0xd9)break;
      const length=view.getUint16(offset+2);
      if(length<2||offset+2+length>bytes.length)break;
      if(length>=8&&[0xc0,0xc1,0xc2].includes(marker))
        return [view.getUint16(offset+7),view.getUint16(offset+5)];
      offset+=2+length;
    }
  }
  throw Error('Choose a PNG, JPEG or WebP image.');
}

export async function decodeImage(file:File):Promise<ImageBitmap>{
  if(file.size>10*1024*1024)throw Error('Choose an image smaller than 10 MB.');
  const [width,height]=imageSize(new Uint8Array(await file.arrayBuffer()));
  if(!width||!height||width*height>40000000)throw Error('Choose a smaller image (up to 40 megapixels).');
  const source=await createImageBitmap(file).catch(()=>{throw Error('Cannot read this image. Choose a different file.')});
  if(source.width*source.height>40000000){
    source.close();
    throw Error('Choose a smaller image (up to 40 megapixels).');
  }
  return source;
}
