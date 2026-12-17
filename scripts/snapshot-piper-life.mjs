import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {PIPER_STEM,PIPER_MODEL,PIPER_RUNTIME,createPiperSession,synthesizePiper} from '../src/ai/piper-wasm.mjs';
import {normalizePiperUkrainian,accentPiperUkrainian} from '../src/ai/piper-uk-text.mjs';
import {piperSegments} from '../src/ai/piper-chunks.mjs';
import {choosePiperStyle,piperStyle,piperSegmentStyle} from '../src/ai/piper-style.mjs';

const voice=new URL('../public/voice/',import.meta.url), output=new URL('../status/review/voice-life/',import.meta.url);
await mkdir(output,{recursive:true});
const engine=await createPiperSession({
  model:await readFile(new URL(PIPER_MODEL,voice)),
  config:JSON.parse(await readFile(new URL(PIPER_STEM+'.onnx.json',voice),'utf8')),
  wasm:new URL(PIPER_RUNTIME+'.wasm',voice),
  mjs:new URL(PIPER_RUNTIME+'.mjs',voice),
});
const hz=engine.config.audio.sample_rate;
const samples=[
  ['female','mira-happy','Чудово, що в тебе це вийшло! Я так радію за тебе.'],
  ['female','mira-sad','Мені шкода, що тобі так важко. Можна просто побути разом.'],
  ['female','mira-question','Як минула твоя співбесіда? Хочеш розповісти, що запам’яталося?'],
  ['male','marko-happy','Оце так радість, ти молодець! Тепер є що відсвяткувати.'],
  ['male','marko-sad','Сумно, коли близька людина далеко. Побуду тут, якщо хочеш.'],
  ['male','marko-question','Який десерт спробуємо сьогодні? І що питимемо до нього?'],
];
const greetings=[
  ['female','greeting-female-day','Привіт! Як до тебе звертатися?'],
  ['female','greeting-female-night','Не спиться? Як до тебе звертатися?'],
  ['female','greeting-female-hello','Привіт!'],
  ['male','greeting-male-day','Привіт! Я Марко, а тебе як звати?'],
  ['male','greeting-male-night','Не спиться? Я Марко, а тебе як звати?'],
  ['male','greeting-male-hello','Привіт!'],
];

function convertClip(wave,{gain,pitch}){
  const n=(wave.length-44)/2, pcm=Buffer.alloc(Math.round(n/pitch)*2);
  for(let i=0;i<pcm.length/2;i++){
    const step=i*pitch, index=Math.min(n-1,Math.floor(step));
    const a=wave.readInt16LE(44+index*2),b=wave.readInt16LE(44+Math.min(index+1,n-1)*2);
    pcm.writeInt16LE(Math.round((a+(b-a)*(step-Math.floor(step)))*gain),i*2);
  }
  return pcm;
}
async function render(gender,text,bundled){
  const normalized=normalizePiperUkrainian(text);
  const clips=[], got=piperSegments(normalized), replyStyle=choosePiperStyle(normalized);
  let header, first=0;
  for(const [index,clip] of got.entries()){
    const style=piperSegmentStyle(clip.sentence,replyStyle), profile=piperStyle(style);
    const start=performance.now();
    const wave=Buffer.from(await synthesizePiper(engine,accentPiperUkrainian(clip.text),gender,undefined,{style,trimLead:true}));
    if(index===0)first=Math.round(performance.now()-start);
    header??=Buffer.from(wave.subarray(0,44));
    // Bundled greetings are colored at playback by Web Audio. Do not apply twice.
    clips.push(bundled?wave.subarray(44):convertClip(wave,profile));
    if(clip.end&&index+1<got.length)clips.push(Buffer.alloc(Math.round(hz*profile.gap/1000)*2));
  }
  const bytes=Buffer.concat([header,...clips]);
  bytes.writeUInt32LE(bytes.length-8,4);
  bytes.writeUInt32LE(bytes.length-44,40);
  return {bytes,first,ms:Math.round((bytes.length-44)*500/hz)};
}
try{
  for(const [gender,name,text] of samples){
    const {bytes,first,ms}=await render(gender,text,false);
    await writeFile(new URL(name+'.wav',output),bytes);
    console.log(JSON.stringify({name,text,first,ms}));
  }
  if(process.argv.includes('--greetings'))for(const [gender,name,text] of greetings){
    const {bytes}=await render(gender,text,true);
    await writeFile(new URL(name+'.wav',voice),bytes);
  }
}finally{await engine.session.release()}
