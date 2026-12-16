import {Vector3} from 'three'

/** One shared skinned mesh contains both eyeballs. Its fitted geometry gives
 * the two actual socket pivots; tiny rotations retain the lid fit. */
export function eyePivots(geometry) {
  const pos=geometry.getAttribute('position')
  const min=[new Vector3(Infinity,Infinity,Infinity),new Vector3(Infinity,Infinity,Infinity)]
  const max=[new Vector3(-Infinity,-Infinity,-Infinity),new Vector3(-Infinity,-Infinity,-Infinity)]
  const point=new Vector3()
  for(let i=0;i<pos.count;i++){
    point.fromBufferAttribute(pos,i)
    const side=point.x<0?0:1
    min[side].min(point);max[side].max(point)
  }
  return min.map((v,i)=>v.add(max[i]).multiplyScalar(.5))
}

/**
 * MakeHuman's CC0 eye atlas already has radial iris fibers and capillaries.
 * Keep that detail and the original skinned eyes; adjust only their optical finish.
 */
export function finishEyeMaterial(source,male,gaze,pivots,call=false) {
  const mat=source.clone()
  mat.roughness=call?.56:.47
  mat.metalness=0
  mat.specularIntensity=call?.24:.36
  mat.envMapIntensity=.36
  mat.clearcoat=call?.20:.32
  mat.clearcoatRoughness=.19
  mat.customProgramCacheKey=()=> 'companion-eye-finish-v7-'+(male?'umber':'sage')+(gaze?'-gaze':'')+(call?'-call-v25':'')
  mat.onBeforeCompile=shader=>{
    if(gaze&&pivots?.every(p=>Number.isFinite(p.x))){
      shader.uniforms.companionGaze=gaze
      shader.uniforms.companionEyeLeft={value:pivots[0]}
      shader.uniforms.companionEyeRight={value:pivots[1]}
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>',`#include <common>
          uniform vec2 companionGaze;
          uniform vec3 companionEyeLeft, companionEyeRight;
          vec3 eyeTurn(vec3 p) {
            vec2 s=sin(companionGaze),c=cos(companionGaze);
            vec3 q=vec3(c.x*p.x + s.x*p.z, p.y, c.x*p.z - s.x*p.x);
            return vec3(q.x,c.y*q.y - s.y*q.z,c.y*q.z + s.y*q.y);
          }`)
        .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
          objectNormal=eyeTurn(objectNormal);
          #ifdef USE_TANGENT
            objectTangent=eyeTurn(objectTangent);
          #endif`)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          vec3 eyeSocket=position.x<0. ? companionEyeLeft : companionEyeRight;
          transformed=eyeSocket+eyeTurn(position-eyeSocket);`)
    }
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <map_fragment>',`
        float ocularIris = 0.0;
        float ocularShade = 1.0;
        #ifdef USE_MAP
          // The two eye islands share one atlas, with image-space v increasing down.
          vec2 ocularCenter = vMapUv.y < .497 ? vec2(.706,.296) : vec2(.291,.701);
          vec2 ocularDelta = vMapUv - ocularCenter;
          float ocularRadius = length(ocularDelta);
          vec2 ocularUv = ocularCenter + ocularDelta*
            (1.0 + ${call&&male?'.085':'.17'}*(1.0-smoothstep(.103,.234,ocularRadius)));
          vec4 ocularTexel = texture2D(map,ocularUv);
          float ocularAA = clamp(fwidth(ocularRadius)*.4,.002,.013);
          ocularIris = 1.0-smoothstep(${call&&male?'.108':'.103'}-ocularAA,${call&&male?'.116':'.109'}+ocularAA,ocularRadius);

          // Restrained iris chroma leaves the iris texture's radial variation intact.
          float ocularLuma = dot(ocularTexel.rgb, vec3(.2126,.7152,.0722));
          vec3 ocularTone = ocularLuma*${male?'vec3(1.20,.95,.76)':'vec3(.85,1.02,.94)'};
          vec3 ocularPigment = mix(ocularTone,ocularTexel.rgb,${male?'.38':'.28'});
          // Gently lift the iris body without turning the dark pupil grey.
          ocularPigment *= .96 + .20*smoothstep(.032,.070,ocularRadius);

          // Warm capillaries are in the source map; accent red locally, not the
          // whole eye white. Diffuse capillary tint stays outside the limbus.
          vec3 ocularSclera = ocularTexel.rgb*${call?'vec3(1.00,1.01,1.03)':'vec3(1.09,1.10,1.12)'};
          float ocularVein = smoothstep(.032,.086,ocularTexel.r-ocularTexel.g);
          ocularSclera *= mix(vec3(1.0),vec3(1.03,.86,.86),ocularVein*.77);
          ocularShade = ${call?'.72 + .28':'.63 + .37'}*smoothstep(-.123,.042,ocularDelta.y - .16*abs(ocularDelta.x));
          diffuseColor *= vec4(mix(ocularSclera,ocularPigment,ocularIris)*ocularShade,ocularTexel.a);
        #endif
      `)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor,${call?'.36':'.30'},ocularIris);
      `)
      .replace('#include <lights_physical_fragment>',`
        #include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          // A narrow tear-film response over the cornea, never a glossy
          // uniform coating over the entire white of the eye.
          material.clearcoat *= mix(.10,1.0,ocularIris)*ocularShade;
        #endif
      `)
      .replace('#include <opaque_fragment>',`
        #ifdef USE_MAP
          vec3 ocularView = normalize(vViewPosition);
          vec3 ocularKey = normalize(mat3(viewMatrix)*vec3(-.25,.28,1.0));
          vec3 ocularHalf = normalize(ocularKey + ocularView);
          float ocularCatchlight = pow(max(dot(normal,ocularHalf),0.0),116.0);
          // The room's broad key needs a small area-light proxy on tiny
          // eyeballs. Move its center a little under off-axis viewing.
          vec2 ocularWindow = ocularDelta -
            (vec2(-.031,${male?'-.020':'-.037'}) + vec2(ocularView.x,-ocularView.y)*.038);
          float ocularWindowEdge = length(ocularWindow/vec2(.014,.010));
          float ocularArea = 1.0-smoothstep(.22,1.35,ocularWindowEdge);
          float ocularWet = max(${call?'.16*ocularCatchlight,.30*ocularArea':'.26*ocularCatchlight,.32*ocularArea'});
          outgoingLight += vec3(1.0,.95,.86)*ocularWet*ocularIris*ocularShade;
        #endif
        #include <opaque_fragment>
      `)
  }
  return mat
}
