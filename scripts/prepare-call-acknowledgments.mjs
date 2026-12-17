// Maintainer-only: create 8 short local acknowledgments for each of the
// existing Ukrainian Piper speakers, using the exact same Q8 voice model.
import {readFile,writeFile} from 'node:fs/promises';
import {createPiperSession,synthesizePiper,PIPER_MODEL,PIPER_STEM,PIPER_RUNTIME} from '../src/ai/piper-wasm.mjs';
import {accentPiperUkrainian} from '../src/ai/piper-uk-text.mjs';
import {callAcknowledgments} from '../src/ai/call-acknowledgment.mjs';

const voice=new URL('../public/voice/',import.meta.url);
const file=name=>new URL(name,voice);
const model=await readFile(file(PIPER_MODEL));
const config=JSON.parse(await readFile(file(PIPER_STEM+'.onnx.json'),'utf8'));
const engine=await createPiperSession({model,config,wasm:file(PIPER_RUNTIME+'.wasm'),mjs:file(PIPER_RUNTIME+'.mjs')});
try{
  for(const cast of ['female','male'])for(const [id,text] of Object.entries(callAcknowledgments)){
    const style=id==='interesting'?'happy':'neutral';
    const raw=await synthesizePiper(engine,accentPiperUkrainian(text),cast,undefined,{style,trimLead:true});
    const input=new DataView(raw),count=(raw.byteLength-44)/2,rate=input.getUint32(24,true);
    const sample=i=>input.getInt16(44+2*i,true);
    // Keep natural attacks, but do not spend the response budget on near silence.
    // The short fade stops clicks after trimming; also preserve 35 ms of tail.
    let first=0,last=count-1;
    while(first<count&&Math.abs(sample(first))<400)first++;
    while(last>first&&Math.abs(sample(last))<400)last--;
    const start=Math.max(0,first-Math.round(.004*rate));
    const end=Math.min(count,last+Math.round(.035*rate)+1);
    const wave=raw.slice(0,44+2*(end-start)),out=new DataView(wave);
    const fade=Math.round(.004*rate);
    for(let i=0;i<end-start;i++){
      const amplitude=Math.min(1,i/fade,(end-start-1-i)/fade);
      out.setInt16(44+2*i,Math.round(sample(start+i)*amplitude),true);
    }
    out.setUint32(4,wave.byteLength-8,true);
    out.setUint32(40,wave.byteLength-44,true);
    if(end-start<.1*rate||end-start>1.3*rate)throw Error('Unexpected short-clip duration: '+cast+' '+id);
    await writeFile(file('ack-'+cast+'-'+id+'.wav'),new Uint8Array(wave));
    console.log(cast,id,((end-start)/rate).toFixed(3)+'s',text);
  }
}finally{await engine.session.release()}
