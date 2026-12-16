import {createServer} from 'node:http';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {extname, join} from 'node:path';
import assert from 'node:assert/strict';
import {build} from 'vite';
import {chromium,webkit,devices} from '@playwright/test';
import {initialAvatar} from '../src/content.js';

const temp = await mkdtemp(join(tmpdir(), 'tykho-pwa-'));
const dirs = [join(temp,'first'), join(temp,'second')];
const mime = {'.webp':'image/webp','.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json'};
let browser, server;
try {
  for (const [i,outDir] of dirs.entries()) {
    await build({build:{outDir}, plugins:[{
      name:'release-marker',
      transformIndexHtml(html){return html.replace('</head>',`<meta name="test-release" content="${i}"></head>`);},
      transform(code,id){if(id.replaceAll('\\','/').endsWith('/src/main.jsx'))return code+`\nwindow.testReleaseBundle=${i};\n`;}
    }]});
  }
  let live = dirs[0],networkAvailable=true,catRequests=0;
  const prefix='/ai-companion-game/';
  server = createServer(async (req,res) => {
    if(!networkAvailable){res.destroy();return}
    const url = new URL(req.url,'http://127.0.0.1');
    if(url.pathname.endsWith('/pets/cat-v21.glb'))catRequests++;
    const file = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) || 'index.html' : null;
    if (!file || file.includes('..')) return res.writeHead(404).end();
    try {
      const bytes = await readFile(join(live,file));
      res.writeHead(200,{'content-type':mime[extname(file)]??'application/octet-stream','cache-control':'no-store'}).end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:'+server.address().port+prefix;
  browser = process.env.PWA_BROWSER==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
  const context = await browser.newContext({...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1});
  let tab = await context.newPage();
  await tab.goto(url);
  await tab.waitForFunction(() => !!navigator.serviceWorker.controller, {timeout:30000});
  const first = await tab.evaluate(() => new Promise(resolve=>{
    const channel=new MessageChannel();
    channel.port1.onmessage=e=>resolve(e.data.id);
    navigator.serviceWorker.controller.postMessage('TYKHO_RELEASE',[channel.port2]);
  }));
  assert.match(first,/^[0-9a-f]{20}$/);
  await tab.waitForFunction(id=>localStorage.getItem('tykho:pwa-release')===id,first);
  assert.equal(await tab.locator('[data-update-notice]').count(),0);
  assert.equal(catRequests,0,'new installs do not request the optional cat');
  const avatar={...initialAvatar,gender:'male',hair:'sweep',outfit:'hoodie',face:{nose:.55,age:.4},physique:'full',height:181};
  const optionalOutfit = await tab.evaluate(async()=>{
    const m=await fetch('models/manifest.json?v=21').then(r=>r.json());
    const file=m.characters.man.outfits.hoodie.file;
    const url='models/'+file+'?v='+m.files[file].sha256.slice(0,12);
    const response=await fetch(url);
    if(!response.ok)throw Error('Optional outfit unavailable before update');
    const size=(await response.arrayBuffer()).byteLength;
    return {url,size};
  });
  await tab.evaluate(avatar => {
    window.gameInProgress=true;
    localStorage.setItem('tykho:age','true');
    localStorage.setItem('tykho:avatar',JSON.stringify(avatar));
    navigator.serviceWorker.controller.postMessage({type:'TYKHO_AVATAR',avatar:{gender:avatar.gender,hair:avatar.hair,outfit:avatar.outfit,customFace:true,mature:true}});
  },avatar);
  await tab.waitForFunction(async()=>{
    for(const key of await caches.keys()){
      if(key.startsWith('tykho-release:')&&await (await caches.open(key)).match('/ai-companion-game/.pwa-saved-avatar'))return true;
    }
    return false;
  });
  await tab.evaluate(()=>{
    const roomDesign={style:'modern',decor:['art']};
    localStorage.setItem('tykho:roomDesign',JSON.stringify(roomDesign));
    navigator.serviceWorker.controller.postMessage({type:'TYKHO_ROOM_DESIGN',roomDesign});
  });
  await tab.waitForFunction(async()=>{
    for(const key of await caches.keys())if(key.startsWith('tykho-release:')&&
      await (await caches.open(key)).match('/ai-companion-game/.pwa-room-design'))return true;
    return false;
  });
  await tab.evaluate(()=>{
    localStorage.setItem('tykho:pet',JSON.stringify('ginger'));
    navigator.serviceWorker.controller.postMessage({type:'TYKHO_PET',coat:'ginger'});
  });
  await tab.waitForFunction(async()=>{
    for(const key of await caches.keys())if(key.startsWith('tykho-release:')&&
      (await (await caches.open(key)).match('/ai-companion-game/.pwa-room-pet')))return true;
    return false;
  });
  assert.equal(catRequests,0,'saving a coat does not eagerly request an asset');
  live = dirs[1];
  await tab.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update().then(()=>true));
  await tab.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
  assert.equal(await tab.evaluate(()=>window.gameInProgress),true);
  assert.equal(await tab.locator('meta[name=test-release]').getAttribute('content'),'0');
  assert.equal(await tab.evaluate(()=>window.testReleaseBundle),0);
  // Simulate closing the game and reopening offline after staging.
  await tab.close();
  await new Promise(resolve=>setTimeout(resolve,3000));
  if (process.env.PWA_BROWSER==='webkit') networkAvailable=false;
  else await context.setOffline(true);
  tab = await context.newPage();
  await tab.goto(url);
  assert.equal(await tab.locator('meta[name=test-release]').getAttribute('content'),'1');
  await tab.waitForFunction(()=>window.testReleaseBundle===1);
  const notice = tab.locator('[data-update-notice]');
  await notice.waitFor();
  assert.match(await notice.textContent(), /Оновлено/);
  await tab.locator('.companion-canvas[data-scene-ready="true"] canvas').waitFor({timeout:30000});
  await tab.locator('canvas[data-pet-coat="ginger"]').waitFor({timeout:30000});
  assert.ok(catRequests>0,'selected cat pack staged only after opt-in');
  if (process.env.PWA_SCREENSHOT) {
    assert.equal(await notice.isVisible(),true);
    await tab.screenshot({path:process.env.PWA_SCREENSHOT,type:'jpeg',quality:92,animations:'disabled'});
  }
  const results = await tab.evaluate(async () => {
    const manifest = await fetch('models/manifest.json?v=21').then(r=>r.json());
    const files=[manifest.room.file,manifest.room.lightmap.file,manifest.room.windowView.file,
      manifest.interactionProps.file,manifest.characters.woman.file,
      manifest.characters.woman.outfits[manifest.characters.woman.default.outfit].file,
      manifest.characters.man.file,manifest.characters.man.outfits.hoodie.file,manifest.characters.man.hairStyles.sweep.file,manifest.customization.faceFile,manifest.customization.maleAgeTexture,manifest.pet.file,manifest.roomDesign.decor['cat-bed'].file,manifest.roomDesign.styles.modern,manifest.roomDesign.decor.art.file];
    return Promise.all(files.map(async file => {
      const response = await fetch('models/'+file+'?v='+manifest.files[file].sha256.slice(0,12));
      return response.ok && (await response.arrayBuffer()).byteLength === manifest.files[file].bytes;
    }));
  });
  assert.ok(results.every(Boolean), 'room, props, and default avatar are available offline');
  assert.equal(await tab.evaluate(async ({url})=>{
    const response=await fetch(url);
    return response.ok ? (await response.arrayBuffer()).byteLength : -1;
  },optionalOutfit),optionalOutfit.size,'reused version-matched optional outfit stays offline');
  await tab.reload();
  await tab.waitForFunction(() => !!navigator.serviceWorker.controller);
  await tab.waitForTimeout(500);
  assert.equal(await notice.count(),0);
  const privacy=await context.newPage();
  await privacy.goto(url+'privacy.html');
  assert.match(await privacy.title(),/Політика конфіденційності/);
  console.log('PWA: atomic staged release, active game kept, chosen cat and scene assets OK offline.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server ? server.close(resolve) : resolve());
  await rm(temp,{recursive:true,force:true});
}
