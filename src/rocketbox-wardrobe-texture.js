import {Texture,SRGBColorSpace,LinearFilter,LinearMipmapLinearFilter} from 'three';
import {rocketboxTopTexture,validRocketboxTop} from './rocketbox-wardrobe.js';

export async function fetchSwatch(file,signal,base){
 let revision;try{revision=JSON.parse(document.getElementById('boot-plan').textContent).rocketboxTopTextures?.[file]}catch{}
 const response=await fetch(new URL(revision??file,base),{signal});
 if(!response.ok)throw Error('Fabric texture unavailable');
 const blob=await response.blob();
 if(signal.aborted)throw new DOMException('Fabric cancelled','AbortError');
 const url=URL.createObjectURL(blob);
 try{
  const bitmap=await new Promise((resolve,reject)=>{
   const image=new Image();
   const cleanup=()=>signal.removeEventListener('abort',cancel);
   const cancel=()=>{cleanup();image.src='';reject(new DOMException('Fabric cancelled','AbortError'))};
   signal.addEventListener('abort',cancel,{once:true});
   image.onload=()=>{cleanup();resolve(image)};
   image.onerror=()=>{cleanup();reject(Error('Fabric texture could not be decoded'))};
   image.src=url;
  });
  const result=new Texture(bitmap);
  result.colorSpace=SRGBColorSpace;result.flipY=false;
  result.minFilter=LinearMipmapLinearFilter;result.magFilter=LinearFilter;
  result.needsUpdate=true;
  return result;
 }finally{URL.revokeObjectURL(url)}
}

/** Swap only the live Cloth material. A cancelled download cannot apply an
 * older choice, and switching drops the previous GPU texture immediately. */
export function createRocketboxWardrobe({armature,gender,renderer,onChange,onError,load=fetchSwatch,base}){
 const materials=new Map();
 armature.traverse(mesh=>{
  const m=mesh.material;
  if(m?.name==='Rocketbox_Cloth'&&m.map)materials.set(m,{map:m.map,normal:m.normalMap,roughness:m.roughness});
 });
 let selected='tee',texture=null,pending=null,dead=false;
 function apply(key,next){
  for(const [m,source] of materials){
   m.map=next??source.map;m.normalMap=next?null:source.normal;
   m.roughness=next?(key==='lounge'?.94:.88):source.roughness;
   m.needsUpdate=true;
  }
  texture?.dispose();texture=next;selected=key;onChange(key);
 }
 async function select(value){
  if(dead)return;
  const key=validRocketboxTop(gender,value);
  pending?.abort();pending=null;
  if(key===selected){onChange(key);return}
  if(!materials.size){onError(selected);return}
  const file=rocketboxTopTexture(gender,key);
  if(!file){apply(key,null);return}
  const work=new AbortController();pending=work;
  try{
   const next=await load(file,work.signal,base??document.baseURI);
   if(dead||pending!==work||work.signal.aborted){next.dispose();return}
   pending=null;
   const source=materials.values().next().value.map;
   next.anisotropy=source.anisotropy;
   next.wrapS=source.wrapS;next.wrapT=source.wrapT;
   try{renderer?.initTexture?.(next)}catch(error){next.dispose();throw error}
   apply(key,next);
  }catch(error){if(!dead&&!work.signal.aborted){pending=null;onError(selected)}}
 }
 return {select,dispose(){
  dead=true;pending?.abort();pending=null;
  for(const [m,s] of materials){m.map=s.map;m.normalMap=s.normal;m.roughness=s.roughness;m.needsUpdate=true}
  texture?.dispose();texture=null;
 }};
}
