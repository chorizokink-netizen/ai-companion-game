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
      transform(code,id){if(id.replaceAll('\\','/').endsWith('/src/bootstrap.js'))return code+`\nwindow.testReleaseBundle=${i};\n`;}
    }]});
  }
  let live = dirs[0],networkAvailable=true;
  const prefix='/ai-companion-game/';
  server = createServer(async (req,res) => {
    if(process.env.PWA_DEBUG)console.log('PWA request',req.url);
    if(!networkAvailable){res.destroy();return}
    const url = new URL(req.url,'http://127.0.0.1');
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
  if(process.env.PWA_DEBUG){tab.on('pageerror',console.error);tab.on('console',m=>console.log('PWA browser',m.text()));}
  await tab.goto(url);
  await tab.getByRole('button',{name:'Мені є 18',exact:true}).click();
  await tab.locator('button[data-persona="female"]').click();
  await tab.locator('.companion-canvas[data-avatar-ready="true"] canvas').waitFor();
  await tab.waitForFunction(() => !!navigator.serviceWorker.controller, {timeout:30000});
  const first = await tab.evaluate(() => new Promise(resolve=>{
    const channel=new MessageChannel();
    channel.port1.onmessage=e=>resolve(e.data.id);
    navigator.serviceWorker.controller.postMessage('TYKHO_RELEASE',[channel.port2]);
  }));
  assert.match(first,/^[0-9a-f]{20}$/);
  await tab.waitForFunction(id=>localStorage.getItem('tykho:pwa-release')===id,first);
  assert.equal(await tab.locator('[data-update-notice]').count(),0);
  const avatar={...initialAvatar,gender:'male',hair:'sweep',outfit:'hoodie'};
  const install = await tab.evaluate(async()=>{
    const manifest=await fetch('manifest.webmanifest').then(r=>r.json());
    const plan=JSON.parse(document.getElementById('boot-plan').textContent);
    return {name:manifest.name,display:manifest.display,color:manifest.theme_color,
      appleName:document.querySelector('meta[name=apple-mobile-web-app-title]').content,
      appleBar:document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]').content,
      icons:manifest.icons.map(icon=>icon.sizes),models:Object.values(plan.callModels)};
  });
  assert.equal(install.name,'Тихо вдома');
  assert.equal(install.appleName,install.name);
  assert.equal(install.display,'standalone');
  assert.equal(install.color,'#191c18');
  assert.equal(install.appleBar,'black-translucent');
  assert.deepEqual(install.icons,['192x192','512x512']);
  await tab.evaluate(avatar => {
    window.gameInProgress=true;
    localStorage.setItem('tykho:age','true');
    localStorage.setItem('tykho:avatar',JSON.stringify(avatar));
    navigator.serviceWorker.controller.postMessage({type:'TYKHO_AVATAR',avatar:{gender:avatar.gender,hair:avatar.hair,outfit:avatar.outfit}});
  },avatar);
  await tab.waitForFunction(async()=>{
    for(const key of await caches.keys()){
      if(key.startsWith('tykho-release:')&&await (await caches.open(key)).match('/ai-companion-game/.pwa-saved-avatar'))return true;
    }
    return false;
  });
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
  if (process.env.PWA_SCREENSHOT) {
    assert.equal(await notice.isVisible(),true);
    await tab.screenshot({path:process.env.PWA_SCREENSHOT,type:'jpeg',quality:92,animations:'disabled'});
  }
  const results = await tab.evaluate(async models => {
    return Promise.all([...models,'models/call-background.webp'].map(async file => {
      const response=await fetch(file);
      return response.ok && (await response.arrayBuffer()).byteLength>0;
    }));
  },install.models);
  assert.ok(results.every(Boolean), 'both cast models and the backdrop are available offline');
  await tab.reload();
  await tab.waitForFunction(() => !!navigator.serviceWorker.controller);
  await tab.waitForTimeout(500);
  assert.equal(await notice.count(),0);
  const privacy=await context.newPage();
  await privacy.goto(url+'privacy.html');
  assert.match(await privacy.title(),/Політика конфіденційності/);
  console.log('PWA: atomic staged release, active game kept, reopen offline and scene assets OK.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server ? server.close(resolve) : resolve());
  await rm(temp,{recursive:true,force:true});
}
