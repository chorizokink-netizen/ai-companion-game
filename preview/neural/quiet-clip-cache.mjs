// A small call-local LRU of verified compressed bytes, not decoded frames.
// Reusing these identities also reuses the parsed packet views in the decoder.
export function quietClipCache(limit=768*1024,maxEntries=5){
  const clips=new Map();
  let total=0;
  return {
    get(key){
      const data=clips.get(key);
      if(data){clips.delete(key);clips.set(key,data);}
      return data;
    },
    put(key,data){
      if(!(data instanceof ArrayBuffer)||data.byteLength>limit||data.byteLength===0)return;
      if(clips.has(key)){total-=clips.get(key).byteLength;clips.delete(key);}
      clips.set(key,data);total+=data.byteLength;
      while(total>limit||clips.size>maxEntries){
        const first=clips.keys().next().value;
        total-=clips.get(first).byteLength;clips.delete(first);
      }
    },
    clear(){clips.clear();total=0;},
  };
}
