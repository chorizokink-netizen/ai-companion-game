import sharp from 'sharp';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const dir=process.argv[2];
const result={width:1080,height:1920};
try{
 const frames=await Promise.all(['before','after'].map(async arm=>{
  const data=await windowless(arm);
  result[arm+'RawSha256']=createHash('sha256').update(data).digest('hex');
  return data;
 }));
 let pixelsDifferent=0,maxChannelDifference=0;
 for(let i=0;i<frames[0].length;i+=3){
  let largest=0;
  for(let c=0;c<3;c++)largest=Math.max(largest,Math.abs(frames[0][i+c]-frames[1][i+c]));
  if(largest)pixelsDifferent++;
  maxChannelDifference=Math.max(maxChannelDifference,largest);
 }
 Object.assign(result,{pixelsDifferent,maxChannelDifference,samePixels:pixelsDifferent===0});
}catch(e){result.error=String(e);}
await writeFile(join(dir,'frame-comparison.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
if(!result.samePixels)process.exitCode=1;
async function windowless(arm){
 const {data,info}=await sharp(join(dir,arm+'-frame-1080x1920.png')).toColourspace('srgb').removeAlpha().raw().toBuffer({resolveWithObject:true});
 if(info.width!==result.width||info.height!==result.height||info.channels!==3)throw Error('Unexpected image dimensions or format');
 return data;
}
