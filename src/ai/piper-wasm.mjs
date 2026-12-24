import {ACTIVE_HEROINE} from '../../shared/heroine-config.mjs';
import * as ort from 'onnxruntime-web/wasm';
import {piperStyle,trimPiperLead} from './piper-style.mjs';

export const PIPER_STEM=ACTIVE_HEROINE.voice.model;
export const PIPER_MODEL=PIPER_STEM+'-q8.onnx';
export const PIPER_RUNTIME=ACTIVE_HEROINE.voice.runtime;

export function piperInputIds(text,map){
  // This voice is trained on lowercase, NFD Unicode codepoints, not eSpeak.
  const pad=map._,bos=map['^'],eos=map.$;
  const ids=[...bos,...pad];
  let spoken=0;
  for(const char of text.toLocaleLowerCase('uk').normalize('NFD')){
    const code=Object.hasOwn(map,char)?map[char]:null;
    if(!code||char==='_'||char==='^'||char==='$')continue;
    ids.push(...code,...pad);
    if(/\p{L}/u.test(char))spoken++;
  }
  if(!spoken)throw new Error('Empty Ukrainian speech');
  ids.push(...eos);
  return ids;
}

export async function createPiperSession({model,config,wasm,mjs,wasmBinary}){
  if(config.phoneme_type!=='text'||config.audio.sample_rate!==22050||
     config.speaker_id_map?.[ACTIVE_HEROINE.voice.speaker]!==ACTIVE_HEROINE.voice.speakerId||config.speaker_id_map?.mykyta!==1)
    throw new Error('Unexpected Ukrainian voice model');
  ort.env.wasm.numThreads=globalThis.crossOriginIsolated ? Math.max(1,Math.min(4,globalThis.navigator?.hardwareConcurrency??2)) : 1;
  ort.env.wasm.proxy=false; // This process already runs in a dedicated Worker.
  ort.env.wasm.wasmPaths={wasm,mjs};
  if(wasmBinary)ort.env.wasm.wasmBinary=wasmBinary;
  const session=await ort.InferenceSession.create(model,{executionProviders:['wasm']});
  return {session,config};
}

function pcmWave(chunks,sampleRate){
  const count=chunks.reduce((n,chunk)=>n+chunk.length,0);
  if(!count||count>sampleRate*40)throw new Error('Invalid Piper audio length');
  const bytes=new ArrayBuffer(44+count*2);
  const w=new DataView(bytes);
  const tag=(i,s)=>{for(const char of s)w.setUint8(i++,char.charCodeAt(0))};
  tag(0,'RIFF');w.setUint32(4,bytes.byteLength-8,true);
  tag(8,'WAVE');tag(12,'fmt ');w.setUint32(16,16,true);
  w.setUint16(20,1,true);w.setUint16(22,1,true);w.setUint32(24,sampleRate,true);
  w.setUint32(28,sampleRate*2,true);w.setUint16(32,2,true);w.setUint16(34,16,true);
  tag(36,'data');w.setUint32(40,count*2,true);
  let peak=0.04;
  for(const data of chunks)for(const value of data)if(Number.isFinite(value))peak=Math.max(peak,Math.abs(value));
  let offset=44;
  for(const data of chunks)for(const value of data){
    w.setInt16(offset,Math.round((Number.isFinite(value)?value:0)*29195/peak),true);
    offset+=2;
  }
  return bytes;
}

// Preserve punctuation for the model. Separate only full sentences to preserve
// question contours, with explicit breath-sized gaps between them.
function sentences(text){
  return (text.match(/[^.!?]+[.!?]*/gu)??[]).map(s=>s.trim()).filter(Boolean);
}
const tensor64=(values,dims)=>new ort.Tensor('int64',BigInt64Array.from(values,BigInt),dims);

export async function synthesizePiper(engine,text,gender,isCanceled=()=>false,{style='neutral',trimLead=false}={}){
  const {session,config}=engine;
  const profile=piperStyle(style);
  const sid=gender==='male'?config.speaker_id_map.mykyta:config.speaker_id_map[ACTIVE_HEROINE.voice.speaker];
  const sampleRate=config.audio.sample_rate;
  const parts=sentences(text);
  if(!parts.length||parts.length>10||text.length>650)throw new Error('Invalid Ukrainian speech length');
  const chunks=[];
  for(const [index,sentence] of parts.entries()){
    if(isCanceled())throw new Error('Speech cancelled');
    const ids=piperInputIds(sentence,config.phoneme_id_map);
    const input={
      input:tensor64(ids,[1,ids.length]),input_lengths:tensor64([ids.length],[1]),
      scales:new ort.Tensor('float32',Float32Array.of(config.inference.noise_scale*profile.noise,
        config.inference.length_scale/profile.speed,config.inference.noise_w*profile.variation),[3]),
      sid:tensor64([sid],[1]),
    };
    let output;
    try{
      output=await session.run(input);
      const audio=output[session.outputNames[0]].data;
      if(!(audio instanceof Float32Array)||!audio.length||audio.length>sampleRate*40)
        throw new Error('Invalid Piper waveform');
      chunks.push((trimLead?trimPiperLead(audio,sampleRate):audio).slice());
      if(index+1<parts.length)chunks.push(new Float32Array(Math.round(sampleRate*profile.gap/1000)));
    }finally{
      for(const value of Object.values(input))value.dispose();
      if(output)for(const value of Object.values(output))value.dispose();
    }
  }
  return pcmWave(chunks,sampleRate);
}
