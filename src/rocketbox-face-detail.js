import {Color,Vector3} from 'three';

const fallbackDirection=new Vector3(-.25,.62,.75).normalize();
const fallbackColor=new Color(0xeaf4ff);

/**
 * Rocketbox packs skin, skin under the chin, follicles, eyes and inner mouth
 * together. These UV landmarks were checked on the actual Blender-imported
 * Mira/Marko meshes. Keep the edits local to the anatomical regions instead of
 * globally changing the head's PBR material or touching its GLB/face rig.
 *
 * keyDirection/keyColor may reference the vectors from createPortraitLight;
 * daylight is an optional shared uniform {value: 1 for day, 0 for evening}.
 */
export function refineRocketboxFaceDetail(mesh,{gender,keyDirection=fallbackDirection,keyColor=fallbackColor,daylight={value:1}}={}){
 const material=mesh?.material;
 if(!mesh?.isMesh||material?.name!=='Rocketbox_Head'||!material.isMeshStandardMaterial||!material.map)return false;
 const previous=material.onBeforeCompile;
 const cacheKey=material.customProgramCacheKey.call(material);
 material.onBeforeCompile=function(shader,renderer){
   previous.call(this,shader,renderer);
   shader.uniforms.rbFaceKeyDirection={value:keyDirection};
   shader.uniforms.rbFaceKeyColor={value:keyColor};
   shader.uniforms.rbFaceDaylight=daylight;
   shader.uniforms.rbFaceMale={value:gender==='male'?1:0};
   shader.fragmentShader=shader.fragmentShader
    .replace('uniform float opacity;',`uniform float opacity;
      uniform vec3 rbFaceKeyDirection,rbFaceKeyColor;
      uniform float rbFaceDaylight,rbFaceMale;
      float rbFaceOval(vec2 p,vec2 c,vec2 radius){
        vec2 d=(p-c)/radius;
        return 1.0-smoothstep(.04,1.0,dot(d,d));
      }
      float rbFacePores(vec2 uv){
        vec2 grid=uv*vec2(358.0,427.0);
        // Keep tiny pore variation from sparkling at the normal mobile backing ratio.
        vec2 fw=fwidth(grid);
        float poreFade=1.0-smoothstep(.22,.82,max(fw.x,fw.y));
        vec2 cell=floor(grid);
        float grain=fract(52.9829189*fract(dot(cell,vec2(.06711056,.00583715))));
        vec2 offset=vec2(grain,fract(grain*17.919))*.35-.175;
        vec2 q=fract(grid)-.5-offset;
        return (1.0-smoothstep(.007,.065,dot(q,q)))*(.3+.7*grain)*poreFade;
      }`)
    .replace('#include <color_fragment>',`#include <color_fragment>
      vec2 rbUV=vMapUv;
      // Eye bones bind only the separate eye islands here. Never brighten the
      // eye socket, skin, teeth or mouth when a blink exposes this atlas.
      float rbEye=step(.204,rbUV.x)*(1.0-step(.322,rbUV.x))*step(.872,rbUV.y);
      vec3 rbAlbedo=diffuseColor.rgb;
      float rbY=dot(rbAlbedo,vec3(.2126,.7152,.0722));
      float rbCentral=rbFaceOval(rbUV,vec2(.5,.356),vec2(.30,.37));
      float rbEars=rbFaceOval(vec2(abs(rbUV.x-.5),rbUV.y),vec2(.255,.346),vec2(.040,.075));
      // Leave the dark hair painted into the head atlas and mouth untouched.
      float rbSkin=clamp(rbCentral+rbEars,0.0,1.0)*
        smoothstep(.10,.24,rbY)*smoothstep(.030,.070,rbAlbedo.r-rbAlbedo.b)*(1.0-rbEye);
      vec2 rbSymUv=vec2(abs(rbUV.x-.5),rbUV.y);
      float rbCheek=rbFaceOval(rbSymUv,vec2(.101,.354),vec2(.085,.071));
      float rbBlush=(rbCheek*.24+rbEars*.29)*rbSkin;
      diffuseColor.rgb*=mix(vec3(1.0),vec3(1.042,.907,.912),rbBlush);
      diffuseColor.rgb*=1.0-.019*rbSkin*rbFacePores(rbUV);
      // The collar is a separate material. Fade out above it rather than
      // painting any change into the shoulders/clothes or creating a hard strip.
      float rbNeck=rbFaceOval(rbUV,vec2(.5,mix(.536,.548,rbFaceMale)),vec2(.214,.121))*rbSkin;
      diffuseColor.rgb*=mix(vec3(1.0),vec3(.883,.850,.833),rbNeck);
      // Keep the original iris pigmentation. Tint only the sclera and retain
      // a soft upper-lid penumbra; the model's real eyelids still occlude it.
      float rbIrisDistance=length((rbUV-vec2(.2635,.9335))*vec2(1.0,1.01));
      float rbSclera=rbEye*smoothstep(.0145,.0255,rbIrisDistance)*smoothstep(.075,.26,rbY);
      float rbUpperLid=1.0-smoothstep(.898,.943,rbUV.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,
        min(diffuseColor.rgb,vec3(.80,.76,.76))*vec3(.955,.913,.907),
        rbSclera);
      diffuseColor.rgb*=1.0-.12*rbEye*rbUpperLid;`)
    .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.80,rbSkin*.89);
      roughnessFactor=mix(roughnessFactor,.36,rbEye);`)
    .replace('vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;',`
      vec3 rbKeyDirection=normalize(mat3(viewMatrix)*rbFaceKeyDirection);
      // Subtle warm diffuse wrap at the light terminator (not a glossy coat).
      float rbNdotL=dot(nonPerturbedNormal,rbKeyDirection);
      float rbWrap=clamp((rbNdotL+.30)/1.30,0.0,1.0)-max(rbNdotL,0.0);
      totalDiffuse+=diffuseColor.rgb*rbSkin*rbWrap*vec3(.125,.059,.044);
      totalSpecular*=1.0-.38*rbSkin;
      vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
      if(rbEye>.5){
        // Reflect the room key in the cornea's geometric surface. The daylight
        // key has an oblong window footprint; the lamp is compact and round.
        vec3 rbEyeView=normalize(vViewPosition);
        vec3 rbCap=reflect(-rbEyeView,nonPerturbedNormal);
        vec3 rbSide=normalize(cross(vec3(0.0,1.0,0.0),rbKeyDirection));
        vec3 rbUp=cross(rbKeyDirection,rbSide);
        vec2 rbDelta=vec2(dot(rbCap,rbSide),dot(rbCap,rbUp));
        vec2 rbSize=mix(vec2(.095,.111),vec2(.147,.206),rbFaceDaylight);
        vec2 rbPatch=abs(rbDelta/rbSize);
        float rbLamp=1.0-smoothstep(.17,1.0,dot(rbPatch,rbPatch));
        float rbWindow=1.0-smoothstep(.40,1.1,max(rbPatch.x,rbPatch.y));
        float rbFacing=smoothstep(.58,.90,dot(rbCap,rbKeyDirection));
        vec3 rbReflect=normalize(max(rbFaceKeyColor,vec3(.0001)));
        outgoingLight+=rbReflect*rbFacing*mix(rbLamp,rbWindow,rbFaceDaylight)*(.21-.055*rbUpperLid);
      }`);
 };
 material.customProgramCacheKey=()=>cacheKey+'|rocketbox-face-detail-v1';
 material.needsUpdate=true;
 return true;
}
