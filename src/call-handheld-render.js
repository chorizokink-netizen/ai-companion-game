import {BufferGeometry,Float32BufferAttribute,LinearSRGBColorSpace,Mesh,NoBlending,OrthographicCamera,Quaternion,Scene,ShaderMaterial,Vector2,Vector3,WebGLRenderTarget} from 'three';

/**
 * Room plate is a real world-space render through the same lens, not a crop
 * of the old WebP. The low-resolution, soft-focus RGB pass is cached between
 * camera samples, so the face/eyes do not pay for moving room triangles on
 * each portrait band or every video frame.
 */
export function createHandheldRoomStage(renderer,portrait,{compact=false}={}){
 const scene=new Scene(),size=new Vector2(),otherSize=new Vector2();
 const previous=new Vector3(Infinity,Infinity,Infinity),lastRotation=new Quaternion();
 const buffer=new WebGLRenderTarget(1,1,{depthBuffer:true,stencilBuffer:false,
   generateMipmaps:false,colorSpace:LinearSRGBColorSpace});
 const focus=new WebGLRenderTarget(1,1,{depthBuffer:false,stencilBuffer:false,
   generateMipmaps:false,colorSpace:LinearSRGBColorSpace});
 // Rack focus onto the caller. Run the tent only when the cached room plate
 // refreshes, never on a skinned portrait band or for the separate selfie.
 const lens=new ShaderMaterial({depthTest:false,depthWrite:false,toneMapped:false,blending:NoBlending,
   uniforms:{plate:{value:buffer.texture},stepSize:{value:new Vector2()},evening:{value:0}},
   vertexShader:`varying vec2 uvPlate;void main(){uvPlate=uv;gl_Position=vec4(position.xy,0.,1.);}`,
   fragmentShader:`uniform sampler2D plate;uniform vec2 stepSize;uniform float evening;
    varying vec2 uvPlate;
    void main(){
      vec2 s=stepSize,p=uvPlate;
      vec3 c=texture2D(plate,p).rgb*.25;
      c+=(texture2D(plate,p+vec2(s.x,0.)).rgb+texture2D(plate,p-vec2(s.x,0.)).rgb+
          texture2D(plate,p+vec2(0.,s.y)).rgb+texture2D(plate,p-vec2(0.,s.y)).rgb)*.125;
      c+=(texture2D(plate,p+s).rgb+texture2D(plate,p-s).rgb+
          texture2D(plate,p+vec2(s.x,-s.y)).rgb+texture2D(plate,p+vec2(-s.x,s.y)).rgb)*.0625;
      gl_FragColor=vec4(c*mix(vec3(1.),vec3(1.06,1.005,.92),evening),1.);
    }`});
 const triangle=new BufferGeometry();
 triangle.setAttribute('position',new Float32BufferAttribute([-1,3,0,-1,-1,0,3,-1,0],3));
 triangle.setAttribute('uv',new Float32BufferAttribute([0,2,0,0,2,0],2));
 const quad=new Mesh(triangle,lens),ortho=new OrthographicCamera(-1,1,1,-1,0,1);
 quad.frustumCulled=false;
 let wall=null,last=-Infinity,fov=0,stillBuffer=null;
 const useBand=camera=>{
   if(portrait.background!==focus.texture)return;
   const band=camera.view;
   if(band?.enabled){
     const x=band.width/band.fullWidth,y=band.height/band.fullHeight;
     focus.texture.repeat.set(x,y);
     focus.texture.offset.set(band.offsetX/band.fullWidth,1-band.offsetY/band.fullHeight-y);
   }else{
     focus.texture.repeat.set(1,1);focus.texture.offset.set(0,0);
   }
 };
 return {
   attach(room,variant){
     lens.uniforms.evening.value=variant==='evening'?1:0;
     wall=room;scene.add(room);
     room.updateMatrixWorld(true);
     scene.matrixWorldAutoUpdate=false;
     last=-Infinity;
   },
   clear(){
     wall?.removeFromParent();wall=null;
     if(portrait.background===focus.texture)portrait.background=null;
   },
   sample(camera,now,live){
     if(!wall)return;
     renderer.getSize(size);
     // Keep useful details (mug handles, leaves and shelf edges) at a
     // mobile-safe sub-native resolution; refresh cadence is unchanged.
     const scale=compact?.46:.58;
     otherSize.set(Math.max(28,Math.round(size.x*scale)),Math.max(28,Math.round(size.y*scale)));
     const resized=otherSize.x!==buffer.width||otherSize.y!==buffer.height;
     if(resized){
       buffer.setSize(otherSize.x,otherSize.y);focus.setSize(otherSize.x,otherSize.y);
       lens.uniforms.stepSize.value.set(0.55/otherSize.x,0.55/otherSize.y);
     }
     // Subpixel drift while listening won't move the soft plate visibly.
     // Keep the original tracking during intentional pans and room tours.
     const moved=previous.distanceToSquared(camera.position)>(live?.000007:compact?.0016:.000045)||
       1-Math.abs(lastRotation.dot(camera.quaternion))>(live?.000005:compact?.00015:.000025)||
       Math.abs(fov-camera.fov)>(!live&&compact?.35:.000001);
     if(resized||last===-Infinity||(moved&&now-last>=(live?1000/(compact?20:28):1000/(compact?6:12)))){
       const from=renderer.getRenderTarget();
       try{
         renderer.setRenderTarget(buffer);
         renderer.render(scene,camera);
         renderer.setRenderTarget(focus);renderer.render(quad,ortho);
         previous.copy(camera.position);lastRotation.copy(camera.quaternion);fov=camera.fov;last=now;
       }finally{renderer.setRenderTarget(from);}
     }
     portrait.background=focus.texture;
   },
   // The front-camera still gets actual parallax, without altering the cached
   // plate used by the live room, or its motion cadence.
   withStill(camera,draw){
     if(!wall)return draw();
     renderer.getSize(size);
     const w=Math.max(28,Math.round(size.x*.72)),h=Math.max(28,Math.round(size.y*.72));
     stillBuffer??=new WebGLRenderTarget(w,h,{depthBuffer:true,stencilBuffer:false,
       generateMipmaps:false,colorSpace:LinearSRGBColorSpace});
     if(stillBuffer.width!==w||stillBuffer.height!==h)stillBuffer.setSize(w,h);
     const previous=portrait.background,from=renderer.getRenderTarget();
     try{
       renderer.setRenderTarget(stillBuffer);
       try{renderer.render(scene,camera)}finally{renderer.setRenderTarget(from)}
       portrait.background=stillBuffer.texture;
       return draw();
     }finally{portrait.background=previous}
   },
   useBand,
   dispose(){this.clear();buffer.dispose();focus.dispose();lens.dispose();triangle.dispose();stillBuffer?.dispose();},
 };
}
