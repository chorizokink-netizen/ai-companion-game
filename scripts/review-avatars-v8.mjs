import {chromium,devices,expect} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sharp from 'sharp';

const output=process.env.REVIEW_OUTPUT||'status/review/avatars-v8';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4175/';
const assets=process.env.REVIEW_ASSETS;
const order=['happy','sad','surprised','thoughtful'];
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const report={viewport:[390,844],devicePixelRatio:3,renderedBacking:[1170,2532],deliveredDimensions:[390,844],
  source:assets?'Production GLBs in the running Vite game':'Source GLBs in the running Vite game',avatars:{}};

try{
 for(const [id,name] of [['mira','Міра'],['marko','Марко']]){
  if(process.env.REVIEW_CAST&&process.env.REVIEW_CAST!==id)continue;
  const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,locale:'uk-UA',serviceWorkers:'block'});
  const faults=[];
  page.on('pageerror',e=>faults.push(String(e)));
  if(process.env.REVIEW_DEBUG)page.on('console',m=>console.log(id,m.type(),m.text()));
  let bytes;
  if(assets){
   bytes=await readFile(assets+'/'+id+'.glb');
   await page.route(/\/avatars\/(?:mira|marko)\.glb(?:\?.*)?$/,route=>route.fulfill({body:bytes,contentType:'model/gltf-binary'}));
  }
  await page.addInitScript(()=>{
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}});
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
      resume(){},getVoices(){return [{lang:'uk-UA'}]},cancel(){},speak(u){if(u.volume===0)return;u.onstart?.();setTimeout(()=>u.onend?.(),240)},
    }});
  });
  await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
   const response=await route.fetch();
   const marker='bridge.current = api;';
   let text=await response.text();
   if(!text.includes(marker))throw Error('Dev review hook changed');
   text=text.replace(marker,marker+'window.__v8Review={api,head};');
   await route.fulfill({response,body:text});
  });
  await page.goto(url);
  const btn=n=>page.getByRole('button',{name:n,exact:true});
  await btn('Мені є 18').tap();await btn(name).tap();
  await expect(page.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:40000});
  await page.waitForFunction(()=>window.__v8Review?.head.viewName==='head'&&window.__v8Review.head.cameraClock===1000,undefined,{timeout:35000});
  const data={frames:{},expectedMoodSequence:order,productionSha256:bytes&&createHash('sha256').update(bytes).digest('hex')};
  async function mood(name){
   const key=name==='thoughtful'?'thinking':name;
   await page.evaluate(m=>window.__v8Review.api.setState(m==='thinking'?'thinking':'idle',{mood:m},false),key);
   await page.waitForFunction(m=>{
    const h=window.__v8Review.head;
    if(h.moodName!==m||h.getValue('eyeBlinkLeft')>.30||h.getValue('eyeBlinkRight')>.30)return false;
    return ['callJoyV7','callSadV7','callSurpriseV7','callThoughtV7'].every(k=>{
     const status=h.mtAvatar[k];
     return status?.ms.length&&Math.abs(h.getValue(k)-h.mood.baseline[k])<.025;
    });
   },key,{timeout:18000});
  }
  async function capture(frame){
   const evidence=await page.evaluate(()=>{
    const {head}=window.__v8Review;
    const r=head.renderer,adaptive=r.getPixelRatio();
    const keys=['callJoyV7','callSadV7','callSurpriseV7','callThoughtV7'];
    window.__v8Restore=adaptive;
    cancelAnimationFrame(head._raf);
    head.isRunning=false;
    const camera=head.camera;
    window.__v8Camera=camera.position.clone();
    head.scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const points=[];
    const vertex=camera.position.clone();
    const right=camera.position.clone().setFromMatrixColumn(camera.matrixWorld,0);
    const up=camera.position.clone().setFromMatrixColumn(camera.matrixWorld,1);
    const back=camera.position.clone().setFromMatrixColumn(camera.matrixWorld,2);
    head.armature.traverse(mesh=>{
      if(!mesh.isSkinnedMesh||!mesh.geometry?.attributes.position)return;
      const isSkin=/^(?:Skin_|Male_Body|Female_Body)/.test(mesh.name);
      const isHair=/hair|bob|crop|fiber|fibre|scalp|groom|nape|lock|cheekveil/i.test(mesh.name);
      if(!isSkin&&!isHair)return;
      const pos=mesh.geometry.attributes.position;
      for(let i=0;i<pos.count;i++){
        if(isSkin&&pos.getY(i)<1.513)continue;
        mesh.getVertexPosition(i,vertex);
        points.push(vertex.clone().applyMatrix4(mesh.matrixWorld));
      }
    });
    if(points.length<500)throw Error('Missing evaluated head silhouette');
    const vp=camera.position.clone(),cp=camera.position.clone();
    function bounds(){
      camera.updateMatrixWorld(true);
      const window=[Infinity,Infinity,-Infinity,-Infinity];
      let z=0;
      for(const point of points){
        vp.copy(point).project(camera);
        cp.copy(point).applyMatrix4(camera.matrixWorldInverse);
        z-=cp.z;
        window[0]=Math.min(window[0],vp.x);window[1]=Math.min(window[1],vp.y);
        window[2]=Math.max(window[2],vp.x);window[3]=Math.max(window[3],vp.y);
      }
      return {box:window,depth:z/points.length};
    }
    const before=bounds().box;
    const spread=Math.tan(camera.fov*Math.PI/360);
    // Translate the game's real camera in its own plane, preserving pose,
    // angle and shading. An adaptive pull-back is limited to this still.
    for(let i=0;i<5;i++){
      const {box,depth}=bounds();
      const [l,b,u,t]=box;
      const scale=depth*spread;
      if(u-l>1.47)camera.position.addScaledVector(back,depth*((u-l)/1.44-1));
      camera.position.addScaledVector(right,(l+u)*.5*scale*camera.aspect);
      camera.position.addScaledVector(up,((b+t)*.5-.24)*scale);
    }
    const after=bounds().box;
    r.setPixelRatio(devicePixelRatio);
    r.render(head.scene,camera);
    const active=Object.fromEntries(keys.map(k=>{
     const s=head.mtAvatar[k];return [k,{weight:s.applied,declared:s.baseline,meshes:s.ms.length,
      influences:s.ms.map((values,i)=>values[s.is[i]])}];
    }));
    const teeth=head.morphs.find(mesh=>/teeth/i.test(mesh.name));
    const dental=teeth?.morphTargetInfluences[teeth.morphTargetDictionary.callSurpriseV7];
    return {mood:head.moodName,active,dental,devicePixelRatio,adaptive,backing:[r.domElement.width,r.domElement.height],
       eyes:{down:head.getValue('eyesLookDown'),up:head.getValue('eyesLookUp'),left:head.getValue('eyeLookOutRight'),right:head.getValue('eyeLookOutLeft')},
       jaw:head.getValue('jawOpen'),framing:{before,after,vertices:points.length}};
   });
   expect(evidence.devicePixelRatio).toBe(3);
   expect(evidence.backing).toEqual([1170,2532]);
   if(evidence.mood==='surprised')expect(evidence.dental).toBeGreaterThan(.9);
   else expect(evidence.dental).toBeLessThan(.035);
   const [l,b,r,t]=evidence.framing.after;
   expect(Math.abs((l+r)/2)).toBeLessThan(.025);
   expect(l).toBeGreaterThan(-.82);expect(r).toBeLessThan(.82);
   expect(b).toBeGreaterThan(-.70);expect(t).toBeLessThan(.91);
   const pixels=await page.screenshot({type:'png',scale:'device'});
   expect((await sharp(pixels).metadata()).width).toBe(1170);
   expect((await sharp(pixels).metadata()).height).toBe(2532);
   await sharp(pixels).resize(390,844,{kernel:'lanczos3'}).jpeg({quality:94,mozjpeg:true}).toFile(output+'/'+id+'-'+frame+'.jpg');
   data.frames[frame]=evidence;
   await page.evaluate(()=>{
    const h=window.__v8Review.head;h.camera.position.copy(window.__v8Camera);h.camera.updateMatrixWorld(true);
    h.renderer.setPixelRatio(window.__v8Restore);
    h.start();
   });
  }
  await mood('neutral');
  await page.evaluate(()=>{
   const {head}=window.__v8Review;
   for(const axis of ['bodyRotateX','bodyRotateY','bodyRotateZ','headRotateX','headRotateY','headRotateZ'])head.setFixedValue(axis,0);
  });
  await page.waitForFunction(()=>{
   const {head}=window.__v8Review;
   return ['bodyRotateX','bodyRotateY','bodyRotateZ','headRotateX','headRotateY','headRotateZ']
     .every(k=>Math.abs(head.getValue(k)??0)<.015);
  },undefined,{timeout:10000});
  await capture('front');
  await page.evaluate(()=>{
   const {head}=window.__v8Review;
   for(const axis of ['bodyRotateX','bodyRotateY','bodyRotateZ','headRotateX','headRotateY','headRotateZ'])head.setFixedValue(axis,null);
  });
  for(const name of order){await mood(name);await capture('mood-'+name);}
  expect(faults).toEqual([]);
  report.avatars[id]=data;
  await page.close();
 }
 await writeFile(output+'/review.json',JSON.stringify(report,null,2)+'\n');
 console.log('Verified centered silhouettes and four real TalkingHead moods at DPR 3 for both avatars.');
}finally{await browser.close();}
