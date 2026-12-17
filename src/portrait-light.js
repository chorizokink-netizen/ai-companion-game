import {Color,Vector3} from 'three';

// Diffuse front key and room rim on the authored albedo of the call Lambert
// materials. Evaluate the smooth, skinned lights on vertices; textures, alpha
// test, output curve and the signed light on two-sided cards stay per pixel.
export function createPortraitLight(ambient,directional,rim){
 const keyDir=new Vector3(),key=new Color(),fill=new Color(),rimDir=new Vector3(),edge=new Color();
 function update(rim){
   keyDir.copy(directional.position).sub(directional.target?.position??new Vector3()).normalize();
   key.copy(directional.color).multiplyScalar(directional.intensity/Math.PI);
   fill.copy(ambient.color).multiplyScalar(ambient.intensity/Math.PI);
   rimDir.fromArray(rim.direction).normalize();
   edge.set(rim.color).multiplyScalar(rim.intensity/Math.PI);
 }
 update(rim);
 return {keyDir,key,fill,rimDir,edge,update};
}

const skinLight=`
      // One shared texture read; RG supplies tangent perturbation, and A
      // supplies a linear roughness lobe for the T-zone and vermilion.
      vec4 detail=texture2D(portraitDetail,vMapUv);
      vec3 p=dFdx(-vViewPosition), q=dFdy(-vViewPosition);
      vec2 s=dFdx(vMapUv), t=dFdy(vMapUv);
      vec3 qn=cross(q,normal), np=cross(normal,p);
      vec3 T=qn*s.x+np*t.x, B=qn*s.y+np*t.y;
      float tangentScale=inversesqrt(max(1.e-12,max(dot(T,T),dot(B,B))));
      vec2 pores=(detail.rg-.5)*1.70*tangentScale;
      vec3 microNormal=normalize(normal+T*pores.x+B*pores.y);
      vec3 lightVS=normalize(mat3(viewMatrix)*portraitKeyDirection);
      float microFacing=max(0.0,dot(microNormal,lightVS));
      float wrapped=max(0.0,dot(microNormal,lightVS)+.27);
      outgoingLight+=diffuseColor.rgb*(vec3(.034,.012,.006)*(1.0-front)*wrapped
        +portraitKey*(microFacing-front)*.19);
      float highlight=max(0.0,dot(microNormal,normalize(lightVS+normalize(vViewPosition))));
      highlight*=highlight; highlight*=highlight; highlight*=highlight; highlight*=highlight;
      float gloss=mix(highlight*highlight*highlight,highlight,detail.a*.42);
      outgoingLight+=portraitKey*gloss*mix(.098,.020,detail.a)*microFacing;`;
const corneaLight=`
      vec3 viewRay=normalize(vViewPosition);
      vec3 lightRay=normalize(mat3(viewMatrix)*portraitKeyDirection);
      float lobe=max(0.0,dot(normal,normalize(viewRay+lightRay)));
      lobe*=lobe;lobe*=lobe;lobe*=lobe;lobe*=lobe;lobe*=lobe;
      lobe=lobe*lobe*lobe*lobe*max(0.0,dot(normal,lightRay));
      float fresnel=1.0-max(0.0,dot(normal,viewRay));
      outgoingLight=portraitKey*(.85+.9*lobe)+portraitRim*fresnel*.066;
      diffuseColor.a*=min(.78,.005+.31*lobe+.032*fresnel*fresnel);`;

export function lightPortraitMaterial(material,{keyDir,key,fill,rimDir,edge},{surface,detail}={}) {
 const mode=surface==='cornea'?'cornea':detail&&material.map?'skin':'diffuse';
 material.onBeforeCompile=shader=>{
   shader.uniforms.portraitKeyDirection={value:keyDir};
   shader.uniforms.portraitKey={value:key};
   shader.uniforms.portraitFill={value:fill};
   shader.uniforms.portraitRimDirection={value:rimDir};
   shader.uniforms.portraitRim={value:edge};
   if(mode==='skin')shader.uniforms.portraitDetail={value:detail};
   shader.vertexShader=shader.vertexShader
    .replace('varying vec3 vViewPosition;',`varying vec3 vViewPosition;
      uniform vec3 portraitKeyDirection;
      uniform vec3 portraitRimDirection;
      varying vec2 portraitAngle;`)
    .replace('#include <normal_vertex>',`#include <normal_vertex>
      vec3 portraitNormal=normalize(transformedNormal);
      portraitAngle=vec2(dot(portraitNormal,normalize(mat3(viewMatrix)*portraitKeyDirection)),
        dot(portraitNormal,normalize(mat3(viewMatrix)*portraitRimDirection)));`);
   shader.fragmentShader=shader.fragmentShader
    .replace('uniform float opacity;',`uniform float opacity;
      uniform vec3 portraitKey,portraitFill,portraitKeyDirection;
      ${mode==='skin'?'uniform sampler2D portraitDetail;':''}
      uniform vec3 portraitRim;
      varying vec2 portraitAngle;`)
    .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
      `float front=max(0.0,gl_FrontFacing?portraitAngle.x:-portraitAngle.x);
      float edge=max(0.0,gl_FrontFacing?portraitAngle.y:-portraitAngle.y);
      vec3 outgoingLight=diffuseColor.rgb*(portraitFill+portraitKey*front+portraitRim*edge)+totalEmissiveRadiance;
      ${mode==='skin'?skinLight:mode==='cornea'?corneaLight:''}`);
 };
 material.customProgramCacheKey=()=> 'portrait-vertex-room-light-v2:'+mode;
 return material;
}
