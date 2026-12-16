import {chromium,devices,expect} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sharp from 'sharp';

const output=process.env.REVIEW_OUTPUT||'status/review/avatars-v10';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4175/';
const assets=process.env.REVIEW_ASSETS;
const order=['wave','front','close-up','three-quarter'];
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
   text=text.replace(marker,marker+'window.__v10Review={api,head};');
   const waves='const pose = fitWave(head, eyeCenter, baseWave);';
   if(text.includes(waves))text=text.replace(waves,waves+'window.__v10Review.fit=pose;');
   const orbit='const view = orbit?.tick(lastOrbit ? now - lastOrbit : 16);';
   if(!text.includes(orbit))throw Error('Dev orbit review hook changed');
   text=text.replace(orbit,orbit+'if(window.__v10Review)window.__v10Review.orbit=view;');
   await route.fulfill({response,body:text});
  });
  await page.goto(url);
  const btn=n=>page.getByRole('button',{name:n,exact:true});
  await btn('Мені є 18').tap();await btn(name).tap();
  await expect(page.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:40000});
  const data={frames:{},expectedMoodSequence:order,productionSha256:bytes&&createHash('sha256').update(bytes).digest('hex')};
  async function mood(name){
   const key=name==='thoughtful'?'thinking':name;
   // The actual call may still report a late greeting state on its first
   // turn. Reassert the chosen review state until the real rig settles.
   for(let tries=0;tries<6;tries++){
    await page.evaluate(m=>window.__v10Review.api.setState(m==='thinking'?'thinking':'idle',{mood:m},false),key);
    try{
     await page.waitForFunction(m=>{
      const h=window.__v10Review.head;
      if(h.moodName!==m||h.getValue('eyeBlinkLeft')>.30||h.getValue('eyeBlinkRight')>.30)return false;
      return ['callJoyV7','callSadV7','callSurpriseV7','callThoughtV7'].every(k=>{
       const status=h.mtAvatar[k];
       return status?.ms.length&&Math.abs(h.getValue(k)-h.mood.baseline[k])<.025;
      });
     },key,{timeout:3500});return;
    }catch(error){
     if(tries===5){
      console.log(await page.evaluate(()=>{const h=window.__v10Review.head;return {mood:h.moodName,isRunning:h.isRunning,
       targets:Object.fromEntries(['callJoyV7','callSadV7','callSurpriseV7','callThoughtV7','eyeBlinkLeft','eyeBlinkRight'].map(k=>[k,[h.getValue(k),h.mood.baseline[k]]]))};}));
      throw error;
     }
    }
   }
  }
  async function capture(frame){
   if(frame==='wave'&&process.env.POSE_PROBE){
     const info=await page.evaluate(()=>{
       const {head,fit}=window.__v10Review;
       const bones={};
       head.armature.traverse(b=>{
         if(!b.isBone||!/^Right(Arm|ForeArm|Shoulder|Hand)/.test(b.name))return;
         const arr=b.position.clone();
         bones[b.name]={parent:b.parent.name,euler:b.rotation.toArray(),local:b.position.toArray(),
           world:b.getWorldPosition(arr).toArray(),q:b.getWorldQuaternion(head.camera.quaternion.clone()).toArray()};
       });
       return {bones,fit,camera:head.camera.position.toArray(),template:head.gestureTemplates['tykho-wave-0']};
     });
     await writeFile(output+'/'+id+'-wave-probe.json',JSON.stringify(info,null,2));
   }
   const evidence=await page.evaluate(frame=>{
    const {head,orbit}=window.__v10Review;
    const r=head.renderer,adaptive=r.getPixelRatio();
    const keys=['callJoyV7','callSadV7','callSurpriseV7','callThoughtV7'];
    window.__v10Restore=adaptive;
    cancelAnimationFrame(head._raf);
    head.isRunning=false;
    const camera=head.camera;
    window.__v10Camera=camera.position.clone();
    head.scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const points=[];
    const waveSide=frame==='wave'?window.__v10Review.waveSide:null;
    const waveSign=waveSide==='Right'?-1:1;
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
        const isWaveHand=frame==='wave'&&isSkin&&pos.getX(i)*waveSign>.682;
        if(isSkin&&pos.getY(i)<1.513&&!isWaveHand)continue;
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
    if(frame==='close-up'){
      // Fill the mobile frame with the face, rather than enlarging a screenshot.
      const distance=bounds().depth;
      camera.position.addScaledVector(back,-distance*.34);
      points.length=0;
      const center=head.objectLeftEye.getWorldPosition(vertex.clone())
        .lerp(head.objectRightEye.getWorldPosition(vertex.clone()),.5);
      head.armature.traverse(mesh=>{
        if(!mesh.isSkinnedMesh||!/^Skin_/.test(mesh.name))return;
        const pos=mesh.geometry.attributes.position;
        for(let i=0;i<pos.count;i++){
          mesh.getVertexPosition(i,vertex).applyMatrix4(mesh.matrixWorld);
          if(Math.abs(vertex.x-center.x)>.076||vertex.y<center.y-.105||vertex.y>center.y+.056||vertex.z<center.z-.049)continue;
          points.push(vertex.clone());
        }
      });
      if(points.length<75)throw Error('Missing close-up face geometry: '+points.length);
    }
    const before=bounds().box;
    const spread=Math.tan(camera.fov*Math.PI/360);
    // Translate the game's real camera in its own plane, preserving pose,
    // angle and shading. An adaptive pull-back is limited to this still.
    for(let i=0;i<5;i++){
      const {box,depth}=bounds();
      const [l,b,u,t]=box;
      const scale=depth*spread;
      if(u-l>(frame==='close-up'?1.63:1.47))camera.position.addScaledVector(back,depth*((u-l)/(frame==='close-up'?1.60:1.44)-1));
      else if(frame==='wave'&&i===0&&u-l<1.27)camera.position.addScaledVector(back,-depth*Math.min(.23,1-(u-l)/1.43));
      camera.position.addScaledVector(right,(l+u)*.5*scale*camera.aspect);
      camera.position.addScaledVector(up,((b+t)*.5-(frame==='close-up'?.12:.24))*scale);
    }
    const after=bounds().box;
    r.setPixelRatio(devicePixelRatio);
    r.render(head.scene,camera);
    const active=Object.fromEntries(keys.map(k=>{
     const s=head.mtAvatar[k];return [k,{weight:s.applied,declared:s.baseline,meshes:s.ms.length,
      influences:s.ms.map((values,i)=>values[s.is[i]])}];
    }));
    let openPalm=null;
    if(frame==='wave'&&head.armature.getObjectByName('Marko_Bare_Nail_Plates')){
      const bonePose=name=>head.armature.getObjectByName('RightHand'+name).getWorldPosition(vertex.clone());
      const wrist=bonePose('');
      const index=bonePose('Index1'),middle=bonePose('Middle1'),pinky=bonePose('Pinky1');
      const normal=index.sub(pinky).cross(middle.sub(wrist)).normalize();
      const direction=camera.position.clone().sub(wrist).normalize();
      const fingers=['Index','Middle','Ring','Pinky'].map(digit=>{
        const a=bonePose(digit+'1'),b=bonePose(digit+'2'),c=bonePose(digit+'3');
        return {digit,upMm:Math.round((c.y-a.y)*1000),bendDegrees:b.clone().sub(a).angleTo(c.sub(b))*180/Math.PI};
      });
      openPalm={cameraDot:normal.dot(direction),fingers};
    }
    const teeth=head.morphs.find(mesh=>/teeth/i.test(mesh.name));
    const dental=teeth?.morphTargetInfluences[teeth.morphTargetDictionary.callSurpriseV7];
    return {mood:head.moodName,active,dental,devicePixelRatio,adaptive,backing:[r.domElement.width,r.domElement.height],
       eyes:{down:head.getValue('eyesLookDown'),up:head.getValue('eyesLookUp'),left:head.getValue('eyeLookOutRight'),right:head.getValue('eyeLookOutLeft')},
       jaw:head.getValue('jawOpen'),framing:{before,after,vertices:points.length},orbitYaw:orbit?.yaw??0,
       wave:frame==='wave'?{
         pose:head.viewName,side:waveSide,openPalm,
         nails:head.armature.getObjectByName('Mira_Bare_Nail_Plates')?.isSkinnedMesh||
                head.armature.getObjectByName('Marko_Bare_Nail_Plates')?.isSkinnedMesh||false,
         rise:head.armature.getObjectByName(waveSide+'Hand').getWorldPosition(vertex).y-
              head.armature.getObjectByName(waveSide+'ForeArm').getWorldPosition(vp).y,
       }:null};
   },frame);
   expect(evidence.devicePixelRatio).toBe(3);
   expect(evidence.backing).toEqual([1170,2532]);
   expect(evidence.dental).toBeLessThan(.035);
   if(frame==='wave'){
    expect(evidence.wave.nails).toBe(true);
    expect(evidence.wave.rise).toBeGreaterThan(.04);
    if(id==='marko'){
      expect(evidence.wave.openPalm?.cameraDot).toBeGreaterThan(.84);
      for(const finger of evidence.wave.openPalm.fingers){
        expect(finger.upMm).toBeGreaterThan(25);
        expect(finger.bendDegrees).toBeLessThan(17);
      }
    }
   }
   if(frame==='three-quarter')expect(Math.abs(evidence.orbitYaw)).toBeGreaterThan(37);
   const [l,b,r,t]=evidence.framing.after;
   expect(Math.abs((l+r)/2)).toBeLessThan(.025);
   expect(l).toBeGreaterThan(-.85);expect(r).toBeLessThan(.85);
   expect(b).toBeGreaterThan(-.70);expect(t).toBeLessThan(.91);
   const pixels=await page.screenshot({type:'png',scale:'device'});
   expect((await sharp(pixels).metadata()).width).toBe(1170);
   expect((await sharp(pixels).metadata()).height).toBe(2532);
   await sharp(pixels).resize(390,844,{kernel:'lanczos3'}).jpeg({quality:94,mozjpeg:true}).toFile(output+'/'+id+'-'+frame+'.jpg');
   data.frames[frame]=evidence;
   await page.evaluate(()=>{
    const h=window.__v10Review.head;h.camera.position.copy(window.__v10Camera);h.camera.updateMatrixWorld(true);
    h.renderer.setPixelRatio(window.__v10Restore);
    h.start();
   });
  }
  await page.waitForFunction(()=>{
    const h=window.__v10Review?.head;
    if(!h?.armature)return false;
    for(const side of ['Left','Right']){
     const hand=h.armature.getObjectByName(side+'Hand'),elbow=h.armature.getObjectByName(side+'ForeArm');
     const tip=h.armature.getObjectByName(side+'HandMiddle4');
     if(!hand||!elbow||!tip)continue;
     const wrist=hand.getWorldPosition(h.camera.position.clone()), elbowPos=elbow.getWorldPosition(wrist.clone());
     const ndc=tip.getWorldPosition(wrist.clone()).project(h.camera);
     if(wrist.y-elbowPos.y>.07&&tip.getWorldPosition(wrist.clone()).y-wrist.y>.052&&Math.abs(ndc.x)<.99&&ndc.y>-.36&&ndc.y<.99){
      window.__v10Review.waveSide=side;return true;
     }
    }
    return false;
  },undefined,{timeout:35000});
  await capture('wave');
  await page.waitForFunction(()=>window.__v10Review?.head.viewName==='head'&&window.__v10Review.head.cameraClock===1000,undefined,{timeout:35000});
  await mood('neutral');
  await page.evaluate(()=>{
   const {head}=window.__v10Review;
   for(const axis of ['bodyRotateX','bodyRotateY','bodyRotateZ','headRotateX','headRotateY','headRotateZ'])head.setFixedValue(axis,0);
  });
  await page.waitForFunction(()=>{
   const {head}=window.__v10Review;
   return ['bodyRotateX','bodyRotateY','bodyRotateZ','headRotateX','headRotateY','headRotateZ']
     .every(k=>Math.abs(head.getValue(k)??0)<.015);
  },undefined,{timeout:10000});
  await capture('front');await capture('close-up');
  await page.evaluate(()=>{
   const {head}=window.__v10Review;
   for(const axis of ['bodyRotateX','bodyRotateY','bodyRotateZ','headRotateX','headRotateY','headRotateZ'])head.setFixedValue(axis,null);
  });
  await mood('neutral');
  const cdp=await page.context().newCDPSession(page);
  const touch=async(type,xy)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:xy?[{x:xy[0],y:xy[1],id:1}]:[]});
  await touch('touchStart',[313,412]);
  for(const x of [295,274,247,216,190,157])await touch('touchMove',[x,412]);
  await page.waitForTimeout(185);
  await touch('touchEnd',null);
  await page.waitForFunction(()=>{const yaw=window.__v10Review.orbit?.yaw??0;return yaw>38&&yaw<50;},undefined,{timeout:13000});
  await capture('three-quarter');
  expect(faults).toEqual([]);
  report.avatars[id]=data;
  await page.close();
 }
 await writeFile(output+'/review.json',JSON.stringify(report,null,2)+'\n');
 console.log('Verified front, three-quarter, close-up and real wave at DPR 3.');
}finally{await browser.close();}
