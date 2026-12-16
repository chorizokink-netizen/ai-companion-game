import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

export async function makeBootPosters(root){
  return Object.fromEntries(await Promise.all(
    [['female','mira'],['male','marko']].map(async([gender,cast])=>{
      // Leonid’s pixel-aligned real first draw, from the same GLB as the call.
      const data=await readFile(resolve(root,'public','avatars',cast+'-poster.webp'));
      const {width,height}=await sharp(data).metadata();
      if(width!==390||height!==844||data.length>34000)throw Error('Invalid 390×844 call poster: '+cast);
      return [gender,'data:image/webp;base64,'+data.toString('base64')];
    })));
}
