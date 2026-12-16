import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CALL_EXPRESSION_TARGETS} from './call-moods.js';

for(const gender of ['female','male'])test(gender+' call GLB has the rig and mouth shapes needed by TalkingHead',async()=>{
 const file=await readFile(new URL('../public/avatars/'+(gender==='male'?'marko':'mira')+'.glb',import.meta.url));
 assert.equal(file.readUInt32LE(0),0x46546c67);
 assert(file.length<=2_000_000,'source avatar byte budget');
 const length=file.readUInt32LE(12);
 const json=JSON.parse(file.subarray(20,20+length).toString('utf8'));
 const bones=new Set(json.nodes.map(n=>n.name));
 for(const name of ['Hips','Spine','Spine1','Spine2','Neck','Head','LeftEye','RightEye','LeftHand','RightHand','LeftToeBase','RightToeBase'])assert(bones.has(name),name);
 const targets=new Set(json.meshes.flatMap(m=>m.extras?.targetNames??[]));
 for(const name of ['viseme_aa','viseme_E','viseme_I','viseme_O','viseme_U','viseme_PP','viseme_FF','eyeBlinkLeft','eyeBlinkRight',...CALL_EXPRESSION_TARGETS])
   assert(targets.has(name),name);
});
