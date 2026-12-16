import sharp from 'sharp';
import {resolve} from 'node:path';

const sources={
  'female-crop':'woman-crop-copper', 'female-sweep':'woman-sweep-dark',
  'female-bob':'woman-bob-chestnut', 'female-tied':'woman-tied-golden',
  'male-crop':'man-crop-dark', 'male-sweep':'man-side-part-golden',
  'male-bob':'man-textured-copper', 'male-tied':'man-brushed-back-chestnut'
};
export async function makeBootPosters(root){
  return Object.fromEntries(await Promise.all(Object.entries(sources).map(async([id,name])=>{
    const data=await sharp(resolve(root,'status/review/v8',name+'.jpg'))
      .extract({left:75,top:202,width:240,height:268}).resize({width:132}).webp({quality:72}).toBuffer();
    if(data.length>60000)throw Error('Startup WebP exceeds 60 KB: '+id);
    return [id,'data:image/webp;base64,'+data.toString('base64')];
  })));
}
