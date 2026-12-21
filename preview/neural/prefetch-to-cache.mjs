export async function prefetchToCache(url,{store,fetcher,validatedResponse,signal}){
 if(!store||signal?.aborted||(await store.keys(url)).length)return;
 if(signal?.aborted)return;
 const checked=await validatedResponse(await fetcher());
 if(signal?.aborted){await checked.body?.cancel();return;}
 await store.put(url,checked);
}
