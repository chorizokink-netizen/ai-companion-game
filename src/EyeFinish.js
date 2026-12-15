/**
 * MakeHuman's CC0 eye atlas already has radial iris fibers and capillaries.
 * Keep that detail and the original skinned eyes; adjust only their optical finish.
 */
export function finishEyeMaterial(source,male) {
  const mat=source.clone()
  mat.roughness=.47
  mat.metalness=0
  mat.specularIntensity=.36
  mat.envMapIntensity=.36
  mat.clearcoat=.32
  mat.clearcoatRoughness=.19
  mat.customProgramCacheKey=()=> 'companion-eye-finish-v5-'+(male?'umber':'sage')
  mat.onBeforeCompile=shader=>{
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
            (1.0 + .17*(1.0-smoothstep(.103,.234,ocularRadius)));
          vec4 ocularTexel = texture2D(map,ocularUv);
          float ocularAA = clamp(fwidth(ocularRadius)*.4,.002,.013);
          ocularIris = 1.0-smoothstep(.103-ocularAA,.109+ocularAA,ocularRadius);

          // Restrained iris chroma leaves the iris texture's radial variation intact.
          float ocularLuma = dot(ocularTexel.rgb, vec3(.2126,.7152,.0722));
          vec3 ocularTone = ocularLuma*${male?'vec3(1.20,.95,.76)':'vec3(.85,1.02,.94)'};
          vec3 ocularPigment = mix(ocularTone,ocularTexel.rgb,${male?'.38':'.28'});
          // Gently lift the iris body without turning the dark pupil grey.
          ocularPigment *= .96 + .20*smoothstep(.032,.070,ocularRadius);

          // Warm capillaries are in the source map; accent red locally, not the
          // whole eye white. Diffuse capillary tint stays outside the limbus.
          vec3 ocularSclera = ocularTexel.rgb*vec3(1.09,1.10,1.12);
          float ocularVein = smoothstep(.032,.086,ocularTexel.r-ocularTexel.g);
          ocularSclera *= mix(vec3(1.0),vec3(1.03,.86,.86),ocularVein*.77);
          ocularShade = .63 + .37*smoothstep(-.123,.042,ocularDelta.y - .16*abs(ocularDelta.x));
          diffuseColor *= vec4(mix(ocularSclera,ocularPigment,ocularIris)*ocularShade,ocularTexel.a);
        #endif
      `)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor,.30,ocularIris);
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
          float ocularWet = max(.26*ocularCatchlight,.32*ocularArea);
          outgoingLight += vec3(1.0,.95,.86)*ocularWet*ocularIris*ocularShade;
        #endif
        #include <opaque_fragment>
      `)
  }
  return mat
}
