import {inspectCompactMp4} from './mp4-track-table.mjs';
const aacRate=[96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000,7350];

function descriptor(bytes,at,end,tag){
 if(at>=end||bytes[at++]!==tag)throw Error('Unexpected AAC descriptor');
 let length=0;
 for(let n=0;n<4&&at<end;n++){
  const b=bytes[at++];length=length*128+(b&127);
  if(!(b&128)){
   if(at+length>end)throw Error('Truncated AAC descriptor');
   return {start:at,end:at+length};
  }
 }
 throw Error('Invalid AAC descriptor length');
}

export function readCompactAac(raw){
 const t=inspectCompactMp4(raw,'soun'),{entry,bytes,w,u,i,d}=t;
 if(entry.name!=='mp4a'||w(entry.start+8)!==0)throw Error('Unsupported AAC entry');
 const esds=t.need(entry,'esds',28),es=descriptor(bytes,esds.start+4,esds.end,3);
 let start=es.start+3;
 const flags=bytes[es.start+2];
 if(flags&128)start+=2;
 if(flags&64)start+=1+bytes[start];
 if(flags&32)start+=2;
 const codec=descriptor(bytes,start,es.end,4);
 if(bytes[codec.start]!==0x40)throw Error('Unsupported AAC codec');
 const info=descriptor(bytes,codec.start+13,codec.end,5),description=bytes.slice(info.start,info.end);
 if(description.length<2||description.length>32||(description[0]>>3)!==2)throw Error('Only AAC-LC is supported');
 const index=(description[0]&7)*2+(description[1]>>7),sampleRate=aacRate[index],numberOfChannels=(description[1]>>3)&15;
 if(!sampleRate||sampleRate<8000||sampleRate>48000||![1,2].includes(numberOfChannels))throw Error('Unsupported AAC format');
 const numSamples=r=>Math.round(r*sampleRate/t.scale);
 let trimSamples=0,sampleCount=numSamples(t.dur);
 const edit=t.get(t.track,'edts'),elst=edit&&t.get(edit,'elst');
 if(elst){
  const v=bytes[elst.start],base=elst.start+8;
  if(u(elst.start+4)!==1||![0,1].includes(v)||base+(v?20:12)>elst.end)throw Error('Unsupported AAC edit');
  const duration=v?Number(d.getBigUint64(base)):u(base);
  const from=v?Number(d.getBigInt64(base+8)):i(base+4);
  const movieScale=t.timeScale(t.need(t.moov,'mvhd'));
  if(!movieScale||!Number.isSafeInteger(from)||from<0||!Number.isSafeInteger(duration))throw Error('Invalid AAC edit');
  trimSamples=numSamples(from);
  sampleCount=Math.min(sampleCount-trimSamples,Math.round(duration*sampleRate/movieScale));
 }
 if(sampleCount<=0||sampleCount>15*sampleRate||trimSamples>8192)throw Error('AAC duration is out of bounds');
 return {config:{codec:'mp4a.40.2',description,sampleRate,numberOfChannels},trimSamples,sampleCount,
  packets:t.samples.map(data=>({data}))};
}
