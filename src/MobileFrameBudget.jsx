import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';

// Native-scale pixels are preferred; reserve sub-native resolution for sustained
// strain. The canvas keeps multisample antialiasing and the baked room shadows.
export const pixelTiers=[1.25,1.12,1,.90,.80,.72,.68,.64,.60,.54,.50];
export function MobileFrameBudget({enabled, ready, onTier}) {
  const sample=useRef({elapsed:0,frames:0,slow:0,quick:0,tier:0});
  useFrame((_,delta)=>{
    const s=sample.current;
    if(!enabled||!ready||document.visibilityState==='hidden'||delta<=0||delta>1){
      s.elapsed=0;s.frames=0;s.slow=0;s.quick=0;
      return;
    }
    s.elapsed+=delta;s.frames++;
    if(s.elapsed<.65)return;
    const fps=s.frames/s.elapsed;
    s.elapsed=0;s.frames=0;
    // Go below 0.64 only if the previous tier really misses the 30-FPS
    // floor. Don't pay that quality cost just to get a little headroom.
    const lastResort=pixelTiers[s.tier]<=.68;
    s.slow=fps<(lastResort?30:34)?s.slow+1:0;
    s.quick=fps>49?s.quick+1:0;
    if(s.slow>=(fps<26?1:2)&&s.tier<pixelTiers.length-1){
      s.tier=Math.min(pixelTiers.length-1,s.tier+(fps<25&&!lastResort?2:1));
      onTier(pixelTiers[s.tier]);s.slow=0;s.quick=0;
    }else if(s.quick>=15&&s.tier>0){
      onTier(pixelTiers[--s.tier]);s.slow=0;s.quick=0;
    }
  });
  return null;
}
