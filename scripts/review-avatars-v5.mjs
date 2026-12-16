import {chromium, devices, expect} from '@playwright/test';
import {mkdir, readFile, writeFile} from 'node:fs/promises';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4175/';
const output=process.env.REVIEW_OUTPUT||'status/review/avatars-v5';
const angles=[['front',0,0],['left-three-quarter',-45,0],['right-profile',60,0],['above',32,20]];
if(process.env.REVIEW_DIAGNOSTIC) angles.push(['full-side',90,0],['rear',165,15],['below',-35,-20]);
await mkdir(output,{recursive:true});
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],
});
const results={viewport:[390,844],angles:angles.map(([name,yaw,pitch])=>({name,yaw,pitch})),avatars:{}};
try{
 for(const [id,name] of [['mira','Міра'],['marko','Марко']]){
  const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:1,locale:'uk-UA',serviceWorkers:'block'});
  const errors=[];
  if(process.env.REVIEW_ASSETS){
    await page.route(/\/avatars\/(?:mira|marko)\.glb(?:\?.*)?$/,async route=>{
      const file=new URL(route.request().url()).pathname.split('/').pop();
      await route.fulfill({body:await readFile(process.env.REVIEW_ASSETS+'/'+file),contentType:'model/gltf-binary'});
    });
  }
  page.on('pageerror',e=>errors.push(String(e)));
  if(process.env.REVIEW_DEBUG)page.on('console',m=>console.log(id,m.type(),m.text()));
  await page.addInitScript(()=>{
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}});
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
      resume(){},getVoices(){return [{lang:'uk-UA'}]},cancel(){},speak(u){if(u.volume===0)return;u.onstart?.();setTimeout(()=>u.onend?.(),240)},
    }});
  });
  // Expose an orbit inspector on the real game canvas only in this test
  // request. No game code, lights, materials, scene, or model is replaced.
  await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
    const response=await route.fetch();
    const marker='head.scene.background = new Color';
    const js=await response.text();
    if(!js.includes(marker))throw Error('Missing dev scene instrumentation marker');
    await route.fulfill({response,body:js.replace(marker,'window.__avatarV5Review = head; '+marker)});
  });
  await page.goto(url);
  const button=n=>page.getByRole('button',{name:n,exact:true});
  await button('Мені є 18').tap();
  await button(name).tap();
  await expect(page.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:40000});
  await page.waitForFunction(()=>{
    const h=window.__avatarV5Review;
    return h?.viewName==='head'&&h.cameraClock===1000&&['eyeBlinkLeft','eyeBlinkRight'].every(k=>(h.getValue(k)??0)<.1);
  },undefined,{timeout:35000});
  const data=await page.evaluate(({raster})=>{
    const h=window.__avatarV5Review;
    const c=h.controls;
    const avatarBox=h.renderer.domElement.getBoundingClientRect();
    const materials=[];
    h.armature.traverse(o=>{if(o.isMesh&&o.material)materials.push([o.name,o.material.type,o.material.alphaTest,o.material.transparent,o.material.map?.colorSpace]);});
    const bone=h.armature.getObjectByName('Head');
    const pivot=bone.getWorldPosition(c.target.clone());
    pivot.y=c.target.y+.015;
    window.__avatarV5Orbit={pivot,offset:h.camera.position.clone().sub(c.target).multiplyScalar(1.19)};

    const adaptiveBacking=h.renderer.getPixelRatio();
    // Freeze only the capture instant. Diagnostic raster settings do not
    // change the lighting, material, animation rig, or production performance.
    cancelAnimationFrame(h._raf);
    h.isRunning=false;
    if(raster)h.renderer.setPixelRatio(raster);
    return {adaptiveBacking,pivot:pivot.toArray(),start:h.camera.position.toArray(),target:c.target.toArray(),dpr:h.renderer.getPixelRatio(),width:avatarBox.width,height:avatarBox.height,
      direct:h.lightDirect.color.getHexString(),intensity:h.lightDirect.intensity,materials};
  },{raster:Number(process.env.REVIEW_RASTER)||0});
  for(const [frame,yaw,pitch] of angles){
    const pose=await page.evaluate(({yaw,pitch})=>{
      const h=window.__avatarV5Review,c=h.controls,state=window.__avatarV5Orbit;
      const rad=Math.PI/180,offset=state.offset.clone(),up=offset.clone().set(0,1,0);
      offset.applyAxisAngle(up,yaw*rad);
      const screenRight=offset.clone().cross(up).normalize();
      offset.applyAxisAngle(screenRight,pitch*rad);
      h.camera.position.copy(state.pivot).add(offset);
      c.target.copy(state.pivot);
      c.update();
      h.camera.updateMatrixWorld();
      h.renderer.render(h.scene,h.camera);
      return h.camera.position.toArray();
    },{yaw,pitch});
    await page.screenshot({path:output+'/'+id+'-'+frame+'.jpg',type:'jpeg',quality:94,scale:'css'});
    (data.frames??={})[frame]=pose;
  }
  expect(errors).toEqual([]);
  results.avatars[id]=data;
  await page.close();
 }
 await writeFile(output+'/review.json',JSON.stringify(results,null,2)+'\n');
 console.log('Captured game portraits:',output);
}finally{await browser.close()}
