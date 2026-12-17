import {estimateVisemes, sampleVisemes} from './visemes.js';

export const oculus=Object.freeze({A:'aa',E:'E',I:'I',O:'O',U:'U',MBP:'PP',FV:'FF',Rest:'sil',SIL:'sil'});
const shape=id=>oculus[id]??'sil';

export function oculusAudio(cues,durationMs,text='',lang='uk'){
  if(!Number.isFinite(durationMs)||durationMs<=0)return {visemes:[],vtimes:[],vdurations:[]};
  const valid=(Array.isArray(cues)?cues:[]).filter(c=>Number.isFinite(c?.atMs)&&c.atMs>=0&&c.atMs<durationMs&&Object.hasOwn(oculus,c.id))
    .sort((a,b)=>a.atMs-b.atMs);
  const local=!valid.length?estimateVisemes(text,lang):null;
  const scale=local?.duration?durationMs/local.duration:1;
  const rows=local?local.spans.map(c=>[c.startMs*scale,(c.endMs-c.startMs)*scale,shape(c.viseme)]):
    valid.map((c,i)=>[c.atMs,(valid[i+1]?.atMs??durationMs)-c.atMs,shape(c.id)]);
  const spoken=rows.filter(([,length,id])=>length>0&&id!=='sil');
  return {visemes:spoken.map(r=>r[2]),vtimes:spoken.map(r=>r[0]),vdurations:spoken.map(r=>r[1])};
}

const oculusShapes=new Set(['sil','PP','FF','TH','DD','kk','CH','SS','nn','RR','aa','E','I','O','U']);

export function serverTiming(track,cues,durationMs,text,lang){
  const count=track?.visemes?.length??0;
  if(count&&count<=1024&&Array.isArray(track.visemes)&&Array.isArray(track.vtimes)&&Array.isArray(track.vdurations)
      &&track.vtimes.length===count&&track.vdurations.length===count
      &&track.visemes.every((value,i)=>typeof value==='string'&&value.startsWith('viseme_')
        &&oculusShapes.has(value.slice(7))&&Number.isFinite(track.vtimes[i])
        &&track.vtimes[i]>=0&&track.vtimes[i]<durationMs&&(!i||track.vtimes[i]>=track.vtimes[i-1])
        &&Number.isFinite(track.vdurations[i])&&track.vdurations[i]>0)){
    return {visemes:track.visemes.map(value=>value.slice(7)),vtimes:track.vtimes,
      vdurations:track.vdurations.map((length,i)=>Math.min(length,durationMs-track.vtimes[i]))};
  }
  return oculusAudio(cues,durationMs,text,lang);
}

const neutralMouth=Object.freeze({from:'sil',to:'sil',mix:1});
const smooth=value=>value*value*(3-2*value);

// Retain genuine audio pauses. A short Piper phoneme can be just one
// 23 ms alignment frame: borrow at most 12 ms on either side for a
// readable lip pose, without stretching audio or accumulating clock drift.
function alignedSpans(timeline,durationMs){
  const {visemes,vtimes,vdurations}=timeline;
  const result=[];
  function append(viseme,startMs,endMs){
    if(endMs<=startMs)return;
    const previous=result.at(-1);
    if(previous?.viseme===viseme&&previous.endMs===startMs)previous.endMs=endMs;
    else result.push({viseme,startMs,endMs});
  }
  let end=0;
  for(let i=0;i<visemes.length;i++){
    const start=vtimes[i];
    if(start>end)append('sil',end,start);
    end=Math.min(start+vdurations[i],vtimes[i+1]??Infinity,durationMs);
    append(visemes[i],start,end);
  }
  if(end<durationMs)append('sil',end,durationMs);

  const lengths=result.map(span=>span.endMs-span.startMs);
  const borrowing=(span,length)=>span.viseme==='sil'?0:Math.min(12,Math.max(0,(46-length)*.5));
  for(let i=1;i<result.length;i++){
    const previous=result[i-1],next=result[i];
    const travel=borrowing(previous,lengths[i-1])-borrowing(next,lengths[i]);
    const shift=Math.max(-lengths[i-1]*.28,Math.min(lengths[i]*.28,travel));
    previous.endMs=next.startMs+=shift;
  }
  return result;
}

function alignedMouth(spans,t,durationMs){
  if(!spans.length||!Number.isFinite(t)||t<0||t>=durationMs)return neutralMouth;
  let min=0,max=spans.length;
  while(min<max){
    const mid=(min+max)>>>1;
    if(spans[mid].endMs<=t)min=mid+1;else max=mid;
  }
  const span=spans[min];
  if(!span)return neutralMouth;
  const previous=spans[min-1],next=spans[min+1];
  function edge(left,right){
    const width=Math.min(14,(left.endMs-left.startMs)*.2,(right.endMs-right.startMs)*.2);
    const offset=t-right.startMs;
    if(width>0&&Math.abs(offset)<width)return {from:left.viseme,to:right.viseme,mix:smooth(.5+offset/(2*width))};
  }
  return previous&&edge(previous,span)||next&&edge(span,next)||{from:span.viseme,to:span.viseme,mix:1};
}

// Detect quiet runs from decoded source audio, not from volume or render FPS.
// 10 ms RMS blocks, a conservative relative noise floor, and a 60 ms minimum
// avoid treating stops and individual unvoiced phonemes as inter-word silence.
export function pcmSpeechPauses(buffer){
  if(!buffer?.numberOfChannels||!buffer.sampleRate)return [];
  const pcm=buffer.getChannelData(0),rate=buffer.sampleRate;
  const block=Math.round(rate*.01),levels=[];
  let peak=0;
  for(let i=0;i<pcm.length;i+=block){
    let energy=0;
    for(let j=i;j<Math.min(pcm.length,i+block);j++)energy+=pcm[j]*pcm[j];
    const rms=Math.sqrt(energy/Math.min(block,pcm.length-i));
    levels.push(rms);peak=Math.max(peak,rms);
  }
  const floor=Math.max(.0005,peak*.014);
  const pauses=[];
  let start=-1;
  for(let i=0;i<=levels.length;i++){
    if(i<levels.length&&levels[i]<floor){if(start<0)start=i;continue;}
    if(start>=0&&i-start>=6)pauses.push({startMs:start*block*1000/rate,endMs:Math.min(i*block,pcm.length)*1000/rate});
    start=-1;
  }
  return pauses;
}

// Consecutive sentence pauses in Piper often vary by several hundred ms.
// When the internal long PCM gaps agree with the sentence segmentation,
// fit each clause independently instead of smearing that error over a reply.
// This does not claim phoneme alignment inside a clause.
function estimateAtPcmAnchors(text,lang,pauses,start,stop){
  const clauses=String(text).split(/[.!?…]+/u).map(clause=>clause.trim()).filter(Boolean);
  const internal=pauses.filter(p=>p.startMs>start&&p.endMs<stop&&p.endMs-p.startMs>=130);
  if(clauses.length<2||internal.length!==clauses.length-1)return null;
  const result={visemes:[],vtimes:[],vdurations:[]};
  for(let i=0;i<clauses.length;i++){
    const from=internal[i-1]?.endMs??start,to=internal[i]?.startMs??stop;
    if(to-from<65)return null;
    const timeline=oculusAudio(null,to-from,clauses[i],lang);
    result.visemes.push(...timeline.visemes);
    result.vtimes.push(...timeline.vtimes.map(at=>at+from-start));
    result.vdurations.push(...timeline.vdurations);
  }
  return result;
}

/** Sample from the scheduled WAV clock. For local Piper, phonemes are still
 * text estimates, but quiet regions and the speech bounds come from the PCM. */
export function serverMouth(track,cues,audioTime,durationMs,text,lang,buffer){
  const pauses=pcmSpeechPauses(buffer);
  const estimated=!track?.visemes?.length&&!cues?.length;
  const start=estimated&&pauses[0]?.startMs===0?pauses[0].endMs:0;
  const last=pauses.at(-1);
  const stop=estimated&&last?.endMs>=durationMs-1?last.startMs:durationMs;
  const timeline=(estimated&&estimateAtPcmAnchors(text,lang,pauses,start,stop))
    ||serverTiming(track,cues,stop-start,text,lang);
  const spans=alignedSpans(timeline,stop-start),fadeMs=24;
  let previousT=-1,index=0;
  return {time(){return previousT},sample(){
    const t=audioTime()*1000;
    if(t<previousT)index=0;
    previousT=t;
    while(pauses[index]?.endMs<=t)index++;
    const pause=pauses[index];
    if(pause&&t>=pause.startMs&&t<pause.endMs){
      if(t>=pause.startMs+fadeMs)return neutralMouth;
      const before=alignedMouth(spans,pause.startMs-start-.1,stop-start);
      const blend=(before.mix<.5?before.from:before.to);
      return {from:blend,to:'sil',mix:smooth((t-pause.startMs)/fadeMs)};
    }
    return alignedMouth(spans,t-start,stop-start);
  }};
}

export function browserMouth(text,lang='uk'){
  const {spans,words}=estimateVisemes(text,lang);
  let origin=null;
  return {
    start(at){origin=at},
    boundary(index,at){const offset=words.get(index);if(offset!==undefined&&origin!==null)origin=at-offset},
    sample(at){
      if(origin===null)return {from:'sil',to:'sil',mix:1};
      const value=sampleVisemes(spans,at-origin);
      return {...value,from:shape(value.from),to:shape(value.to)};
    },
  };
}

export class LipsyncUk{
  preProcessText(text){return String(text??'').normalize('NFC').trim()}
  wordsToVisemes(text){
    const value=estimateVisemes(this.preProcessText(text),'uk');
    return {visemes:value.spans.map(x=>shape(x.viseme)),times:value.spans.map(x=>x.startMs),durations:value.spans.map(x=>x.endMs-x.startMs)};
  }
}
