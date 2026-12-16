import {estimateVisemes, sampleVisemes} from './visemes.js';

export const oculus=Object.freeze({A:'aa',E:'E',I:'I',O:'O',U:'U',MBP:'PP',FV:'FF',Rest:'sil',SIL:'sil'});
const shape=id=>oculus[id]??'sil';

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
