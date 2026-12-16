import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, availableParallelism, platform, release } from 'node:os';
import { basename, join } from 'node:path';

const args = process.argv.slice(2);
const samplesDir = args[1];
const sha = data => createHash('sha256').update(data).digest('hex');
const rowsUrl = (voice, offset, length) =>
  'https://datasets-server.huggingface.co/rows?' + new URLSearchParams({dataset:'Yehor/opentts-uk',config:voice,split:'test',offset,length});
const selected = {lada:[1,2,6,7,9],mykyta:[2,3,6,7,8]};

async function download() {
  await mkdir(samplesDir,{recursive:true});
  const manifest=[];
  for(const [voice, indices] of Object.entries(selected)) {
    const table=await fetch(rowsUrl(voice,0,10),{signal:AbortSignal.timeout(30000)});
    if(!table.ok)throw Error('HF dataset HTTP '+table.status);
    const {rows}=await table.json();
    for(const index of indices) {
      const row=rows.find(x=>x.row_idx===index)?.row;
      if(!row?.audio?.[0]?.src||!row.text)throw Error('Missing HF test row '+voice+':'+index);
      const response=await fetch(row.audio[0].src,{signal:AbortSignal.timeout(30000)});
      if(!response.ok)throw Error('HF audio HTTP '+response.status);
      const file=voice+'-'+index+'.wav';
      const source=join(samplesDir,file+'.source');
      await writeFile(source,Buffer.from(await response.arrayBuffer()));
      const ff=spawnSync(process.env.FFMPEG_BIN||'ffmpeg',['-hide_banner','-loglevel','error','-y','-i',source,'-ac','1','-ar','16000','-c:a','pcm_s16le',join(samplesDir,file)],{stdio:'inherit'});
      if(ff.status!==0)throw ff.error??Error('ffmpeg failed');
      manifest.push({id:voice+':'+index,file,reference:row.text,sha256:sha(await readFile(join(samplesDir,file)))});
    }
  }
  await writeFile(join(samplesDir,'samples.json'),JSON.stringify(manifest,null,2)+'\n');
  console.log('Prepared '+manifest.length+' public human recordings');
}
function waveStats(wav,threshold=.015) {
  if(wav.length<44||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE')throw Error('Invalid WAV');
  let hz=0,data=-1,bytes=0;
  for(let off=12;off+8<=wav.length;) {
    const id=wav.toString('ascii',off,off+4),size=wav.readUInt32LE(off+4);
    if(id==='fmt '&&size>=16&&off+24<=wav.length){
      if(wav.readUInt16LE(off+8)!==1||wav.readUInt16LE(off+10)!==1||wav.readUInt16LE(off+22)!==16)throw Error('Expected mono PCM16 WAV');
      hz=wav.readUInt32LE(off+12);
    }
    if(id==='data'){data=off+8;bytes=Math.min(size,wav.length-data);break}
    off+=8+size+(size&1);
  }
  if(!hz||data<0||bytes<2)throw Error('Missing PCM');
  const step=Math.round(hz/100); let first=null,last=null;
  for(let i=0;i<bytes/2;i+=step){
    const len=Math.min(step,Math.floor(bytes/2)-i);
    let sum=0;
    for(let j=0;j<len;j++){const v=wav.readInt16LE(data+(i+j)*2)/32768;sum+=v*v;}
    if(Math.sqrt(sum/len)>threshold){first??=i;last=i+len;}
  }
  if(first===null)throw Error('No audible signal');
  return {hz,data,bytes,onsetMs:Math.round(first*1000/hz),endMs:Math.round(last*1000/hz),durationMs:Math.round(bytes*500/hz)};
}
function cappedTail(wav, stats) {
  const size=Math.min(stats.bytes,Math.round((stats.endMs+180)*stats.hz/1000)*2);
  const clipped=Buffer.from(wav.subarray(0,stats.data+size));
  clipped.writeUInt32LE(clipped.length-8,4);
  clipped.writeUInt32LE(size,stats.data-4);
  return clipped;
}
const time=()=>performance.now();
const ms=n=>Math.round(n);
const pct=(items,p)=>items.slice().sort((a,b)=>a-b)[Math.ceil(items.length*p)-1]??null;
const normalize=str=>str.normalize('NFC').toLowerCase().replace(/[\p{P}\p{S}]/gu,' ').replace(/\s+/g,' ').trim();


function wordErrors(actual,reference) {
  const spoken=normalize(actual).split(' ').filter(Boolean);
  const target=normalize(reference).split(' ').filter(Boolean);
  let row=Array.from({length:target.length+1},(_,i)=>i);
  for(const word of spoken) {
    const next=[row[0]+1];
    for(let i=1;i<=target.length;i++)next[i]=Math.min(next[i-1]+1,row[i]+1,row[i-1]+Number(word!==target[i-1]));
    row=next;
  }
  return {edits:row[target.length],referenceWords:target.length};
}

async function run() {
  const {createApp,configFromEnv}=await import('../server/index.mjs');
  const {createCallVoice}=await import('../server/call/voice.mjs');
  const before=args.includes('--before');
  const mode=args.includes('--transcript-only')?'transcript-only':'whisper-cpp';
  const env={...process.env,MEMORY_DB:':memory:',ACCESS_TOKEN:randomBytes(32).toString('hex'),MAX_REQUESTS_PER_MINUTE:'120'};
  const voice=createCallVoice({env}),config=configFromEnv(env), app=createApp(config,fetch,{voice});
  const manifest=JSON.parse(await readFile(join(samplesDir,'samples.json'),'utf8'));
  if(manifest.length!==10||new Set(manifest.map(x=>x.id)).size!==10)throw Error('Expected 10 different recordings');
  const origin='http://127.0.0.1:5173';
  const headers={'authorization':'Bearer '+env.ACCESS_TOKEN,origin};
  const vadMs=Number(process.env.BENCH_VAD_MS||(before?'180':'600'));
  if(!Number.isFinite(vadMs)||vadMs<0||vadMs>5000)throw Error('Invalid BENCH_VAD_MS');
  app.listen(0,'127.0.0.1');await once(app,'listening');
  const root='http://127.0.0.1:'+app.address().port;
  const rows=[];
  const now=time();
  let lastFiller, modelWarmupMs;
  try{
    if(!await voice.warmup())throw Error('Piper warmup failed');
    const piperWarmupMs=ms(time()-now);
    const modelStart=time();
    if(/^https?:\/\/127\.0\.0\.1:\d+$/.test(env.OLLAMA_URL||'')&&env.CALL_OLLAMA_MODEL){
      const res=await fetch(env.OLLAMA_URL+'/api/generate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:env.CALL_OLLAMA_MODEL,prompt:'Коротке вітання українською.',stream:false,keep_alive:'15m',options:{num_predict:12}}),signal:AbortSignal.timeout(60000)});
      if(!res.ok)throw Error('Ollama warmup HTTP '+res.status);
      await res.json();
    }
    modelWarmupMs=ms(time()-modelStart);
    for(const [i,sample] of manifest.entries()){
      const result={id:sample.id,voice:i%2?'Marko':'Mira',sha256:sample.sha256};
      try{
        if(basename(sample.file)!==sample.file)throw Error('Invalid fixture path');
        const wav=await readFile(join(samplesDir,sample.file));
        if(sha(wav)!==sample.sha256)throw Error('Fixture hash mismatch');
        const input=waveStats(wav,.012);
        if(input.hz!==16000)throw Error('Wrong input sample rate');
        result.inputMs=input.durationMs; result.inputTailMs=input.durationMs-input.endMs;
        let message=sample.reference;
        const start=time();
        if(mode==='whisper-cpp'){
          const res=await fetch(root+'/api/call/transcribe',{method:'POST',headers:{...headers,'content-type':'audio/wav'},body:before?wav:cappedTail(wav,input),signal:AbortSignal.timeout(50000)});
          if(!res.ok){await res.body?.cancel();throw Error('ASR HTTP '+res.status)}
          const body=await res.json();
          message=String(body.transcript||'').trim();
          result.sttMs=ms(time()-start);
          if(!message)throw Error('Empty transcript');
          result.exactReference=normalize(message)===normalize(sample.reference); result.words=wordErrors(message,sample.reference);
        }
        const turnStart=time();
        const response=await fetch(root+'/api/call/turn',{method:'POST',headers:{...headers,'content-type':'application/json'},
          body:JSON.stringify({message,...(!before?{filler:true,lastFiller,measureLatency:true,
            elapsedSinceSpeechMs:Math.round(turnStart-start)+(mode==='whisper-cpp'?(before?Math.max(vadMs,result.inputTailMs):vadMs):0)}:{}),language:'uk',adultConfirmed:true,companion:{gender:i%2?'male':'female'}}),signal:AbortSignal.timeout(50000)});
        if(!response.ok){await response.body?.cancel();throw Error('Turn HTTP '+response.status)}
        const dec=new TextDecoder();
        const speechTail=mode==='whisper-cpp'?(before?Math.max(vadMs,result.inputTailMs):vadMs):0;
        let pending='';
        for await(const bytes of response.body){
          pending+=dec.decode(bytes,{stream:true});
          let eol;
          while((eol=pending.indexOf('\n'))>=0){
            const event=JSON.parse(pending.slice(0,eol));pending=pending.slice(eol+1);
            if(event.type==='error')throw Error('Turn '+event.code);
            if(event.type==='sentence'&&event.seq===0)result.sentenceMs=ms(time()-turnStart);
            if(event.type==='filler'){
              const wave=waveStats(Buffer.from(event.audio.base64,'base64'));
              const received=ms(time()-start)+speechTail;
              result.fillerMs=received+wave.onsetMs;
              result.fillerId=event.id;
              lastFiller=event.id;
            }
            if(event.type==='audio'&&event.seq===0){
              if(event.engine!=='piper'||!event.audio?.base64)throw Error('First audio is not Piper');
              result.piperReadyMs=ms(time()-turnStart);
              result.leadingQuietMs=waveStats(Buffer.from(event.audio.base64,'base64')).onsetMs;
              result.modelFirstDeltaMs=event.latency?.firstDeltaMs;
              result.serverAcceptedMs=event.latency?.acceptedMs;
              result.piperComputeMs=event.latency?.synthesisMs;
              result.answerWithNoFillerMs=ms(time()-start)+speechTail+result.leadingQuietMs;
              result.answerOnsetMs=result.answerWithNoFillerMs;
              result.onsetProxyMs=Math.min(result.answerOnsetMs,result.fillerMs??Infinity);
            }
            if(event.type==='done'){result.provider=event.mode;result.providerFallback=!!event.fallback;}
          }
        }
        if(!result.provider||result.onsetProxyMs===undefined)throw Error('Incomplete turn');
      }catch(error){result.error=String(error.message||error)}
      rows.push(result);
    }
    const successful=rows.filter(x=>!x.error).map(x=>x.onsetProxyMs);
    const report={mode,os:platform()+' '+release(),arch:arch(),cpu:cpus()[0]?.model,threads:availableParallelism(),
      model:env.CALL_OLLAMA_MODEL||null,vadMs:mode==='whisper-cpp'?vadMs:null,piperWarmupMs,modelWarmupMs,rows,expected:10,success:successful.length,
      answerWithinTarget:rows.filter(x=>!x.error && x.answerOnsetMs<=2000).length,
      withinTarget:successful.filter(x=>x<=2000).length,p50:pct(successful,.5),p95:pct(successful,.95),max:successful.length?Math.max(...successful):null};
    const output=JSON.stringify(report,null,2)+'\n';
    if(args[2]&&!args[2].startsWith('--'))await writeFile(args[2],output);
    console.log(output);
    if(successful.length!==10)process.exitCode=2;
  }finally{app.closeAllConnections();await new Promise(resolve=>app.close(resolve));voice.close();}
}

if(!samplesDir||!['download','run'].includes(args[0]))throw Error('Usage: node scripts/bench-voice-th.mjs download <samples-dir> | run <samples-dir> [report.json] [--transcript-only]');
await (args[0]==='download'?download():run());
