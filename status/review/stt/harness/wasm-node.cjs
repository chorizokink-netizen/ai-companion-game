// node wasm-node.cjs runtime.js fixtureDir model.bin output.json
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {performance}=require('node:perf_hooks');
const [runtime,fixtures,model,destination]=process.argv.slice(2);
const prompt="Тихо вдома. Міра, Марко, співбесіда, зачіска, субтитри, кімната, мікрофон, дзвінок, завтра, не спиться.";
const SHA=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
function wave(b) {
    if(b.toString("ascii",0,4)!=="RIFF"||b.toString("ascii",8,12)!=="WAVE")
       throw new Error("Not WAV");
    for(let i=12;i+8<=b.length;){
        const id=b.toString("ascii",i,i+4),size=b.readUInt32LE(i+4);
        if(id==="fmt "&&(b.readUInt16LE(i+8)!==1||b.readUInt16LE(i+10)!==1||b.readUInt32LE(i+12)!==16000||b.readUInt16LE(i+22)!==16))
            throw new Error("Need WAV PCM16 mono at 16 kHz");
        if(id==="data") return Float32Array.from({length:size/2},(_,j)=>b.readInt16LE(i+8+2*j)/32768);
        i+=8+size+(size%2);
    }
    throw new Error("Missing WAV data");
}
(async()=>{
  let t=performance.now();
  const wasm=await require(path.resolve(runtime))({print(){},printErr(){}});
  const wasmInitMs=+(performance.now()-t).toFixed(3);
  const bytes=fs.readFileSync(model);
  t=performance.now();
  wasm.FS.writeFile("/model.bin", bytes);
  if(!wasm.ccall("load_model","number",["string"],["/model.bin"]))throw Error("Model load failed");
  const modelLoadMs=+(performance.now()-t).toFixed(3);
  const corpus=JSON.parse(fs.readFileSync(path.join(fixtures,"corpus.json")));
  const output={engine:"whisper.cpp WASM SIMD",threads:1,profile:"Node.js/Linux x86_64, not iPhone",
    cpu:os.cpus()[0]?.model,node:process.version,model:path.basename(model),modelBytes:bytes.length,
    modelSha256:SHA(bytes),wasmBinarySha256:SHA(fs.readFileSync(path.join(path.dirname(runtime),"runtime.wasm"))),wasmInitMs,modelLoadMs,prompt,entries:[]};
  for(const entry of corpus.entries){
     const input=fs.readFileSync(path.join(fixtures,entry.wav));
     if(SHA(input)!==entry.testWavSha256)throw Error('Incorrect test fixture '+entry.id);
     const audi=wave(input),ptr=wasm._malloc(audi.byteLength);
     try{
       wasm.HEAPF32.set(audi,ptr/4);
       const start=performance.now();
       const res=wasm.ccall("transcribe","number",["number","number","string"],[ptr,audi.length,prompt]);
       if(!res)throw new Error("WASM inference failed for "+entry.id);
       const text=wasm.UTF8ToString(res).trim(),ms=+(performance.now()-start).toFixed(3);
       const row={id:entry.id,condition:entry.condition,outcome:text?"ok":"no-match",text,ms};
       output.entries.push(row);
       console.log(JSON.stringify(row));
     } finally {wasm._free(ptr)}
  }
  fs.writeFileSync(destination,JSON.stringify(output,null,2)+"\n");
})().catch(err=>{console.error(err);process.exitCode=1;});
