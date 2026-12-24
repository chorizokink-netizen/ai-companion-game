// Track real open HTTP media responses, including early disconnects.
// A client can abort a range request during asynchronous stat(), before the
// server attaches its response handlers; do not leak a phantom active path.
export function nativeRequestLedger(emit){
 const active=new Map();
 let id=0;
 return {
  begin(source,range,req,res){
   const requestId=++id;
   if(req.aborted||res.destroyed||res.writableEnded){emit({t:Date.now(),event:'abandoned',source,range,requestId,activePaths:active.size});return false;}
   let closed=false;
   const finish=outcome=>{
    if(closed)return;closed=true;res.removeListener('finish',done);res.removeListener('close',gone);
    const count=(active.get(source)||1)-1;
    if(count)active.set(source,count);else active.delete(source);
    emit({t:Date.now(),event:'close',source,range:null,requestId,outcome,activePaths:active.size});
   };
   const done=()=>finish('finished'),gone=()=>finish('closed');
   active.set(source,(active.get(source)||0)+1);
   res.once('finish',done);res.once('close',gone);
   emit({t:Date.now(),event:'start',source,range,requestId,activePaths:active.size});
   // Defensively balance any already-destroyed response.
   if(req.aborted||res.destroyed||res.writableEnded){finish('abandoned');return false;}
   return true;
  },
 };
}
