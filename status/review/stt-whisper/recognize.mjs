export async function makeRecognizer(api, settings) {
  const { pipeline, env } = api;
  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  env.localModelPath = settings.modelRoot;
  env.useBrowserCache = false;
  if (env.backends.onnx.wasm) {
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.proxy = false;
    if (settings.wasmRoot) env.backends.onnx.wasm.wasmPaths = settings.wasmRoot;
  }
  const opts = settings.model === 'moonshine' ? {} : {
    language: 'uk', task: 'transcribe', return_timestamps: false, num_beams: 1,
  };
  const then = performance.now();
  const model = await pipeline('automatic-speech-recognition', settings.model, {
    device: settings.device, dtype: settings.dtype,
    session_options: settings.device === 'cpu' ? { intraOpNumThreads: 4, interOpNumThreads: 1 } : {},
  });
  const loadMs = performance.now() - then;
  let moonshineTokenizer;
  if (settings.model === 'moonshine') {
    if (!model.model.forward_params.includes('attention_mask')) model.model.forward_params.push('attention_mask');
    moonshineTokenizer = model.tokenizer ?? await api.AutoTokenizer.from_pretrained(settings.model);
  }
  const infer = async (pcm, tokens) => {
    if (!moonshineTokenizer) return model(pcm, { ...opts, max_new_tokens: tokens });
    // The pinned ONNX encoder expects attention_mask. The legacy pipeline
    // neither forwards this waveform mask nor initializes its processor tokenizer.
    const decoded = await model.model.generate({
      input_values: new api.Tensor('float32', pcm, [1, pcm.length]),
      attention_mask: new api.Tensor('int64', new BigInt64Array(pcm.length).fill(1n), [1, pcm.length]),
      max_new_tokens: Math.max(4, Math.min(tokens, Math.ceil(pcm.length / 16000 * 8))),
    });
    return {text:moonshineTokenizer.batch_decode(decoded,{skip_special_tokens:true})[0]};
  };

  const warm = performance.now();
  await infer(new Float32Array(16000), 4);
  const warmMs = performance.now() - warm;
  return { loadMs, warmMs, async decode(pcm) {
    const start = performance.now();
    const res = await infer(pcm, 160);
    const text = res.text.trim();
    return {durationMs: performance.now() - start, text, outcome: text ? 'ok' : 'no-match'};
  }, async close() { await model.dispose(); } };
}

export function wavPCM16(buffer) {
  const dv = new DataView(buffer);
  const str = (at, n) => String.fromCharCode(...new Uint8Array(buffer, at, n));
  if (str(0,4)!=='RIFF' || str(8,4)!=='WAVE') throw Error('Not a WAV');
  let good = false;
  for(let n=12;n+8<=buffer.byteLength;) {
    const bytes=dv.getUint32(n+4,true);
    if(bytes+n+8>buffer.byteLength)throw Error('Truncated WAV chunk');
    if(str(n,4)==='fmt ') {
      good=dv.getUint16(n+8,true)===1 && dv.getUint16(n+10,true)===1 &&
        dv.getUint32(n+12,true)===16000 && dv.getUint16(n+22,true)===16;
    }
    if(str(n,4)==='data') {
      if(!good || bytes%2)throw Error('Expected mono PCM16, 16 kHz');
      const out=new Float32Array(bytes/2);
      for(let j=0;j<out.length;j++)out[j]=dv.getInt16(n+8+j*2,true)/32768;
      return out;
    }
    n+=8+bytes+(bytes%2);
  }
  throw Error('Missing PCM data');
}
