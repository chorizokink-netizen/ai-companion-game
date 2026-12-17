/* Benchmark-only adapter for the public single-thread TinyASR C/Wasm ABI.
 * The third-party GPL runtime and model are NOT vendored or linked into the game.
 */
export async function makeTinyProbe(assetRoot) {
  const blob = async path => {
    const response = await fetch(assetRoot+path);
    if (!response.ok) throw Error(path+': HTTP '+response.status);
    return response.arrayBuffer();
  };
  const t=performance.now();
  const [wasm, model, vad] = await Promise.all(['tinyasr.wasm','en-ru-uk.tzf','silero_vad.onnx'].map(blob));
  const {instance} = await WebAssembly.instantiate(wasm, {env:{now:()=>performance.now()/1000}});
  const a=instance.exports, enc=new TextEncoder(), dec=new TextDecoder();
  const mem=()=>new Uint8Array(a.memory.buffer);
  function put(value) {
    const data=new Uint8Array(value);
    const ptr=a.tinyasr_alloc(data.length);
    if(!ptr)throw Error('TinyASR alloc failed');
    mem().set(data,ptr);
    return {ptr,len:data.length};
  }
  function str(ptr) {
    if(!ptr)return '';
    const data=mem(), end=data.indexOf(0,ptr);
    if(end<0)throw Error('TinyASR returned a nonterminated string');
    return dec.decode(data.subarray(ptr,end));
  }
  function free(x){a.tinyasr_dealloc(x.ptr,x.len);}
  const modelBuf=put(model), vadBuf=put(vad), err=put(new Uint8Array(256).buffer);
  const loaded=a.tinyasr_load(modelBuf.ptr,modelBuf.len,vadBuf.ptr,vadBuf.len,err.ptr,err.len);
  const detail=str(err.ptr);
  free(modelBuf);free(vadBuf);free(err);
  if(!loaded)throw Error(detail||'TinyASR model failed to load');
  const loadMs=performance.now()-t;
  function decode(pcm) {
    const start=performance.now();
    const data=put(pcm.buffer.slice(pcm.byteOffset,pcm.byteOffset+pcm.byteLength));
    const language=put(enc.encode('uk\0').buffer);
    const ctx=a.tinyasr_file_new(loaded,data.ptr,pcm.length,language.ptr,1);
    free(language);free(data);
    if(!ctx)throw Error('TinyASR decoder initialization failed');
    const words=[];
    try {
      for(let ptr;(ptr=a.tinyasr_file_next(ctx));)words.push(...JSON.parse(str(ptr)));
    }finally{a.tinyasr_file_free(ctx);}
    const text=words.map(w=>w.text).join(' ').trim();
    return {durationMs:performance.now()-start,text,outcome:text?'ok':'no-match'};
  }
  const warm=performance.now();
  decode(new Float32Array(16000));
  return {loadMs,warmMs:performance.now()-warm,decode};
}
