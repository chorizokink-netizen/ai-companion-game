/** Pure cut helpers for the v6 manifest; leave media/audio control in the caller. */
export function canCutListening(seconds, variant) {
  const local=(Math.floor(seconds*25+0.001)%1500+1500)%1500;
  return variant.inclusiveSafeFrameRanges.some(([a,b])=>local>=a && local<=b);
}
export function nextListeningCut(seconds, variant) {
  const total=Math.max(0,Math.floor(seconds*25+0.001));
  const local=total%1500;
  const timeForFrame=(target)=>Math.max(seconds,target/25);
  for (const [a,b] of variant.inclusiveSafeFrameRanges) {
    if (local<a) return timeForFrame(total-local+a);
    if (local<=b) return seconds;
  }
  return timeForFrame(total-local+1500+variant.inclusiveSafeFrameRanges[0][0]);
}
export function needsNightField(latchedNight, asset) {
  return Boolean(latchedNight && asset.bakedLight!=="night");
}
export function maySwitch({currentKind, ended, currentTime, safeListenVariant, nextFirstFrameReady}) {
  if (!nextFirstFrameReady) return false;
  if (ended) return true;
  if (currentKind!=="listen" || !safeListenVariant) return false;
  return canCutListening(currentTime,safeListenVariant);
}
