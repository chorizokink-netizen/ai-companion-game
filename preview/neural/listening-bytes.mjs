// At most one compressed, reusable idle state for the current call. A speech
// clip or decoded PCM is never inserted here. Clearing the slot detaches a
// pending request instead of letting it repopulate the next call or pack.
export function listeningBytes(){
 let current=null;
 return {get(key,load){
  if(current?.key===key)return current.pending;
  const entry={key,pending:null};current=entry;
  entry.pending=Promise.resolve().then(load).catch(error=>{if(current===entry)current=null;throw error;});
  return entry.pending;
 },clear(){current=null;}};
}
