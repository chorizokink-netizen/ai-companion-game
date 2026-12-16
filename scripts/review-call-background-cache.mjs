/** Verify an actual PWA update with the previous room stills already cached. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,devices,expect} from '@playwright/test';
import {callBackdrop} from '../src/call-backdrop.js';

const previous=process.env.PREVIOUS_DIST,newDist=process.env.NEXT_DIST||'dist';
if(!previous)throw Error('Set PREVIOUS_DIST to the earlier production build');
const route='/ai-companion-game/';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css',
 '.webp':'image/webp','.json':'application/json','.webmanifest':'application/manifest+json'};
let live=resolve(previous),browser;
const serve=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(!url.pathname.startsWith(route))return res.writeHead(404).end();
 const path=decodeURIComponent(url.pathname.slice(route.length))||'index.html';
 if(path==='worker-probe.html')return res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'}).end('<!doctype html><title>Call asset cache check</title>');
 if(path.includes('..'))return res.writeHead(404).end();
 try{
   const bytes=await readFile(resolve(live,path));
   res.writeHead(200,{'content-type':mime[extname(path)]??'application/octet-stream','cache-control':'no-store'}).end(bytes);
 }catch{res.writeHead(404).end();}
});

const revised=[['female',12],['female',19],['male',19]].flatMap(([gender,hour])=>{
 const room=callBackdrop(gender,hour);
 return [[`backgrounds/${room.id}.webp`,room.regular],[`backgrounds/${room.id}@3x.webp`,room.large]];
});
const plan=async dir=>{
 const page=await readFile(resolve(dir,'index.html'),'utf8');
 return JSON.parse(page.match(/<script id="boot-plan" type="application\/json">(.*?)<\/script>/s)[1]);
};
const sha=b=>createHash('sha256').update(b).digest('hex');
const [oldPlan,nextPlan]=await Promise.all([plan(previous),plan(newDist)]);
const rows=[];
for(const [oldPath,freshPath] of revised){
 const old=oldPlan.callBackdrops[oldPath];
 const fresh=nextPlan.callBackdrops[freshPath];
 const oldHash=sha(await readFile(resolve(previous,oldPath)));
 const newHash=sha(await readFile(resolve(newDist,freshPath)));
 assert(old&&fresh&&old!==fresh&&oldHash!==newHash);
 assert(fresh.endsWith('?v='+newHash.slice(0,12)));
 rows.push({old,fresh,oldHash,newHash});
}
const workerRelease=page=>page.evaluate(()=>new Promise(resolve=>{
 const channel=new MessageChannel();
 channel.port1.onmessage=event=>resolve(event.data.id);
 navigator.serviceWorker.controller.postMessage('TYKHO_RELEASE',[channel.port2]);
}));
const fetchAndHash=(page,files)=>page.evaluate(async names=>Promise.all(names.map(async name=>{
 const r=await fetch(name);
 if(!r.ok)throw Error('Room fetch failed: '+name);
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer()))]
   .map(n=>n.toString(16).padStart(2,'0')).join('');
})),files);

try{
 await new Promise(resolve=>serve.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+serve.address().port+route;
 browser=await chromium.launch({args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 const context=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,locale:'uk-UA',timezoneId:'UTC'});
 let page=await context.newPage();
 await page.goto(url+'worker-probe.html');
 await page.evaluate(()=>navigator.serviceWorker.register('./sw.js'));
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const oldRelease=await workerRelease(page);
 assert.deepEqual(await fetchAndHash(page,rows.map(r=>r.old)),rows.map(r=>r.oldHash));
 await page.waitForFunction(async files=>(await Promise.all(files.map(file=>caches.match(file)))).every(Boolean),rows.map(r=>r.old));

 live=resolve(newDist);
 await page.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration()).update();});
 await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting);
 assert.equal(await workerRelease(page),oldRelease,'old session must not switch mid-call');
 await page.close();

 // A reload cannot force a worker update mid-call. Once the old clients
 // close, give activation a chance before reopening a new client.
 for(let attempt=0;;attempt++){
   await delay(250*(attempt+1));
   page=await context.newPage();
   await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
   await page.goto(url);
   const current=await page.evaluate(()=>{
     const plan=document.getElementById('boot-plan');
     return plan?Object.values(JSON.parse(plan.textContent).callBackdrops??{}):[];
   });
   if(rows.every(r=>current.includes(r.fresh)))break;
   await page.close();
   if(attempt===7)throw Error('New room release did not activate after closing its clients');
 }
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const newRelease=await workerRelease(page);
 assert.notEqual(newRelease,oldRelease);
 assert.equal(await page.evaluate(async old=>(await Promise.all(old.map(p=>caches.match(p)))).some(Boolean),rows.map(r=>r.old)),false,'stale room WebPs must not migrate');

 const requests=[];
 page.on('request',req=>{if(req.url().includes('/backgrounds/'))requests.push(req.url());});
 await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
 await page.getByRole('button',{name:'Міра',exact:true}).tap();
 const surface=page.locator('[data-call-backdrop="mira-day"][data-avatar-ready="true"]');
 await expect(surface.locator('canvas')).toBeVisible({timeout:40000});
 const picture=surface.locator('.talking-head-room');
 await picture.evaluate(el=>el.decode());
 const rendered=await picture.evaluate(el=>el.currentSrc);
 assert.equal(rendered,new URL(rows[1].fresh,url).href);
 assert(!requests.some(request=>rows.some(row=>request===new URL(row.old,url).href)));
 assert.deepEqual(await fetchAndHash(page,rows.map(r=>r.fresh)),rows.map(r=>r.newHash));
 await page.waitForFunction(async files=>(await Promise.all(files.map(file=>caches.match(file)))).every(Boolean),rows.map(r=>r.fresh));
 await context.setOffline(true);
 assert.deepEqual(await fetchAndHash(page,rows.map(r=>r.fresh)),rows.map(r=>r.newHash));

 console.log(JSON.stringify({oldRelease,newRelease,staleFilesSeeded:rows.length,oldImagesMigrated:false,
   liveGameBackground:rendered.slice(url.length),verifiedNewOnlineAndOffline:rows.map(r=>({url:r.fresh,sha256:r.newHash}))},null,2));
}finally{
 await browser?.close();
 if(serve.listening)await new Promise(resolve=>serve.close(resolve));
}
