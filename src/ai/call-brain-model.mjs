// Fixed public weight snapshot. No conversation data is sent to this host.
export const CALL_BRAIN_MODEL=Object.freeze({
  model:'onnx-community/gemma-3-1b-it-ONNX',
  revision:'a58439f40017d3b99c7d378ff525e54e0ba08ebf',
  dtype:'q4',
  files:Object.freeze({
    'config.json':1975,'generation_config.json':244,'tokenizer.json':20323013,
    'tokenizer_config.json':2327,'onnx/model_q4.onnx':347363,'onnx/model_q4.onnx_data':859106816,
  }),
});
export const CALL_BRAIN_WASM_MODEL=Object.freeze({
  model:'ggml-org/gemma-3-1b-it-GGUF',revision:'f9c28bcd85737ffc5aef028638d3341d49869c27',dtype:'q4-k-m',
  files:Object.freeze({'gemma-3-1b-it-Q4_K_M.gguf':806058240}),
});
const idFor=model=>model.revision.slice(0,12)+'-'+model.dtype;
const configFor=(model,runtimeBytes)=>Object.freeze({...model,id:idFor(model),
  prefix:'brain-model/'+idFor(model)+'/',
  bytes:Object.values(model.files).reduce((a,b)=>a+b,runtimeBytes)});
export const CALL_BRAIN_BACKENDS=Object.freeze({
  webgpu:configFor(CALL_BRAIN_MODEL,30_000_000),
  wasm:configFor(CALL_BRAIN_WASM_MODEL,30_000_000),
});
export const CALL_BRAIN_PREFIX=CALL_BRAIN_BACKENDS.webgpu.prefix;
export const CALL_BRAIN_REVISION=Object.values(CALL_BRAIN_BACKENDS).map(x=>x.id).join(':');
export const CALL_BRAIN_DOWNLOAD_BYTES=Math.max(...Object.values(CALL_BRAIN_BACKENDS).map(x=>x.bytes));
export const CALL_BRAIN_DOWNLOAD_MB=Math.ceil(CALL_BRAIN_DOWNLOAD_BYTES/1_000_000);

/** Keep the documented Gemma text-only turn delimiters under application control.
 */
export function formatGemmaTurns(messages){
  if(!Array.isArray(messages)||messages.length<2||messages.length>12||
     messages[0]?.role!=='system'||messages.at(-1)?.role!=='user')return null;
  const clean=(content,max)=>typeof content==='string'?content.slice(0,max)
    .replace(/<\/?(?:bos|eos|start_of_turn|end_of_turn|start_of_image|pad|unk)>/gi,'')
    .replace(/<\|[^<>]{1,60}\|>/g,'').trim():'';
  const system=clean(messages[0].content,1800);
  if(!system)return null;
  let formatted='<bos>';
  for(const [index,entry] of messages.slice(1).entries()){
    const expected=index%2===0?'user':'assistant';
    const value=clean(entry?.content,330);
    if(entry?.role!==expected||!value)return null;
    formatted+='<start_of_turn>'+(expected==='user'?'user':'model')+'\n'+
      (index===0?system+'\n\n':'')+value+'<end_of_turn>\n';
  }
  return formatted+'<start_of_turn>model\n';
}

/** Only return conversational text that already contains a complete sentence. */
export function completeGemmaReply(text,{minimumChars=18,limit=2}={}){
  const value=typeof text==='string'?text.trim().replace(/\s+/gu,' '):'';
  if(!value)return null;
  let end=0,count=0;
  // A decimal dot has no separator; common abbreviated Ukrainian words do.
  const abbreviations=/\b(?:млн|млрд|проф|вул|обл|стор|ім|грн|хв)|(?:^|\s)[А-ЯІЇЄҐ]$/u;
  for(const match of value.matchAll(/[.!?…]+[»”")\]]*(?=\s|$)/gu)){
    if(match[0]==='.'&&abbreviations.test(value.slice(0,match.index).split(/\s/u).at(-1)))continue;
    end=match.index+match[0].length;
    if(++count>=limit)break;
  }
  return end>=minimumChars?value.slice(0,end):null;
}
