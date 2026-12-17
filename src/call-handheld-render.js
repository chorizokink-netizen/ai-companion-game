import {LinearSRGBColorSpace,Quaternion,Scene,Vector2,Vector3,WebGLRenderTarget} from 'three';

/**
 * Room plate is a real world-space render through the same lens, not a crop
 * of the old WebP. The low-resolution, soft-focus RGB pass is cached between
 * camera samples, so the face/eyes do not pay for moving room triangles on
 * each portrait band or every video frame.
 */
export function createHandheldRoomStage(renderer,portrait){
 const scene=new Scene(),size=new Vector2(),otherSize=new Vector2();
 const previous=new Vector3(Infinity,Infinity,Infinity),lastRotation=new Quaternion();
 const buffer=new WebGLRenderTarget(1,1,{depthBuffer:true,stencilBuffer:false,
   generateMipmaps:false,colorSpace:LinearSRGBColorSpace});
 let wall=null,last=-Infinity,fov=0,stillBuffer=null;
 const useBand=camera=>{
   if(portrait.background!==buffer.texture)return;
   const band=camera.view;
   if(band?.enabled){
     const x=band.width/band.fullWidth,y=band.height/band.fullHeight;
     buffer.texture.repeat.set(x,y);
     buffer.texture.offset.set(band.offsetX/band.fullWidth,1-band.offsetY/band.fullHeight-y);
   }else{
     buffer.texture.repeat.set(1,1);buffer.texture.offset.set(0,0);
   }
 };
 return {
   attach(room){
     wall=room;scene.add(room);
     room.updateMatrixWorld(true);
     scene.matrixWorldAutoUpdate=false;
     last=-Infinity;
   },
   clear(){
     wall?.removeFromParent();wall=null;
     if(portrait.background===buffer.texture)portrait.background=null;
   },
   sample(camera,now,live){
     if(!wall)return;
     renderer.getSize(size);
     const scale=.52;
     otherSize.set(Math.max(28,Math.round(size.x*scale)),Math.max(28,Math.round(size.y*scale)));
     const resized=otherSize.x!==buffer.width||otherSize.y!==buffer.height;
     if(resized)buffer.setSize(otherSize.x,otherSize.y);
     const moved=previous.distanceToSquared(camera.position)>.000007||1-Math.abs(lastRotation.dot(camera.quaternion))>.000005||fov!==camera.fov;
     if(resized||last===-Infinity||(moved&&now-last>=(live?1000/28:1000/18))){
       const from=renderer.getRenderTarget();
       try{
         renderer.setRenderTarget(buffer);
         renderer.render(scene,camera);
         previous.copy(camera.position);lastRotation.copy(camera.quaternion);fov=camera.fov;last=now;
       }finally{renderer.setRenderTarget(from);}
     }
     portrait.background=buffer.texture;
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
   dispose(){this.clear();buffer.dispose();stillBuffer?.dispose();},
 };
}
