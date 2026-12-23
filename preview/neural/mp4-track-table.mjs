export function inspectCompactMp4(raw,kind){
 const bytes=new Uint8Array(raw),d=new DataView(raw);
 if(bytes.length<64||bytes.length>(kind==='vide'?4_194_304:2_097_152))throw Error('Invalid MP4 length');
 const u=i=>d.getUint32(i),i=i=>d.getInt32(i),w=i=>d.getUint16(i),name=i=>String.fromCharCode(...bytes.subarray(i,i+4));
 const boxes=(start,end)=>{
  const out=[];
  for(let at=start;at+8<=end;){
   const n=u(at),last=at+n;
   if(n<8||last>end)throw Error('Invalid MP4 child');
   out.push({name:name(at+4),start:at+8,end:last});at=last;
  }
  return out;
 };
 const get=(box,type,skip=0)=>boxes(box.start+skip,box.end).find(b=>b.name===type);
 const need=(box,type,skip=0)=>get(box,type,skip)||(()=>{throw Error('Missing MP4 '+type);})();
 const moov=need({start:0,end:bytes.length},'moov');
 const tracks=boxes(moov.start,moov.end).filter(b=>b.name==='trak');
 const track=tracks.find(t=>name(need(need(t,'mdia'),'hdlr').start+8)===kind);
 if(!track||tracks.length!==1)throw Error('Unexpected MP4 tracks');
 const mdia=need(track,'mdia'),stbl=need(need(mdia,'minf'),'stbl'),stsd=need(stbl,'stsd'),mdhd=need(mdia,'mdhd');
 const timeScale=box=>u(box.start+(bytes[box.start]===1?20:12));
 const scale=timeScale(mdhd);
 if(!scale||scale>1_000_000)throw Error('Invalid MP4 timescale');
 const stsz=need(stbl,'stsz'),stsc=need(stbl,'stsc'),stco=need(stbl,'stco');
 const count=u(stsz.start+8),fixed=u(stsz.start+4);
 if(!count||count>1000||(!fixed&&stsz.start+12+4*count>stsz.end))throw Error('Invalid MP4 samples');
 const offsetRows=u(stco.start+4),chunkRows=u(stsc.start+4);
 if(!offsetRows||offsetRows>count||!chunkRows||chunkRows>count||stco.start+8+4*offsetRows>stco.end||
   stsc.start+8+12*chunkRows>stsc.end||u(stsc.start+8)!==1)throw Error('Invalid MP4 chunk layout');
 const samples=[];
 for(let chunk=1,row=0;chunk<=offsetRows;chunk++){
  while(row+1<chunkRows&&u(stsc.start+8+12*(row+1))<=chunk)row++;
  const per=u(stsc.start+12+12*row);let at=u(stco.start+4+4*chunk);
  if(!per||per>count-samples.length||u(stsc.start+16+12*row)!==1)throw Error('Invalid MP4 chunk samples');
  for(let j=0;j<per;j++){
   const size=fixed||u(stsz.start+12+4*samples.length);
   if(!size||at+size>bytes.length)throw Error('Invalid MP4 packet bounds');
   samples.push(bytes.subarray(at,at+size));at+=size;
  }
 }
 if(samples.length!==count)throw Error('Missing MP4 packets');
 function runs(box){
  const n=u(box.start+4),values=[];
  if(!n||n>count||box.start+8+n*8>box.end)throw Error('Invalid MP4 timing');
  for(let j=0;j<n;j++){
   const at=box.start+8+j*8,repeat=u(at),value=bytes[box.start]===1?i(at+4):u(at+4);
   if(!repeat||repeat>count-values.length)throw Error('Invalid MP4 timing run');
   for(let k=0;k<repeat;k++)values.push(value);
  }
  if(values.length!==count)throw Error('Invalid MP4 timing length');
  return values;
 }
 const times=runs(need(stbl,'stts'));
 const dur=times.reduce((n,t)=>n+t,0),ctts=get(stbl,'ctts'),stss=get(stbl,'stss');
 const entries=boxes(stsd.start+8,stsd.end);
 if(entries.length!==1||u(stsd.start+4)!==1)throw Error('Invalid MP4 sample entries');
 return {bytes,d,u,i,w,get,need,moov,track,scale,timeScale,dur,times,runs,ctts,stss,samples,entry:entries[0]};
}
