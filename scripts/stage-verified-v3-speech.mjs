import {createHash} from 'node:crypto';
import {copyFile,lstat,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseVerifiedV3Inventory} from '../preview/neural/verified-v3-speech.js';

import {videoCompanionIds as ids, videoCompanionSourceIds} from './video-companion-output.mjs';

export const v3Root='assets-src/neural-video/verified-v3-speech';

const stateIds=['listen','think','smile','empathy','greet','farewell'];
const sha=b=>createHash('sha256').update(b).digest('hex');
const readJson=async p=>JSON.parse(await readFile(p,'utf8'));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=/^[a-f0-9]{64}$/;
const flat=/^[a-z0-9][a-z0-9-]{0,55}\.mp4$/;
const fail=what=>{throw Error('Verified V3: '+what);};

async function checked(path,bytes,digest){
  if(!hash.test(digest)||!(await lstat(path)).isFile())fail('invalid media '+path);
  const data=await readFile(path);
  if(data.length!==bytes||sha(data)!==digest)fail('media mismatch '+path);
  return data.length;
}

export async function planVerifiedV3Speech(output,source=v3Root,selectedIds=ids){
  // Source is optional on branches before V3. A partially staged release fails.
  try{await lstat(source);}catch(e){if(e.code==='ENOENT')return null;throw e;}
  const proofBytes=await readFile(join(source,'audit.json'));
  const proof=JSON.parse(proofBytes);
  const score=proof.score;
  if(score?.releaseScorePass!==true||score.events!==3480||!Number.isInteger(score.matches)||
     score.matches<2436||score.matches>3480||!same(Object.keys(proof.portraits??{}).sort(),[...videoCompanionSourceIds].sort()))fail('independent audit missing');
  const path='media-r6-v3-'+sha(Buffer.concat([proofBytes,Buffer.from(JSON.stringify(selectedIds))])).slice(0,16)+'/';
  const portraits={},totals={};
  for(const id of selectedIds){
    const src=join(source,id),dst=join(output,path,id);
    const oldRoot=join(output,'media-r5','neural-packs','v4',id);
    const old=await readJson(join(oldRoot,'manifest.json'));
    const manifestBytes=await readFile(join(src,'manifest.json'));
    const manifest=JSON.parse(manifestBytes);
    const audit=proof.portraits[id];
    if(manifest.version!==4||old.version!==4||manifest.portraitId!==id||old.portraitId!==id||
       manifest.actor!==old.actor||manifest.width!==old.width||manifest.height!==old.height||
       manifest.phrases.length!==53||old.phrases.length!==53||audit.silentStates!==6||
       Object.keys(audit.speech).length!==53||audit.manifestBytes!==manifestBytes.length)fail('bad inventory '+id);
    if(!same(Object.keys(manifest.assets).sort(),[...stateIds].sort())||
       !same(Object.keys(old.assets).sort(),[...stateIds].sort()))fail('bad state inventory '+id);
    let stateBytes=0,auditStateBytes=0,mediaBytes=0;
    for(const state of stateIds){
      const a=manifest.assets[state],b=old.assets[state];
      if(!flat.test(a.file)||!hash.test(a.sha256)||!Number.isSafeInteger(a.bytes)||a.bytes<24||
         !['file','durationMs','source','voiced'].every(k=>a[k]===b[k]))
        fail('silent state changed '+id+'/'+state);
      // The untouched R5 builder can produce minor FFmpeg byte differences
      // between runs. V3 serves these exact existing bytes without a copy.
      // Keep native audit totals separate from this build's actual byte cap.
      auditStateBytes+=a.bytes;
      stateBytes+=await checked(join(oldRoot,b.file),b.bytes,b.sha256);
    }
    const rows=[],files=[];
    for(const [i,p] of manifest.phrases.entries()){
      const orig=old.phrases[i],receipt=audit.speech[p.id];
      if(!receipt||!flat.test(p.file)||!['id','file','text','tags','durationMs','tier'].every(k=>same(orig[k],p[k]))||
         p.sha256!==receipt.sha256||!Number.isInteger(receipt.frames)||receipt.frames<1||
         !Number.isInteger(receipt.wavePackets)||receipt.wavePackets<1)fail('unpaired speech '+id+'/'+p.id);
      const audioFile=p.file.replace(/\.mp4$/,'.m4a');
      const audioBytes=(await lstat(join(src,audioFile))).size;
      mediaBytes+=await checked(join(src,p.file),p.bytes,p.sha256)
                 +await checked(join(src,audioFile),audioBytes,receipt.sidecarSha256);
      rows.push([p.id,p.file,p.bytes,p.sha256,audioBytes,receipt.sidecarSha256]);
      files.push(p.file,audioFile);
    }
    if(!same((await readdir(src)).sort(),['manifest.json',...files].sort()))fail('extra source media '+id);
    if(audit.totalBytes!==manifestBytes.length+auditStateBytes+mediaBytes||audit.totalBytes>12_000_000)fail('pack exceeds audited size '+id);
    const raw={schema:1,portrait:id,rows};
    parseVerifiedV3Inventory(raw,id,'https://audit.invalid/');
    const data=JSON.stringify(raw)+'\n';
    const total=Buffer.byteLength(data)+stateBytes+mediaBytes;
    if(total>12_000_000)fail('published pack exceeds 12 MB '+id);
    await mkdir(dst,{recursive:true});
    await Promise.all(files.map(name=>copyFile(join(src,name),join(dst,name))));
    await writeFile(join(dst,'speech.json'),data);
    portraits[id]={bytes:Buffer.byteLength(data),sha256:sha(data)};
    totals[id]=total;
  }
  console.log('Verified V3 speech:',JSON.stringify({path,matches:score.matches,events:score.events,totals}));
  return {path,portraits};
}
