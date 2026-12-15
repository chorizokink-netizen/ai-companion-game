import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';

// Keep the existing desktop ceiling. On touch screens reduce fill cost only
// after sustained slow rendering. Never go below one pixel per CSS pixel.
export const pixelTiers=[1.25,1.12,1];
export function MobileFrameBudget({enabled, ready, onTier}) {
  const sample=useRef({elapsed:0,frames:0,slow:0,quick:0,tier:0});
  useFrame((_,delta)=>{
    const s=sample.current;
    if(!enabled||!ready||document.visibilityState==='hidden'||delta<=0||delta>1){
      s.elapsed=0;s.frames=0;s.slow=0;s.quick=0;
      return;
    }
    s.elapsed+=delta;s.frames++;
    if(s.elapsed<1.6)return;
    const fps=s.frames/s.elapsed;
    s.elapsed=0;s.frames=0;
    s.slow=fps<30?s.slow+1:0;
    s.quick=fps>49?s.quick+1:0;
    if(s.slow>=2&&s.tier<pixelTiers.length-1){
      onTier(pixelTiers[++s.tier]);s.slow=0;s.quick=0;
    }else if(s.quick>=6&&s.tier>0){
      onTier(pixelTiers[--s.tier]);s.slow=0;s.quick=0;
    }
  });
  return null;
}
