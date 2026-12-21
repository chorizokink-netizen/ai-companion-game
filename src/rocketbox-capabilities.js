const ASTC='WEBGL_compressed_texture_astc';

// Some legacy WebGL implementations advertise ASTC without its profile API.
// Hide only that incomplete extension from Basis format negotiation.
export function rocketboxBasisRenderer(renderer){
 if(renderer.isWebGPURenderer===true)return renderer;
 const extensions=renderer.extensions;
 if(!extensions.has(ASTC))return renderer;
 const astc=extensions.get(ASTC);
 if(typeof astc?.getSupportedProfiles==='function')return renderer;
 return {extensions:{
  has:name=>name!==ASTC&&extensions.has(name),
  get:name=>name===ASTC?null:extensions.get(name),
 }};
}
