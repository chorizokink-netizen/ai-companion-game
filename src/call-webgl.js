const support=new WeakMap();

// Three's call renderer needs WebGL 2. A browser may expose the interface
// while policy or GPU settings prevent creating any contexts.
export function hasCallWebGL(doc=globalThis.document){
 if(!doc)return false;
 if(support.has(doc))return support.get(doc);
 let context;
 try{
   const probe=doc.createElement('canvas');
   probe.width=probe.height=1;
   context=probe.getContext('webgl2',{alpha:true,antialias:false,powerPreference:'high-performance'});
 }catch{}
 const supported=Boolean(context);
 support.set(doc,supported);
 try{context?.getExtension('WEBGL_lose_context')?.loseContext();}catch{}
 return supported;
}
