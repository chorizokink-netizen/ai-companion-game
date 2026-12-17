/** Export geometry-only QA copies and send the actual Rocketbox shapes to
 * Blender. Does not change the production GLBs, materials or voice assets. */
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dequantize} from '@gltf-transform/functions';
import {MeshoptDecoder} from 'meshoptimizer';
import {createCallEmotions} from '../src/call-emotions.js';
import {writeFile} from 'node:fs/promises';

const temp=await mkdtemp(join(tmpdir(),'rocketbox-emotions-'));
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
try{
 for(const cast of ['mira','marko']){
   const doc=await io.read('public/avatars/'+cast+'-rb.glb');
   for(const texture of doc.getRoot().listTextures())texture.dispose();
   for(const ext of doc.getRoot().listExtensionsUsed())ext.dispose();
   await doc.transform(dequantize());
   await io.write(join(temp,cast+'.glb'),doc);
 }
 const make=trigger=>{const fx=createCallEmotions();trigger(fx);return fx.sample(400).morphs};
 const geometry={
   joy:make(fx=>fx.speak('',null,'happy',0)),
   empathy:make(fx=>fx.speak('',null,'sad',0)),
   surprise:make(fx=>fx.speak('','surprised','neutral',0)),
   thought:make(fx=>fx.think(0)),
   micro:make(fx=>fx.listen({humor:true},0)),
 };
 await writeFile(join(temp,'weights.json'),JSON.stringify(geometry));
 const output=execFileSync(process.env.BLENDER||'blender',['-b','-t','2','--python','assets-src/talkinghead/audit_call_emotion_rigs.py','--',temp],{encoding:'utf8'});
 const proof=output.split('\n').find(line=>line.startsWith('EMOTION_AUDIT='));
 if(!proof)throw Error(output);
 process.stdout.write(JSON.stringify(JSON.parse(proof.slice(14)),null,2)+'\n');
}finally{await rm(temp,{recursive:true,force:true})}
