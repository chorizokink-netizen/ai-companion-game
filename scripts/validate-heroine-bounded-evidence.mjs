// Code-only release evidence gate. A raw-source rejection or isolated review
// cannot qualify, even if its measured PSS delta is below the limit.
export function verifyBoundedReleaseEvidence(evidence,{id,masterSha256,runtimeSha256}){
 const need=(x,msg)=>{if(!x)throw Error('Bounded heroine release: '+msg);};
 const fp=x=>Number.isFinite(x);const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 need(evidence?.schema===1&&evidence.portraitId===id&&evidence.masterSha256===masterSha256&&evidence.runtimeSha256===runtimeSha256,'exact candidate and manifest evidence required');
 need(Array.isArray(evidence.profiles)&&evidence.profiles.length===2,'SE and iPhone 13 evidence required');
 const seen=new Set(),results=[];
 for(const row of evidence.profiles){
  need(['iPhone SE','iPhone 13'].includes(row.profile)&&!seen.has(row.profile),'wrong or duplicate profile');seen.add(row.profile);
  need(row.runtimeSha256===runtimeSha256&&row.actualGameCandidate===true&&row.browser==='Chromium'&&row.emulation===true&&row.physicalDevice===false&&row.metric==='Linux browser tree PSS bytes'&&sha(row.ciArtifactSha256)&&sha(row.screenshotSha256),'not exact isolated full-game Chromium evidence');
  need(row.width===540&&row.height===960&&row.sourceFPS===30&&row.elapsedSeconds>=1200&&row.completedTurns>=100&&row.errors===0&&row.crashes===0&&row.stalls===0,'duration, device or actual dimensions failed');
  need(row.maxVideoElements===1&&row.maxActiveSources===1&&row.maxActiveCallbacks===1&&row.maxCanvasFrameCopies===0&&row.maxVideoBlobs===0&&row.maxActiveClipPaths===1&&row.finalActiveSources===0&&row.offscreenActiveSources===0&&row.offscreenCallbacks===0&&row.independentSignedPcmVerified===true&&row.mutedControlVerified===true,'lease/frame copy/audio/offscreen gate failed');
  need(Array.isArray(row.preAnswerSamples)&&row.preAnswerSamples.length>=3&&row.preAnswerSamples.every(x=>fp(x.bytes)&&x.bytes>0&&fp(x.t)&&x.t>=-5&&x.t<0&&x.completeAttribution===true),'missing valid pre-answer PSS samples');
  need(Array.isArray(row.samples)&&row.samples.length>=row.elapsedSeconds/3&&row.samples.every(x=>fp(x.bytes)&&x.bytes>0&&fp(x.t)&&x.completeAttribution===true),'incomplete PSS samples');
  const pre=row.preAnswerSamples.toSorted((a,b)=>a.t-b.t),samples=row.samples.toSorted((a,b)=>a.t-b.t),combined=[...pre,...samples];
  need(pre[0].t<=-3&&pre.at(-1).t>=-1.5&&samples[0].t>=0&&samples[0].t<=1&&samples.at(-1).t>=row.elapsedSeconds-1&&samples.at(-1).t<=row.elapsedSeconds+1&&combined.every((x,i)=>!i||x.t>combined[i-1].t&&x.t-combined[i-1].t<=3),'PSS sampling gap or invalid boundaries');
  const sorted=pre.map(x=>x.bytes).sort((a,b)=>a-b),mid=Math.floor(sorted.length/2),base=sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
  const peak=Math.max(...samples.map(x=>x.bytes))-base;need(row.profile!=='iPhone SE'||peak<=30_000_000,'SE peak over 30,000,000 bytes');
  need(Number.isSafeInteger(row.uniquePresentedFrames)&&row.uniquePresentedFrames>0&&row.cadenceMetric==='distinct native presented frames','invalid frame count');
  if(row.profile==='iPhone 13'){
   need(row.uniquePresentedFrames+1>=row.elapsedSeconds*30,'iPhone13 global cadence below 30fps');
   need(Array.isArray(row.frameWindows)&&row.frameWindows.length>=Math.floor(row.elapsedSeconds/10)-1,'missing FPS windows');
   let end=0;for(const w of row.frameWindows){need(fp(w.start)&&fp(w.end)&&Math.abs(w.start-end)<.05&&w.end-w.start>=9.9&&w.end-w.start<=10.1&&Number.isSafeInteger(w.uniqueFrames)&&w.uniqueFrames+1>=(w.end-w.start)*30,'iPhone13 dropped below 30fps window');end=w.end;}
   need(row.elapsedSeconds-end<10.2,'incomplete frame-window coverage');
  }
  results.push({profile:row.profile,peakGrowthBytes:peak,presentedFps:row.uniquePresentedFrames/row.elapsedSeconds});
 }
 return results;
}
