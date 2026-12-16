import {Vector3} from 'three';

// Same single-key diffuse irradiance and authored albedo as the call Lambert
// materials. Evaluate the smooth, skinned key on vertices; textures, alpha
// test, output curve and the signed light on two-sided cards stay per pixel.
export function lightPortraitMaterial(material,ambient,directional) {
 const keyDir=directional.position.clone().sub(directional.target?.position??new Vector3()).normalize();
 const key=directional.color.clone().multiplyScalar(directional.intensity/Math.PI);
 const fill=ambient.color.clone().multiplyScalar(ambient.intensity/Math.PI);
 material.onBeforeCompile=shader=>{
   shader.uniforms.portraitKeyDirection={value:keyDir};
   shader.uniforms.portraitKey={value:key};
   shader.uniforms.portraitFill={value:fill};
   shader.vertexShader=shader.vertexShader
    .replace('varying vec3 vViewPosition;',`varying vec3 vViewPosition;
      uniform vec3 portraitKeyDirection;
      varying float portraitAngle;`)
    .replace('#include <normal_vertex>',`#include <normal_vertex>
      portraitAngle=dot(normalize(transformedNormal),normalize(mat3(viewMatrix)*portraitKeyDirection));`);
   shader.fragmentShader=shader.fragmentShader
    .replace('uniform float opacity;',`uniform float opacity;
      uniform vec3 portraitKey,portraitFill;
      varying float portraitAngle;`)
    .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
      'vec3 outgoingLight = diffuseColor.rgb * (portraitFill + portraitKey * max(0.0, gl_FrontFacing ? portraitAngle : -portraitAngle)) + totalEmissiveRadiance;');
 };
 material.customProgramCacheKey=()=> 'portrait-vertex-key-v1';
 return material;
}
