import { once } from 'node:events';
import { arch, cpus, availableParallelism, platform, release, totalmem } from 'node:os';
import { createCallVoice } from '../server/call/voice.mjs';
import { createApp, configFromEnv } from '../server/index.mjs';

const env={...process.env,MEMORY_DB:':memory:',MAX_REQUESTS_PER_MINUTE:'120'};
const voice=createCallVoice({env});
const config=configFromEnv(env);
const app=createApp(config,fetch,{voice});
const warmStarted=performance.now();
await voice.warmup();
const setupMs=Math.round(performance.now()-warmStarted);
app.listen(0,'127.0.0.1');
await once(app,'listening');
const root='http://127.0.0.1:'+app.address().port;
const samples=[
  ['cold-if-applicable','female','Привіт! Як минає твій день?'],
  ['warm','male','У мене сьогодні поганий день. Мені сумно.'],
  ['warm','female','Сьогодні я дуже радію.'],
  ['warm','male','Нудно. Про що поговоримо?'],
  ['warm','female','Мені вдалося закінчити малюнок.'],
  ['warm','male','Я щойно повернувся додому. Як ти?'],
  ['warm','female','Нарешті закінчився довгий день. Хочу спокійної розмови.'],
  ['warm','male','Зробімо щось затишне. Може, вип’ємо чаю?']
];
// Find first non-quiet 10 ms frame (RMS > -36.5 dBFS).
function audibleOffset(wav) {
  const hz=wav.readUInt32LE(24);
  if(wav.readUInt16LE(22)!==1 || wav.readUInt16LE(34)!==16) throw new Error('Expected mono PCM16');
  let at=12;
  for (;at+8<=wav.length && wav.toString('ascii',at,at+4)!=='data';) {
    const size=wav.readUInt32LE(at+4);
    at+=8+size+(size&1);
  }
  if(at+8>wav.length) throw new Error('Missing PCM data');
  const end=Math.min(wav.length,at+8+wav.readUInt32LE(at+4));
  const size=Math.round(hz/100);
  for(let off=at+8;off+2*size<=end;off+=2*size) {
    let squares=0;
    for(let i=0;i<size;i++){ const n=wav.readInt16LE(off+2*i)/32768;squares+=n*n; }
    if(Math.sqrt(squares/size)>.015) return Math.round((off-at-8)/2/hz*1000);
  }
  throw new Error('Expected audible signal');
}
const percentile=(values,p)=>values.slice().sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];

try {
  const output=[];
  for (const [run,gender,message] of samples) {
    // At the boundary where speech recognition yields the final transcript.
    const start=performance.now();
    const res=await fetch(root+'/api/call/turn',{
      method:'POST',headers:{'Content-Type':'application/json',...(config.token?{Authorization:'Bearer '+config.token}:{})},
      body:JSON.stringify({message,language:'uk',adultConfirmed:true,companion:{gender}})
    });
    if (!res.ok) throw new Error('HTTP '+res.status);
    const decoder=new TextDecoder();
    let buffer='', firstSentenceMs, firstAudioReadyMs, engine, timing, mode, fallback, firstText, leadingQuietMs;
    for await (const bytes of res.body) {
      buffer+=decoder.decode(bytes,{stream:true});
      let nl;
      while ((nl=buffer.indexOf('\n'))!==-1) {
        const event=JSON.parse(buffer.slice(0,nl));
        buffer=buffer.slice(nl+1);
        if (event.type==='sentence' && event.seq===0) {
          firstSentenceMs=Math.round(performance.now()-start);
          firstText=event.text;
        }
        if (event.type==='audio' && event.seq===0) {
          if (event.engine!=='piper' || !event.audio?.base64) throw new Error('Piper audio not available');
          const wav=Buffer.from(event.audio.base64,'base64');
          if (wav.toString('ascii',8,12)!=='WAVE') throw new Error('Missing WAV');
          engine=event.engine;
          timing=event.timing;
          firstAudioReadyMs=Math.round(performance.now()-start);
          leadingQuietMs=audibleOffset(wav);
        }
        if (event.type==='error') throw new Error(event.code);
        if (event.type==='done') {mode=event.mode;fallback=event.fallback;}
      }
    }
    if (!mode || mode==='local' || !firstAudioReadyMs) throw new Error('Incomplete benchmark turn');
    output.push({run,gender,mode,fallback,engine,timing,firstSentenceMs,firstAudioReadyMs,leadingQuietMs,onsetProxyMs:firstAudioReadyMs+leadingQuietMs,firstText});
  }
  const warm=output.filter(x=>x.run==='warm').map(x=>x.onsetProxyMs);
  console.log(JSON.stringify({os:platform()+' '+release(),arch:arch(),cpu:cpus()[0]?.model,threads:availableParallelism(),
    ramGiB:+(totalmem()/2**30).toFixed(1),node:process.version,provider:env.CALL_PROVIDER||env.PROVIDER||'demo',
    model:env.CALL_MODEL||env.MODEL||null,firstSentenceBudgetMs:config.callFirstSentenceMs,setupMs,output,warm:{p50:percentile(warm,.5),p95:percentile(warm,.95),max:Math.max(...warm)}},null,2));
} finally {
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
}
