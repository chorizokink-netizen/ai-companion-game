import {ACTIVE_HEROINE} from '../shared/heroine-config.mjs';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import sharp from 'sharp';
import {videoSelfieFiles,videoSelfieMaxBytes} from '../src/call-video-handheld.js';

import {continuitySelfieFiles} from '../src/call-selfie-continuity.js';

import {getEnabledPortraitIds} from '../shared/companions.mjs';
import {videoCompanionSourceIds} from './video-companion-output.mjs';

const root=ACTIVE_HEROINE.assetRoot;
const filesFor=ids=>ids.flatMap(id=>[...videoSelfieFiles(id),...continuitySelfieFiles(id)]);
export async function buildVideoSelfies(output,portraits){
  portraits=getEnabledPortraitIds(portraits);
  const sourceIds=ACTIVE_HEROINE.mode==='legacy'?videoCompanionSourceIds:portraits;
  const files=filesFor(portraits), sourceFiles=filesFor(sourceIds);
  const revisions=[...new Set(files.map(file=>Number(file.split('/')[0].slice(9))))];
  const manifests=new Map(await Promise.all(revisions.map(async version=>{
    const folder='selfies-v'+version;
    const manifest=JSON.parse(await readFile(join(root,folder,'checks.json'),'utf8'));
    if(manifest.version!==version||manifest.metric!=='OpenCV SFace cosine'||
      Object.keys(manifest.files??{}).length!==sourceFiles.filter(file=>file.startsWith(folder+'/')).length||
      Object.keys(manifest.referenceFiles??{}).length!==sourceIds.length||
      !portraits.every(id=>/^[0-9a-f]{64}$/.test(manifest.referenceFiles[id]??''))){
      throw Error('Invalid video selfie verification manifest: '+folder);
    }
    return [folder,manifest];
  })));
  const original=manifests.get('selfies-v2').referenceFiles;
  if(![...manifests.values()].every(manifest=>portraits.every(id=>manifest.referenceFiles[id]===original[id]))){
    throw Error('New video selfies must use the original portrait references');
  }
  const seen=new Set();
  for(const file of files){
    const target=join(output,file),body=await readFile(join(root,file));
    const hash=createHash('sha256').update(body).digest('hex'),proof=manifests.get(file.split('/')[0])?.files[file];
    const {format,width,height}=await sharp(body).metadata();
    if(!proof||proof.sha256!==hash||proof.bytes!==body.length||seen.has(hash)||
      !Number.isFinite(proof.cosine)||proof.cosine<0.6||proof.cosine>1||
      !Number.isFinite(proof.closestOther)||proof.closestOther>=proof.cosine||
      body.length<1024||body.length>videoSelfieMaxBytes||format!=='jpeg'||width!==480||height!==640){
      throw Error('Invalid video selfie: '+file);
    }
    if(file.startsWith('selfies-v5/')){
      const [,id,name]=file.split('/'),[time,place]=name.slice(0,-4).split('-');
      const album=manifests.get('selfies-v5');
      if(proof.look!==id||proof.time!==time||proof.scene!==place||proof.visualContinuity!==true||
        !album.looks?.[id]?.outfit||!album.looks?.[id]?.hair){throw Error('Missing reviewed selfie continuity: '+file);}
    }
    seen.add(hash);
    await mkdir(dirname(target),{recursive:true});
    await writeFile(target,body);
  }
}
