// ONNX Runtime for Web does not expose Emscripten's linear memory as a public
// JS option. Observe the actual memory at initialization, never JS heap or RSS.
export function createPiperHeapMeter(){
  let memory=null, tracking=false;
  const saved=new Map();
  function observe(result,imports){
    const instance=result instanceof WebAssembly.Instance?result:result?.instance;
    const values=[...Object.values(instance?.exports??{}),...Object.values(imports??{}).flatMap(namespace=>Object.values(namespace??{}))];
    const found=values.find(value=>value instanceof WebAssembly.Memory);
    if(found)memory=found;
  }
  function start(){
    if(tracking)return false;
    tracking=true;
    for(const name of ['instantiate','instantiateStreaming']){
      const original=WebAssembly[name];
      if(typeof original!=='function')continue;
      const hook=function(...args){
        const result=Reflect.apply(original,this,args);
        void Promise.resolve(result).then(value=>{try{observe(value,args[1]);}catch{}},()=>{});
        return result;
      };
      try{WebAssembly[name]=hook;saved.set(name,{original,hook});}catch{}
    }
    return true;
  }
  function stop(){
    for(const [name,{original,hook}] of saved)if(WebAssembly[name]===hook)WebAssembly[name]=original;
    saved.clear();tracking=false;
  }
  function bytes(){try{return memory?.buffer.byteLength??null;}catch{return null;}}
  return {start,stop,bytes};
}
