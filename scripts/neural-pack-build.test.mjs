import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {buildNeuralPacks} from './neural-pack-build.mjs';

for(const version of [2,3])test('build rejects v'+version+' above 8 MB when the manifest takes it over the cap',async()=>{
  const temp=await mkdtemp(resolve(tmpdir(),'neural-pack-build-'));
  try{
    const ids=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
    const states=['listen','think','greet','smile','empathy','farewell'];
    await Promise.all(ids.map(async id=>{
      const dir=resolve(temp,'neural-packs/v'+version,id);
      await mkdir(dir,{recursive:true});
      const clip=(id,bytes)=>({file:id+'.mp4',sha256:'a'.repeat(64),bytes});
      const assets=Object.fromEntries(states.map((state,i)=>[state,clip(state,i<4?1_999_700:24)]));
      const phrases=Array.from({length:20},(_,i)=>({...clip('phrase-'+i,24),id:'phrase-'+i,text:'Привіт',tags:[]}));
      const manifest={version,portraitId:id,actor:id.startsWith('mira')?'mira':'mark',width:720,height:1280,assets,phrases};
      const data=JSON.stringify(manifest);
      assert(Object.values(assets).concat(phrases).reduce((sum,entry)=>sum+entry.bytes,0)<8_000_000);
      await writeFile(resolve(dir,'manifest.json'),data);
    }));
    await assert.rejects(buildNeuralPacks(temp),new RegExp('v'+version+' pack exceeds storage budget'));
  }finally{await rm(temp,{recursive:true,force:true});}
});
