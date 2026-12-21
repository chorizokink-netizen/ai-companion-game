import {LoadingManager} from 'three';
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js';
import {rocketboxBasisRenderer} from './rocketbox-capabilities.js';
import basisJS from 'three/addons/libs/basis/basis_transcoder.js?url&no-inline';
import basisWasm from 'three/addons/libs/basis/basis_transcoder.wasm?url&no-inline';

// Keep the raw version for older browsers and a cold-cache fallback.
async function packedDecoder(){
 if(!import.meta.env.PROD||typeof DecompressionStream!=='function')return null;
 try{
   const [js,wasm]=await Promise.all([basisJS,basisWasm+'.gz'].map(url=>fetch(url,{redirect:'error'})));
   if(!js.ok||!wasm.ok)throw Error('Local compressed Basis decoder unavailable');
   const [script,bytes]=await Promise.all([js.blob(),wasm.arrayBuffer()]);
   const gzip=new Uint8Array(bytes,0,2);
   const binary=gzip[0]===31&&gzip[1]===139
     ?await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).blob()
     :new Blob([bytes]);
   const signature=new Uint8Array(await binary.slice(0,4).arrayBuffer());
   if(signature.join()!=='0,97,115,109')throw Error('Invalid local Basis WASM');
   return [URL.createObjectURL(script),URL.createObjectURL(binary)];
 }catch{return null;}
}

const rendererSlot=()=>{
  let resolve;
  const ready=new Promise(accept=>{resolve=accept});
  return {ready,resolve};
};
let rendererWait=rendererSlot(),renderer,prepared;
export function bindRocketboxRenderer(value){
 renderer=value;
 rendererWait.resolve(value);
}

// Do not retain a disposed renderer through the resolved promise or keep
// two Basis workers and their WASM heap alive after the last 3D scene exits.
export function releaseRocketboxRenderer(value,model){
 if(!value||renderer!==value)return;
 const lease=prepared;
 prepared=null;renderer=null;rendererWait=rendererSlot();
 if(lease)void Promise.resolve(model).then(()=>lease,()=>lease).then(loader=>{
   loader.dispose();performance.mark('tykho:rocketbox-transcoder-disposed');
 },()=>{});
}

export function warmRocketboxTranscoder(){
 if(prepared)return prepared;
 const targetReady=renderer??rendererWait.ready;
 const lease=(async()=>{
   const blobs=await packedDecoder();
   const manager=new LoadingManager();
   manager.setURLModifier(url=>url==='local-basis/basis_transcoder.js'?(blobs?.[0]??basisJS):
     url==='local-basis/basis_transcoder.wasm'?(blobs?.[1]??basisWasm):url);
   const loader=new KTX2Loader(manager).setTranscoderPath('local-basis/').setWorkerLimit(2);
   // Decode geometry while Basis initializes; the texture loader waits on
   // its own initialization promise and can reuse the same decoder.
   void loader.init().catch(()=>{loader.dispose();if(prepared===lease)prepared=null;})
     .finally(()=>blobs?.forEach(url=>URL.revokeObjectURL(url)));
   const target=await targetReady;
   loader.detectSupport(rocketboxBasisRenderer(target));
   // On Linux Mesa with emulated mobile formats, Three already avoids ASTC
   // and ETC. Software BC7 also stalls these portraits; prefer S3TC while
   // leaving native mobile formats unchanged.
   if(/Linux/u.test(navigator.platform)&&!/Android/u.test(navigator.userAgent)&&
     ['WEBGL_compressed_texture_astc','WEBGL_compressed_texture_etc',
       'EXT_texture_compression_bptc','WEBGL_compressed_texture_s3tc'].every(name=>target.extensions.has(name)))
     loader.workerConfig.bptcSupported=false;
   return loader;
 })();
 return prepared=lease;
}
