import {Color,Vector3} from 'three';

// Diffuse front key and room rim on the authored albedo of the call Lambert
// materials. Evaluate the smooth, skinned lights on vertices; textures, alpha
// test, output curve and the signed light on two-sided cards stay per pixel.
export function lightPortraitMaterial(material,ambient,directional,rim) {
 const keyDir=directional.position.clone().sub(directional.target?.position??new Vector3()).normalize();
 const key=directional.color.clone().multiplyScalar(directional.intensity/Math.PI);
 const fill=ambient.color.clone().multiplyScalar(ambient.intensity/Math.PI);
 const rimDir=new Vector3().fromArray(rim.direction).normalize();
 const edge=new Color(rim.color).multiplyScalar(rim.intensity/Math.PI);
 material.onBeforeCompile=shader=>{
   shader.uniforms.portraitKeyDirection={value:keyDir};
   shader.uniforms.portraitKey={value:key};
   shader.uniforms.portraitFill={value:fill};
   shader.uniforms.portraitRimDirection={value:rimDir};
   shader.uniforms.portraitRim={value:edge};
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
      uniform vec3 portraitKey,portraitFill;
      uniform vec3 portraitRim;
      varying vec2 portraitAngle;`)
    .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
      'vec3 outgoingLight = diffuseColor.rgb * (portraitFill + portraitKey * max(0.0, gl_FrontFacing ? portraitAngle.x : -portraitAngle.x) + portraitRim * max(0.0, gl_FrontFacing ? portraitAngle.y : -portraitAngle.y)) + totalEmissiveRadiance;');
 };
 material.customProgramCacheKey=()=> 'portrait-vertex-room-light-v1';
 return material;
}
