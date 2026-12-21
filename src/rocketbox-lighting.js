import {Color,Vector3} from 'three';

const output='vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;';

// A broad portrait source is cheaper than an extra PBR light and shadow pass.
// Keep the original BRDF (maps, eyes, stock light) and only reshape its diffuse
// fill, add the soft opposing rim, and preserve local skin contact shadows.
export function rocketboxRoomLight({lighting,exposure,rim,daylight}){
 const shaped={...lighting,lightAmbientIntensity:lighting.lightAmbientIntensity*.81,
   lightDirectIntensity:lighting.lightDirectIntensity*.88};
 if(daylight)return {lighting:shaped,exposure:exposure*.94,rim,daylight};
 // Amber practical key, near-neutral bounce. Tint existing lights instead of
 // adding a render pass; keep the lamp-side direction authored for each room.
 const key=new Color(lighting.lightDirectColor).lerp(new Color(0xffbe82),.57);
 const bounce=new Color(lighting.lightAmbientColor).lerp(new Color(0xffeee0),.36);
 const edge=new Color(rim.color).lerp(new Color(0xffab68),.34);
 return {lighting:{...shaped,lightAmbientColor:bounce.getHex(),
   lightAmbientIntensity:shaped.lightAmbientIntensity*.87,
   lightDirectColor:key.getHex(),lightDirectIntensity:shaped.lightDirectIntensity*1.12},
  exposure:exposure*.99,rim:{...rim,color:edge.getHex(),intensity:rim.intensity*1.17},daylight};
}

export function createRocketboxLightVectors(portrait){
 const fillDirection=new Vector3();
 return {...portrait,fillDirection,updatePortraitFill(){
   // Toward the shadow cheek, broad enough to keep both eyes legible.
   const dir=portrait.keyDir;
   fillDirection.set(-dir.x*.95,.18,.88).normalize();
 }};
}

export function shadeRocketboxPortrait(material,lights){
 const kind=material?.name?.match(/^Rocketbox_(Head|Body|Cloth|Hair)$/)?.[1];
 if(!kind||!material.isMeshStandardMaterial||!material.map)return false;
 if(material.userData.rocketboxPortraitLight)return true;
 const previous=material.onBeforeCompile;
 const cacheKey=material.customProgramCacheKey.call(material);
 const head=kind==='Head',hair=kind==='Hair';
 material.onBeforeCompile=function(shader,renderer){
   previous.call(this,shader,renderer);
   shader.uniforms.rbPortraitKeyDirection={value:lights.keyDir};
   shader.uniforms.rbPortraitFillDirection={value:lights.fillDirection};
   shader.uniforms.rbPortraitFill={value:lights.fill};
   shader.uniforms.rbPortraitRimDirection={value:lights.rimDir};
   shader.uniforms.rbPortraitRim={value:lights.edge};
   // These three low-frequency angles interpolate smoothly across the rig.
   // Keep the 3 matrix multiplications out of the expensive mobile pixel pass.
   shader.vertexShader=shader.vertexShader
    .replace('varying vec3 vViewPosition;',`varying vec3 vViewPosition;
      uniform vec3 rbPortraitKeyDirection,rbPortraitFillDirection,rbPortraitRimDirection;
      varying vec3 rbPortraitAngles;`)
    .replace('#include <normal_vertex>',`#include <normal_vertex>
      vec3 rbPortraitVertexN=normalize(transformedNormal);
      vec3 rbPortraitWorldN=rbPortraitVertexN*mat3(viewMatrix);
      rbPortraitAngles=vec3(dot(rbPortraitWorldN,rbPortraitKeyDirection),
        dot(rbPortraitWorldN,rbPortraitFillDirection),dot(rbPortraitWorldN,rbPortraitRimDirection));`);
   shader.fragmentShader=shader.fragmentShader
    .replace('uniform float opacity;',`uniform float opacity;
      uniform vec3 rbPortraitFill,rbPortraitRim;
      varying vec3 rbPortraitAngles;`)
    .replace(output,`
      vec3 rbPortraitN=nonPerturbedNormal;
      vec3 rbPortraitFace=gl_FrontFacing?rbPortraitAngles:-rbPortraitAngles;
      float rbPortraitKey=rbPortraitFace.x;
      float rbPortraitFillN=rbPortraitFace.y;
      float rbPortraitRimN=rbPortraitFace.z;
      float rbPortraitEdge=1.0-max(0.0,dot(rbPortraitN,normalize(vViewPosition)));
      // Local penumbra, not a painted global darkening: a broad window key
      // loses light gradually on the far cheek and below the chin.
      float rbPortraitShade=mix(.91,1.02,smoothstep(-.65,.63,rbPortraitKey));
      ${head?`// Shared teeth, eyes and dark scalp must not inherit skin contact shadow.
      vec2 rbPortraitJaw=(vMapUv-vec2(.5,.535))/vec2(.217,.116);
      float rbPortraitSkin=smoothstep(.04,.105,diffuseColor.r-diffuseColor.b);
      float rbPortraitContact=(1.0-smoothstep(.10,1.0,dot(rbPortraitJaw,rbPortraitJaw)))*rbPortraitSkin;
      rbPortraitShade*=1.0-.12*rbPortraitContact;
      `:``}
      float rbPortraitSoft=.19*smoothstep(-.30,.94,rbPortraitFillN);
      float rbPortraitRimMask=smoothstep(-.12,.85,rbPortraitRimN)*rbPortraitEdge*rbPortraitEdge;
      totalDiffuse=totalDiffuse*rbPortraitShade+diffuseColor.rgb*
        (rbPortraitFill*rbPortraitSoft+rbPortraitRim*(rbPortraitRimMask*${hair?'.62':'.57'}));
      ${output}`);
 };
 material.customProgramCacheKey=()=>cacheKey+'|rocketbox-soft-portrait-v1-'+kind;
 material.userData.rocketboxPortraitLight=true;
 material.needsUpdate=true;
 return true;
}
