import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {ENABLED_COMPANION_SEXES} from '../shared/companions.mjs';

export async function makeBootPosters(root){
  const entries=await Promise.all(
    ENABLED_COMPANION_SEXES.map(async gender=>{
      const cast=gender==='male'?'marko':'mira';
      // Leonid’s pixel-aligned real first draw, from the same GLB as the call.
      const data=await readFile(resolve(root,'public','avatars',cast+'-poster.webp'));
      const {width,height}=await sharp(data).metadata();
      if(width!==390||height!==844||data.length>34000)throw Error('Invalid 390×844 call poster: '+cast);
      const rb=await readFile(resolve(root,'public','posters','rocketbox',cast+'-day.webp'));
      const rbInfo=await sharp(rb).metadata();
      if(rbInfo.width!==390||rbInfo.height!==844||rb.length>60000)throw Error('Invalid Rocketbox boot poster: '+cast);
      const dataUrl=bytes=>'data:image/webp;base64,'+bytes.toString('base64');
      return [gender,dataUrl(data),dataUrl(rb)];
    }));
  return {...Object.fromEntries(entries.map(([g,old])=>[g,old])),rocketbox:Object.fromEntries(entries.map(([g,,rb])=>[g,rb]))};
}
