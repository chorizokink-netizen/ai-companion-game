import {Mesh,NoBlending,OrthographicCamera,PlaneGeometry,Scene,ShaderMaterial,Vector2,WebGLRenderTarget} from 'three';

export const BODY_DPR=1;
export const FACE_DPRS=Object.freeze([1,1.25,1.5,1.75,2]);
export const FOCUS=.63;
const COMPACT_DPRS=Object.freeze([.75,.875,...FACE_DPRS]);
const SE_FALLBACK_PIXELS=320*568,SE_FALLBACK_DPR=1.25;

// Use the 1st-generation SE viewport budget for larger iPhone fallback
// render textures. Do not let a fast emulated SE allocate a larger
// target later in the fallback and erase the memory saved at transition.
export function iphoneFallbackDPR(ratio,width,height){
 const area=width*height,tier=Math.min(ratio,SE_FALLBACK_DPR);
 return area>SE_FALLBACK_PIXELS&&tier>=1?Math.max(1,tier*Math.sqrt(SE_FALLBACK_PIXELS/area)):tier;
}

// The width and height are CSS pixels. Both cameras share the original
// frustum; the cut is horizontal so a full-width swipe never leaves focus.
export function portraitBands(width,height,ratio,split=true) {
 const y=split?Math.floor(height*FOCUS):height;
 return {y,upper:[Math.ceil(width*ratio),Math.ceil(y*ratio)],
   lower:[width,Math.max(1,height-y)],lowerFrac:(height-y)/height};
}

export function compactPortraitViewport(width,height) {
 const short=Math.min(width,height),long=Math.max(width,height);
 return short>0&&short<=320&&long<=620;
}

export function portraitBudget({compact=false}={}) {
 const tiers=compact?COMPACT_DPRS:FACE_DPRS;
 // Compact calls start at crisp CSS density and only allocate a larger
 // split target after sustained headroom, not immediately after first paint.
 let tier=tiers.indexOf(compact?1:1.5),since,last,frames=0,fastWindows=0;
 return {
  get ratio(){return tiers[tier]},
  reset(){since=last=undefined;frames=fastWindows=0},
  frame(now,interruption=false){
   if(interruption||since===undefined||now-last>1000){
    this.reset();since=last=now;return false;
   }
   last=now;frames++;
   if(now-since<2000)return false;
   const fps=1000*frames/(now-since);
   frames=0;since=now;
   if(fps<(compact?31:28)){
    fastWindows=0;
    if(tier>0){tier--;return true}
   }else if(fps>=55){
    if(++fastWindows>=2&&tier<tiers.length-1){fastWindows=0;tier++;return true}
   }else fastWindows=0;
   return false;
  }
 };
}

function medianOf(entries){
 const s=entries.slice().sort((a,b)=>a-b);
 return s.length?s[Math.floor(s.length/2)]:null;
}

export function createPortraitRender(renderer,camera,options={}){
 const {split=true,aa=true,profile=false,directAtMinimum=false}=options;
 const gl=renderer.getContext();
 const target=()=>new WebGLRenderTarget(1,1,{generateMipmaps:false,stencilBuffer:false});
 const upper=target(),lower=target();
 const uniforms={
  topMap:{value:upper.texture},bodyMap:{value:lower.texture},
  bodyFrac:{value:0},aaStart:{value:0},pixel:{value:new Vector2(1,1)},useAA:{value:aa},
 };
 const material=new ShaderMaterial({
   uniforms, depthTest:false,depthWrite:false,blending:NoBlending,
   vertexShader:`
    varying vec2 uv0;
    void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}
   `,
   fragmentShader:`
    varying vec2 uv0;
    uniform sampler2D topMap,bodyMap;
    uniform float bodyFrac,aaStart;
    uniform vec2 pixel;
    uniform bool useAA;
    float luma(vec4 c){return dot(c.rgb,vec3(.299,.587,.114))+.20*c.a;}
    void main(){
      vec4 c;
      if(uv0.y<bodyFrac){
        c=texture2D(bodyMap,vec2(uv0.x,uv0.y/bodyFrac));
      }else{
        vec2 uv=vec2(uv0.x,(uv0.y-bodyFrac)/(1.-bodyFrac));
        c=texture2D(topMap,uv);
        if(useAA&&uv0.y>=aaStart&&c.a>.0001){
          float nw=luma(texture2D(topMap,uv+vec2(-1.,1.)*pixel));
          float ne=luma(texture2D(topMap,uv+pixel));
          float sw=luma(texture2D(topMap,uv-pixel));
          float se=luma(texture2D(topMap,uv+vec2(1.,-1.)*pixel));
          float m=luma(c),lo=min(m,min(min(nw,ne),min(sw,se))),hi=max(m,max(max(nw,ne),max(sw,se)));
          if(hi-lo>max(.04,hi*.11)){
            vec2 dir=vec2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se));
            float reduce=max((nw+ne+sw+se)*.03125,.0078);
            dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),vec2(-4.),vec2(4.))*pixel;
            c=.5*(texture2D(topMap,uv-dir/6.)+texture2D(topMap,uv+dir/6.));
          }
        }
      }
      if(c.a<=.0001){gl_FragColor=vec4(0.);return;}
      gl_FragColor=vec4(c.rgb/max(c.a,.0001),c.a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb*=gl_FragColor.a;
    }
   `,
 });
 const scene=new Scene(), ortho=new OrthographicCamera(-1,1,1,-1,0,1), plane=new PlaneGeometry(2,2);
 const quad=new Mesh(plane,material);quad.frustumCulled=false;scene.add(quad);
 const size=new Vector2(),samples={avatar:[],body:[],composite:[],total:[]};
 let width=0,height=0,ratio=0,config=null,bandsActive=false;
 const sync=()=>{if(profile)gl.finish()};
 function step(key,action){
  if(!profile){action();return}
  const t=performance.now();action();sync();
  if(samples[key].length<420)samples[key].push(performance.now()-t);
 }
 return {
  draw(draw,avatarScene){
   const t=performance.now();
   renderer.getSize(size);
   const cssWidth=size.x,cssHeight=size.y,deviceRatio=renderer.getPixelRatio();
   if(cssWidth<1||cssHeight<1)return false;
   if(cssWidth!==width||cssHeight!==height||ratio!==deviceRatio){
    width=cssWidth;height=cssHeight;ratio=deviceRatio;
    // When both bands are 1×, draw the model once. FXAA still covers the
    // portrait, while shoulders and background do not pay for a second pass.
    bandsActive=split&&ratio>1;
    config=portraitBands(width,height,ratio,bandsActive);
    upper.setSize(...config.upper);
    if(bandsActive)lower.setSize(...config.lower);
    uniforms.bodyFrac.value=config.lowerFrac;
    uniforms.aaStart.value=split?1-FOCUS:0;
    uniforms.pixel.value.set(1/upper.width,1/upper.height);
   }
   // Slow devices at native CSS resolution benefit most from skipping the
   // full-screen post-process. Keep the model's real materials and scene light.
   if(directAtMinimum&&deviceRatio<=1&&!profile){draw();return true;}
   if(bandsActive)camera.setViewOffset(width,height,0,0,width,config.y);
   renderer.setRenderTarget(upper);
   step('avatar',draw);
   if(bandsActive){
    camera.setViewOffset(width,height,0,config.y,width,height-config.y);
    renderer.setRenderTarget(lower);
    const auto=avatarScene.matrixWorldAutoUpdate;
    avatarScene.matrixWorldAutoUpdate=false;
    try{step('body',draw)}finally{avatarScene.matrixWorldAutoUpdate=auto;camera.clearViewOffset()}
   }
   renderer.setRenderTarget(null);
   step('composite',()=>renderer.render(scene,ortho));
   if(profile&&samples.total.length<420)samples.total.push(performance.now()-t);
   return true;
  },
  get size(){return config?.upper},
  get bands(){return config},
  get profile(){return Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,{n:v.length,median:medianOf(v.slice(8))}]))},
  dispose(){upper.dispose();lower.dispose();plane.dispose();material.dispose()},
 };
}
