import {estimateVisemes, sampleVisemes} from './visemes.js';

export const oculus=Object.freeze({A:'aa',E:'E',I:'I',O:'O',U:'U',MBP:'PP',FV:'FF',Rest:'sil',SIL:'sil'});
const shape=id=>oculus[id]??'sil';

export function oculusAudio(cues,durationMs,text='',lang='uk'){
  if(!Number.isFinite(durationMs)||durationMs<=0)return {visemes:[],vtimes:[],vdurations:[]};
  const valid=(cues??[]).filter(c=>Number.isFinite(c?.atMs)&&c.atMs>=0&&c.atMs<durationMs&&Object.hasOwn(oculus,c.id))
    .sort((a,b)=>a.atMs-b.atMs);
  const local=!valid.length?estimateVisemes(text,lang):null;
  const scale=local?.duration?durationMs/local.duration:1;
  const rows=local?local.spans.map(c=>[c.startMs*scale,(c.endMs-c.startMs)*scale,shape(c.viseme)]):
    valid.map((c,i)=>[c.atMs,(valid[i+1]?.atMs??durationMs)-c.atMs,shape(c.id)]);
  const spoken=rows.filter(([,length,id])=>length>0&&id!=='sil');
  return {visemes:spoken.map(r=>r[2]),vtimes:spoken.map(r=>r[0]),vdurations:spoken.map(r=>r[1])};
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
