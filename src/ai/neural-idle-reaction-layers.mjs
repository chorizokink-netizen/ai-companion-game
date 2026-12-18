import {makeIdleCompositor} from "./neural-idle-compositor.mjs";

// The outgoing canvas stays frozen while the decoded reaction video is
// composited over it. Avoid uploading/copying a video texture at the reply
// boundary: doing so pulled the WPE WebKit/GPU fence into the critical path.
export function makeIdleReactionLayers(canvas,reaction,anchors,nightImage,make=makeIdleCompositor,{speechCanvas,speechVideo}={}) {
 const renderer=make(canvas,anchors,nightImage);
 if(!renderer) return null;
 const speechRenderer=speechCanvas&&make(speechCanvas,anchors,nightImage);
 let speaking=false;
 const show=amount=>{
  const value=String(amount);
  if(reaction.style.opacity!==value) reaction.style.opacity=value;
 };
 show(0);
 return {
  holdOutgoing(){return true;},
  draw(video,m,night=0,mix=1){
   if(video===reaction){
    if(reaction.readyState<2||!reaction.videoWidth) return false;
    show(mix);return true;
   }
   const speech=video===speechVideo&&speechRenderer;
   if(!(speech||renderer).draw(video,m,night)) return false;
   if(speech&&speechCanvas&&!speaking){
    speaking=true;speechCanvas.style.transition="none";speechCanvas.style.opacity="1";
   }else if(!speech&&speaking){
    speaking=false;speechCanvas.style.transition="opacity 55ms linear";speechCanvas.style.opacity="0";
   }
   show(0);return true;
  },
  close(){show(0);renderer.close();speechRenderer?.close();}
 };
}
