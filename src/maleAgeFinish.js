import {NoColorSpace,TextureLoader} from 'three'

const ageMaps=new Map()
export function loadMaleAgeMap(url){
  if(!ageMaps.has(url)){
    ageMaps.set(url,new TextureLoader().loadAsync(url).then(texture=>{
      // The baked data atlas uses glTF's UV origin, unlike TextureLoader's default.
      texture.flipY=false
      texture.colorSpace=NoColorSpace
      texture.needsUpdate=true
      return texture
    }).catch(error=>{ageMaps.delete(url);throw error}))
  }
  return ageMaps.get(url)
}
export const maleAgeUniforms=()=>({amount:{value:0},atlas:{value:null}})
function uniform(shader,age){
  shader.uniforms.avatarMaleAge=age.amount
  shader.uniforms.avatarMaleAgeAtlas=age.atlas
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
    uniform float avatarMaleAge;
    uniform sampler2D avatarMaleAgeAtlas;`)
}
export function stockAgeSkin(shader,age){
  if(!age)return
  uniform(shader,age)
  shader.fragmentShader=shader.fragmentShader.replace('/* V21_AGE_SURFACE */',`
    #ifdef USE_MAP
      if(avatarMaleAge>.001){
        // R is Blender-baked crease height, not colored lines in the skin.
        float stockAgeHeight=texture2D(avatarMaleAgeAtlas,vMapUv).r;
        vec2 ageBump=vec2(dFdx(stockAgeHeight),dFdy(stockAgeHeight))*.00185;
        dh+=avatarMaleAge*clamp(ageBump,vec2(-.00034),vec2(.00034));
      }
    #endif
  `)
}
export function stockAgeHair(shader,age){
  if(!age)return
  uniform(shader,age)
  shader.vertexShader=shader.vertexShader
    .replace('#include <common>','#include <common>\nvarying vec3 vAgeHairRest;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvAgeHairRest=position;')
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>','#include <common>\nvarying vec3 vAgeHairRest;')
    .replace('/* V21_AGE_HAIR */',`
      if(avatarMaleAge>.001){
        // G is the Blender-authored cylindrical temple mask (grooms stay untouched).
        vec3 a=vAgeHairRest;
        vec2 ageHairUV=vec2(atan(a.x,a.z-.043)/6.2831853+.5,(a.y-1.50)/.30);
        float salt=texture2D(avatarMaleAgeAtlas,ageHairUV).g;
        vec3 silver=vec3(.44,.438,.417)*(.71+.30*clamp(fiber,.0,1.3));
        diffuseColor.rgb=mix(diffuseColor.rgb,silver,avatarMaleAge*.93*salt);
      }
    `)
}
export function stockAgeBeard(shader,age){
  if(!age)return
  uniform(shader,age)
  shader.fragmentShader=shader.fragmentShader.replace('/* V21_AGE_BEARD */',`
    #ifdef USE_MAP
      if(avatarMaleAge>.001){
        float salt=texture2D(avatarMaleAgeAtlas,vMapUv).b;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.29,.284,.272),avatarMaleAge*.70*salt);
      }
    #endif
  `)
}
