import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import sharp from 'sharp';
import {videoSelfieFiles,videoSelfieMaxBytes} from '../src/call-video-handheld.js';

const root='assets-src/neural-video';
export async function buildVideoSelfies(output,portraits){
  const files=portraits.flatMap(videoSelfieFiles);
  const manifest=JSON.parse(await readFile(join(root,'selfies-v2','checks.json'),'utf8'));
  if(manifest.version!==2||manifest.metric!=='OpenCV SFace cosine'||Object.keys(manifest.files??{}).length!==files.length){
    throw Error('Invalid video selfie verification manifest');
  }
  const seen=new Set();
  for(const file of files){
    const target=join(output,file),body=await readFile(join(root,file));
    const hash=createHash('sha256').update(body).digest('hex'),proof=manifest.files[file];
    const {format,width,height}=await sharp(body).metadata();
    if(!proof||proof.sha256!==hash||proof.bytes!==body.length||seen.has(hash)||
      !Number.isFinite(proof.cosine)||proof.cosine<0.6||proof.cosine>1||
      !Number.isFinite(proof.closestOther)||proof.closestOther>=proof.cosine||
      body.length<1024||body.length>videoSelfieMaxBytes||format!=='jpeg'||width!==480||height!==640){
      throw Error('Invalid video selfie: '+file);
    }
    seen.add(hash);
    await mkdir(dirname(target),{recursive:true});
    await writeFile(target,body);
  }
}
