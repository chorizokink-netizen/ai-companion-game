// Non-looping, seeded curves on a monotonic session clock. Values are inverse-warp amounts.
const ease = x => x*x*x*(x*(x*6-15)+10);
const unit = x => Math.max(0, Math.min(1,x));
const stream = seed => {
 let state = seed >>> 0 || 1;
 return () => {
  state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
  return (state >>> 0) / 4294967296;
 };
};
export function makeIdleMotion(seed) {
 const br=stream(seed^0x20dfa8f5),ro=stream(seed^0xd24dcc68),dr=stream(seed^0x83a108ad),rand=stream(seed^0x48a31faf);
 const signed = () => 2*rand()-1;
 const channel = (min,max,f,random) => ({t:[0],v:[0],min,max,f,random});
 const breath = channel(1.15,2.1,() => (.48+br()*.52)*(breath.v.length%2===0 ? 1 : -1),br);
 const roll = channel(2.4,5.9,()=>2*ro()-1,ro);
 const drift = channel(2.5,6.2,()=>2*dr()-1,dr);
 const gaze = [{start:1+5*rand(),x:.45+.55*rand(),y:signed()*.35}];
 gaze[0].x *= rand()<.5 ? -1 : 1;
 function get(c,t) {
  while (c.t.at(-1)<t) { c.t.push(c.t.at(-1)+c.min+c.random()*(c.max-c.min)); c.v.push(c.f()); }
  let lo=0, hi=c.t.length-1;
  while (lo+1<hi) { const mid=(lo+hi)>>1; if(c.t[mid]<t) lo=mid; else hi=mid; }
  if(lo===hi) return c.v[lo];
  const a=ease(unit((t-c.t[lo])/(c.t[hi]-c.t[lo])));
  return (1-a)*c.v[lo]+a*c.v[hi];
 }
 return (seconds,gain=1) => {
  const t=Math.max(0,seconds), a=unit(gain);
  // Very infrequent gaze excursions; eyelids and mouth are not animated here.
  while(gaze.at(-1).start+1.6<t) {
   const last=gaze.at(-1);
   const p={start:last.start+10+12*rand(),x:(.4+.6*rand())*(last.x<0 ? 1 : -1),y:signed()*.35};
   if(p.start>t) { gaze.push(p); break; }
   gaze.push(p);
  }
  const p=gaze.findLast(g=>g.start<=t);
  const age=p ? t-p.start : Infinity;
  const g=age<1.6 ? ease(unit(age/.24))*ease(unit((1.6-age)/.48))*a : 0;
  return {rollDeg:1.15*a*get(roll,t), headX:2.1*a*get(drift,t),
   shoulderY:2.9*a*get(breath,t), gazeX:p ? 1.65*g*p.x : 0, gazeY:p ? 1.3*g*p.y : 0};
 };
}
export const neutralMotion = Object.freeze({rollDeg:0,headX:0,shoulderY:0,gazeX:0,gazeY:0});
export const transitionGain = elapsedMs => 1-ease(unit(elapsedMs/120));
