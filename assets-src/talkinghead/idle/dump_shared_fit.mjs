/** Capture the actual glTF skin deformation at sampled timestamps. No
 * viewport, WebGL, remote requests, clipping hacks or substitute clothing.
 * Garments bind with the production call-wardrobe controller. */
import fs from 'node:fs/promises';
import {resolve,dirname,join,basename} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {Group,Quaternion,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createCallWardrobe} from '../../../src/call-wardrobe.js';
import {callHairRestInverse} from '../../../src/call-hair.js';
import {callHairstyles} from '../../../src/call-hair-catalog.js';

const root=resolve(process.argv[2]??'.');
const dest=resolve(process.argv[3]??'/tmp/tykho-idle-fit/dump');
const pub=join(root,'public');
globalThis.self=globalThis;
await fs.mkdir(dest,{recursive:true});
globalThis.document={baseURI:pathToFileURL(pub+'/').href,getElementById(){return null}};
globalThis.fetch=async url=>{
 if(!String(url).startsWith('file:'))throw Error('The audit reads only local GLBs');
 const file=fileURLToPath(url);
 const override=process.env.MIRA_SWEATER_FIX;
 const asset=override&&basename(file)==='mira-top-sweater.glb'?override:file;
 return new Response(await withoutTextures(asset));
};
const gltfloader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function withoutTextures(path){
 const src=await fs.readFile(path),len=src.readUInt32LE(12),doc=JSON.parse(src.subarray(20,20+len).toString('utf8'));
 if(!doc.images?.length)return src;
 delete doc.images;delete doc.textures;delete doc.samplers;
 doc.extensionsUsed=doc.extensionsUsed?.filter(x=>x!=='EXT_texture_webp');
 doc.extensionsRequired=doc.extensionsRequired?.filter(x=>x!=='EXT_texture_webp');
 const clean=val=>{
   if(!val||typeof val!=='object')return;
   for(const k of Object.keys(val)){
     if(k.toLowerCase().endsWith('texture'))delete val[k];
     else clean(val[k]);
   }
 };
 for(const m of doc.materials??[])clean(m);
 const encoded=Buffer.from(JSON.stringify(doc)),padding=(4-encoded.length%4)%4,binTail=src.subarray(20+len);
 const out=Buffer.alloc(20+encoded.length+padding+binTail.length,32);
 src.copy(out,0,0,20);out.writeUInt32LE(out.length,8);out.writeUInt32LE(encoded.length+padding,12);
 encoded.copy(out,20);binTail.copy(out,20+encoded.length+padding);return out;
}
async function load(path){
 const b=await withoutTextures(path);return await gltfloader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),pathToFileURL(dirname(path)+'/').href);
}
const clipIds=['breath-shift','shoulder-stretch','soft-laugh'];
const clips={};
for(const id of clipIds){
 const file=join(pub,'anims',`idle-${id}.glb`);
 const {animations}=await load(file);
 if(animations.length!==1||animations[0].tracks.length!==7)throw Error('Bad clip '+id);
 const c=animations[0];
 clips[id]={duration:c.duration,tracks:c.tracks.map(t=>({name:t.name.split('.')[0],interp:t.createInterpolant(new Float32Array(4))}))};
}
const v=new Vector3(),dq=new Quaternion();

for(const cast of ['mira','marko']){
 const g=cast==='mira'?'female':'male';
 const opts=callHairstyles[g];const tops=cast==='mira'?['plaid','sweater']:['hoodie','turtleneck'];
 const {scene}=await load(join(pub,'avatars',cast+'.glb'));
 const arm=scene.getObjectByName('Armature'),h=scene.getObjectByName('Head'),inverse=callHairRestInverse(scene);
 const bones=JSON.parse(await fs.readFile(new URL('./'+cast+'-neutral-call.json',import.meta.url),'utf8'));
 const base=new Map();
 for(const [name,q] of Object.entries(bones)){
   const joint=scene.getObjectByName(name);
   if(joint)base.set(name,new Quaternion().fromArray(q));
 }
 const hairDefault=[];let skinObj=null;
 for(const name of opts[0].replaces)arm.getObjectByName(name).traverse(m=>{if(m.isMesh)hairDefault.push(m)});
 // Wardrobe sees the actual starter skin, actual garment GLBs and complete live bone names.
 const ward=createCallWardrobe({armature:arm,gender:g,portraitMaterial:m=>m.clone(),onChange(){},onError(){throw Error('Wardrobe load failed')}});
 const allTops={tee:[]},allHair={default:hairDefault};
 arm.traverse(m=>{
   if(!m.isSkinnedMesh)return;
   if(/^Skin_[FM]_sport/.test(m.name))skinObj=m;
   if((cast==='mira'&&/^(Outfit_F_sport|Mira_Neckline_Seam)/.test(m.name))||
      (cast==='marko'&&(m.material.name==='Clothing_Sport_Tee'||m.name==='Marko_Crewneck_Binding')))allTops.tee.push(m);
 });
 const teeIndices=new Map(allTops.tee.map(m=>[m,m.geometry.index]));
 for(const n of tops){
   await ward.select(n);
   const p=arm.getObjectByName('CallTop_'+n);
   if(!p)throw Error('Missing '+n);
   (allTops[n]=[]);
   p.traverse(m=>{if(m.isMesh)allTops[n].push(m)});
 }
 await ward.select('tee');
 for(const [m,i] of teeIndices)m.geometry.setIndex(i);
 for(const opt of opts){
   const {scene:groom}=await load(join(pub,opt.path));
   const group=new Group();
   group.matrixAutoUpdate=false;group.matrix.copy(inverse);group.matrixWorldNeedsUpdate=true;
   group.add(groom);h.add(group);
   allHair[opt.id]=[];groom.traverse(m=>{if(m.isMesh)allHair[opt.id].push(m)});
 }
 function apply(id,t){
   for(const [n,q] of base)scene.getObjectByName(n).quaternion.copy(q);
   const clip=clips[id];
   for(const {name,interp} of clip.tracks)scene.getObjectByName(name).quaternion.multiply(dq.fromArray(interp.evaluate(t)).normalize());
   scene.getObjectByName('Hips').position.set(0,1,0);
   scene.updateMatrixWorld(true);
 }
 const per=(groups,domain,prefix)=>{
   const ret={};
   for(const [name,parts] of Object.entries(groups)){
     let total=0;let idx=[];
     for(const m of parts){
       const gl=m.geometry;const count=gl.attributes.position.count;
       if(gl.index){for(const i of gl.index.array)idx.push(i+total)}
       else for(let j=0;j<count;j++)idx.push(j+total);
       total+=count;
     }
     if(!parts.length)throw Error('Empty '+domain+'/'+name);
     ret[name]={mesh:parts,count:total,ix:new Uint32Array(idx),type:domain,prefix:prefix+'/'+domain+'-'+name};
   }
   return ret;
 };
 apply('breath-shift',0);
 const directory=join(dest,cast);await fs.mkdir(directory,{recursive:true});
 const perHair=per(allHair,'hair',directory),perTops=per(allTops,'top',directory);
 const perSkin=per({body:[skinObj]},'skin',directory);
 const skinAttr=skinObj.geometry.attributes;
 const armMask=new Uint8Array(skinAttr.position.count),skinIndex=skinObj.geometry.index.array;
 for(let i=0;i<armMask.length;i++)for(let lane=0;lane<4;lane++){
   const name=skinObj.skeleton.bones[skinAttr.skinIndex.getComponent(i,lane)]?.name;
   if(/^(Left|Right)(Shoulder|Arm|ForeArm|Hand)/.test(name)&&skinAttr.skinWeight.getComponent(i,lane)>.17)armMask[i]=1;
 }
 const armTris=[];
 for(let i=0;i<skinIndex.length;i+=3)if(skinIndex.slice(i,i+3).some(j=>armMask[j]))armTris.push(skinIndex[i],skinIndex[i+1],skinIndex[i+2]);
 if(!armTris.length)throw Error('No shoulder/arm triangles in '+cast);
 await fs.writeFile(join(directory,'skin-shoulder-arms.ix'),new Uint8Array(new Uint32Array(armTris).buffer));
 const meshes=[...Object.values(perHair),...Object.values(perTops),...Object.values(perSkin)];
 for(const m of meshes)await fs.writeFile(m.prefix+'.ix',new Uint8Array(m.ix.buffer));
 const meta={cast,clips:{},hair:Object.keys(perHair),tops:Object.keys(perTops)};
 for(const id of clipIds){
   const clip=clips[id];
   const reviewed=new Set();
   for(let i=0;i<clip.duration-0.01;i+=.3)reviewed.add(Number(i.toFixed(2)));
   reviewed.add(Number(clip.duration.toFixed(2)));
   for(const t of ({'breath-shift':[1.55,2.63,4.87],'shoulder-stretch':[2.05,2.23,2.65,4.56],'soft-laugh':[1.41,1.58,2.04,2.26,2.63]}[id]))reviewed.add(t);
   const frames=[...reviewed].sort((a,b)=>a-b);
   meta.clips[id]=frames;
   const movement={};
   for(const t of frames){
     apply(id,t);
     if(!movement[id])movement[id]={};
     const eye=scene.getObjectByName('LeftEye').getWorldPosition(new Vector3()).lerp(scene.getObjectByName('RightEye').getWorldPosition(new Vector3()),.5);
     const shoulders=['LeftArm','RightArm'].map(n=>scene.getObjectByName(n).getWorldPosition(new Vector3()).toArray());
     movement[id][t]={eye:eye.toArray(),shoulders};
     for(const m of meshes){
       const buffer=new Float32Array(m.count*3);let i=0;
       for(const mesh of m.mesh){
         const n=mesh.geometry.attributes.position.count;
         for(let j=0;j<n;j++){
           mesh.getVertexPosition(j,v).applyMatrix4(mesh.matrixWorld);
           buffer[i++]=v.x;buffer[i++]=v.y;buffer[i++]=v.z;
         }
       }
       if(buffer.some(x=>!Number.isFinite(x)))throw Error('Bad positions');
       await fs.writeFile(`${m.prefix}-${id}-${t.toFixed(2)}.f32`,new Uint8Array(buffer.buffer));
     }
   }
   for (const [t,sample] of Object.entries(movement[id])){
     const first=movement[id][0];
     sample.relativeEyeMm=sample.eye.map((x,i)=>+(1000*(x-first.eye[i])).toFixed(2));
     sample.shoulderLiftMm=sample.shoulders.map((x,i)=>+(1000*(x[1]-first.shoulders[i][1])).toFixed(2));
   }
   (meta.motion??={})[id]=Object.fromEntries(Object.entries(movement[id]).map(([t,d])=>[t,{eyeMm:d.relativeEyeMm,shoulderLiftMm:d.shoulderLiftMm}]));
   console.log(cast,id,frames.length,'time samples');
 }
 await fs.writeFile(join(directory,'review.json'),JSON.stringify(meta,null,2));
}
