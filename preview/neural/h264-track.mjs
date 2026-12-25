import {inspectCompactMp4} from './mp4-track-table.mjs';

export function readH264Track(raw,{phone432=false,phone360=false,metadataOnly=false}={}){
 const t=inspectCompactMp4(raw,'vide'),{entry,bytes,w,u,times,samples}=t;
 if(!['avc1','avc3'].includes(entry.name))throw Error('Unrecognized H.264 track');
 const avc=t.need(entry,'avcC',78),description=bytes.slice(avc.start,avc.end);
 if(description.length<7||description.length>1024||description[0]!==1)throw Error('Invalid H.264 configuration');
 const codedWidth=w(entry.start+24),codedHeight=w(entry.start+26);
 if(!((codedWidth===540&&codedHeight===960)||(codedWidth===720&&codedHeight===1280)||(phone432&&codedWidth===432&&codedHeight===768)||(phone360&&codedWidth===360&&codedHeight===640)))throw Error('Unexpected mobile media dimensions');
 const hex=Array.from(description.subarray(1,4),n=>n.toString(16).padStart(2,'0')).join('');
 const config={codec:entry.name+'.'+hex,description,codedWidth,codedHeight,optimizeForLatency:true};
 const composition=t.ctts?t.runs(t.ctts):null,offsets=[];
 const count=t.stss?u(t.stss.start+4):0;
 if(count>samples.length||t.stss&&t.stss.start+8+4*count>t.stss.end)throw Error('Invalid H.264 sync entries');
 const keys=t.stss?new Set(Array.from({length:count},(_,i)=>u(t.stss.start+8+4*i))):null;
 if(keys&&!keys.has(1))throw Error('First video packet not independently decodable');
 let pts=0;
 for(let i=0;i<times.length;i++){offsets.push(pts+(composition?.[i]??0));pts+=times[i];}
 const first=Math.min(...offsets),us=n=>Math.round(n*1e6/t.scale);
 if(metadataOnly)return {config,duration:us(t.dur)};
 return {config,duration:us(t.dur),frames:samples.map((data,i)=>({data,type:!keys||keys.has(i+1)?'key':'delta',timestamp:us(offsets[i]-first),duration:us(times[i])}))};
}
