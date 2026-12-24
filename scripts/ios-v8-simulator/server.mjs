import {createServer} from 'node:http';
import {createReadStream,appendFileSync} from 'node:fs';
import {stat} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {nativeRequestLedger} from './native-request-ledger.mjs';
const [site,portArg,log]=process.argv.slice(2),root=resolve(site),port=Number(portArg);
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.mp4':'video/mp4','.m4a':'audio/mp4','.webp':'image/webp','.mjs':'application/javascript','.wasm':'application/wasm'};
const ledger=nativeRequestLedger(row=>appendFileSync(log,JSON.stringify(row)+'\n'));
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.replace(/\/$/,'/index.html')));
  if(!path.startsWith(root+sep)){res.writeHead(400).end();return;}
  appendFileSync(log+'.requests',JSON.stringify({t:Date.now(),method:req.method,path:path.slice(root.length),range:req.headers.range||null})+'\n');
  const {size}=await stat(path);
  const headers={'content-type':types[extname(path)]??'application/octet-stream','accept-ranges':'bytes','cache-control':'no-store'};
  const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  let start=0,end=size-1;
  if(range){start=Number(range[1]);end=Math.min(end,range[2]?Number(range[2]):end);if(start>end){res.writeHead(416,{'content-range':`bytes */${size}`}).end();return;}headers['content-range']=`bytes ${start}-${end}/${size}`;}
  if(req.method!=='HEAD'&&path.endsWith('.mp4')){if(!ledger.begin(path.slice(root.length),req.headers.range||null,req,res))return;}
  else if(req.aborted||res.destroyed||res.writableEnded)return;
  res.writeHead(range?206:200,{...headers,'content-length':end-start+1});
  if(req.method==='HEAD'){res.end();return;}
  const stream=createReadStream(path,{start,end});res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res);
 }catch{if(!res.destroyed&&!res.headersSent)res.writeHead(404).end();else res.destroy();}
});
server.listen(port,'127.0.0.1',()=>console.log('READY',port));
