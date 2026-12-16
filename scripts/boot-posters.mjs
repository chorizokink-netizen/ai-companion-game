import sharp from 'sharp';
import {resolve} from 'node:path';

export async function makeBootPosters(root){
  return Object.fromEntries(await Promise.all(
    [['female','mira'],['male','marko']].map(async([gender,cast])=>{
      // Source: Leonid’s v10 neutral in-game review, not a different rig.
      const source=resolve(root,'status/review/avatars-v10',cast+'-front.jpg');
      const data=await sharp(source).resize(390,844,{fit:'cover'}).webp({quality:79}).toBuffer();
      if(data.length>34000)throw Error('Call poster exceeds 34 KB: '+cast);
      return [gender,'data:image/webp;base64,'+data.toString('base64')];
    })));
}
