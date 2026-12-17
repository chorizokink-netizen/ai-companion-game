import {readFile,writeFile} from 'node:fs/promises';
import {PIPER_STEM,PIPER_MODEL,PIPER_RUNTIME,createPiperSession,synthesizePiper} from '../src/ai/piper-wasm.mjs';
import {normalizePiperUkrainian} from '../src/ai/piper-uk-text.mjs';
import {piperChunks} from '../src/ai/piper-chunks.mjs';

const voice=new URL('../public/voice/',import.meta.url);
const engine=await createPiperSession({
  model:await readFile(new URL(PIPER_MODEL,voice)),
  config:JSON.parse(await readFile(new URL(PIPER_STEM+'.onnx.json',voice),'utf8')),
  wasm:new URL(PIPER_RUNTIME+'.wasm',voice),
  mjs:new URL(PIPER_RUNTIME+'.mjs',voice),
});
try{
  for(const [gender,cast,text] of [
    ['female','mira','Приємно познайомитися, Олена! Як минув твій день?'],
    ['male','marko','Радий знайомству, Олена! З чого почнемо?'],
  ]){
    const parts=piperChunks(normalizePiperUkrainian(text));
    const clips=[];
    for(const part of parts)clips.push(Buffer.from(await synthesizePiper(engine,part,gender)));
    // Copy the same clip PCM without an artificial sentence pause.
    const joined=Buffer.concat([clips[0].subarray(0,44),...clips.map(clip=>clip.subarray(44))]);
    joined.writeUInt32LE(joined.length-8,4);
    joined.writeUInt32LE(joined.length-44,40);
    await writeFile(new URL('../status/review/voice/'+cast+'-q8-stream.wav',import.meta.url),joined);
    console.log(cast,parts.length,Math.round((joined.length-44)/44.1)+' ms');
  }
}finally{await engine.session.release()}
