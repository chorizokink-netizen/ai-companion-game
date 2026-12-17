/** Paired review on the real call renderer. No model switch ships in the main UI.
 * Build with Vite --mode review and serve via scripts/review-server.mjs.
 * PHOTOREAL_ROUTE=scan PHOTOREAL_MARKO=/path/marko.glb node scripts/review-photoreal.mjs
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {chromium,devices,expect,webkit} from '@playwright/test';
import sharp from 'sharp';

const routeId=process.env.PHOTOREAL_ROUTE||'baseline';
assert(/^[a-z0-9-]+$/.test(routeId));
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/photoreal');
const url=process.env.REVIEW_URL||'http://127.0.0.1:4278/ai-companion-game/';
const useWebKit=process.env.REVIEW_BROWSER==='webkit';
const viewport={width:390,height:844},dpr=3;
const poses=['front','three-quarter','a','smile'];
const args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'];
const browser=useWebKit?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args});
const benchmark=process.env.PHOTOREAL_SKIP_FPS!=='1';
const shots=process.env.PHOTOREAL_FPS_ONLY!=='1';
const selected=process.env.REVIEW_CAST;
const modelLimit=8_000_000;
const report={route:routeId,client:(useWebKit?'Playwright WebKit':'Chromium SwiftShader')+' iPhone 13 profile (not a physical phone)',version:browser.version(),
  viewport,dpr,poseMethod:'Fixed neutral rig; 35-degree camera orbit; viseme_aa or ARKit smile with fixed weights on the same renderer and room',cast:{}};
const castKeys=[['mira','Міра','female',12],['marko','Марко','male',19]];
const digest=b=>createHash('sha256').update(b).digest('hex');
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
const classify=(text)=>/avatar failed|shader error|THREE\.WebGLProgram/i.test(text);

async function launch([cast,name,gender,hour],replacement,{capture}){
 const page=await browser.newPage({...devices['iPhone 13'],viewport,screen:viewport,deviceScaleFactor:capture?dpr:1,
  locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 const errors=[],responses=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(classify(m.text()))errors.push(m.text())});
 const modelPath=new RegExp('/avatars/'+cast+'-rb\\.glb(?:\\?|$)');
 page.on('response',r=>{if(modelPath.test(r.url()))responses.push(r)});
 if(replacement)await page.route(modelPath,route=>route.fulfill({status:200,contentType:'model/gltf-binary',body:replacement}));
 await page.addInitScript(({capture,hour})=>{
  Date.prototype.getHours=()=>hour;
  localStorage.setItem('tykho:call-output',JSON.stringify({volume:0,muted:true,subtitles:false}));
  window.__portraitProfileSettings={ratio:1,fixed:true,split:false,handheld:!capture};
  if(!capture)return;
  window.__photoreal={head:null,canvas:null};
  window.__callEmotionReviewFrame=(head,canvas)=>{window.__photoreal={head,canvas};};
 },{capture,hour});
 try{
  assert((await page.goto(url,{waitUntil:'domcontentloaded'}))?.ok(),'The review app did not load');
  await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
  await page.getByRole('button',{name,exact:true}).tap();
  const scene=page.locator(`[data-call-companion="${gender}"] [data-avatar-variant="rb"][data-avatar-ready="true"]`);
  const canvas=scene.locator('canvas');
  await expect(canvas).toBeVisible({timeout:65000});
  await expect.poll(()=>canvas.evaluate(c=>c.__callHeadFramed),{timeout:45000}).toBe(true);
  if(!capture)await page.waitForFunction(()=>performance.getEntriesByName('tykho:handheld-room-ready').length>0,undefined,{timeout:35000});
  assert.equal(responses.length,1,`Expected exactly one loaded avatar for ${cast}`);
  const data=await responses[0].body();
  if(replacement)assert.equal(digest(data),digest(replacement),'The renderer did not load the candidate bytes');
  assert.deepEqual(errors,[]);
  return {page,canvas,errors,model:{bytes:data.length,sha256:digest(data),asset:new URL(responses[0].url()).pathname}};
 }catch(error){await page.close();throw error}
}

async function makeFrames(cast,kind,replacement){
 const s=await launch(cast,replacement,{capture:true});
 const records={};
 try{
  for(const pose of poses){
   const {uri,morphs,camera}=await s.page.evaluate(async pose=>{
    const {head,canvas}=window.__photoreal;
    if(!canvas)throw Error('Use an app built in review mode');
    const renderer=head.renderer;
    const originalDpr=renderer.getPixelRatio();
    const camera=head.camera.clone();
    const originals=[],used={};
    const armature=head.armature;
    const values=pose==='a'?{viseme_aa:.74}:pose==='smile'?{
     mouthSmileLeft:.56,mouthSmileRight:.56,cheekSquintLeft:.34,cheekSquintRight:.34,eyeSquintLeft:.20,eyeSquintRight:.20
    }:{};
    const bones=[];
    for(const name of ['Hips','Spine','Spine1','Spine2','Neck','Head','LeftEye','RightEye']){
     const bone=armature.getObjectByName(name),rest=head.poseAvatar.props[name+'.quaternion'];
     if(bone&&rest){bones.push([bone,bone.quaternion.clone()]);bone.quaternion.copy(rest);}
    }
    armature.traverse(mesh=>{
     if(!mesh.morphTargetDictionary||!mesh.morphTargetInfluences)return;
     const weights=mesh.morphTargetInfluences;
     originals.push([weights,weights.slice()]);
     weights.fill(0);
     for(const [key,value] of Object.entries(values)){
      const index=mesh.morphTargetDictionary[key];
      if(index===undefined)continue;
      weights[index]=value;used[key]=(used[key]||0)+1;
     }
    });
    try{
     if(pose==='three-quarter'){
      const aim=head.controls.target,dx=camera.position.x-aim.x,dz=camera.position.z-aim.z;
      const a=35*Math.PI/180;
      camera.position.x=aim.x+dx*Math.cos(a)+dz*Math.sin(a);
      camera.position.z=aim.z+dz*Math.cos(a)-dx*Math.sin(a);
      camera.lookAt(aim);
     }
     renderer.setPixelRatio(3);
     camera.updateMatrixWorld(true);
     renderer.setRenderTarget(null);
     renderer.render(head.scene,camera);
     if(canvas.width!==1170||canvas.height!==2532)throw Error('Unexpected framebuffer '+[canvas.width,canvas.height]);
     const backing=document.createElement('canvas');
     backing.width=canvas.width;backing.height=canvas.height;
     const ctx=backing.getContext('2d',{alpha:false});
     ctx.fillStyle='#24282b';ctx.fillRect(0,0,backing.width,backing.height);
     const room=document.querySelector('.talking-head-room:not([data-room-staged])');
     if(room?.complete&&room.naturalWidth){
      const cover=Math.max(backing.width/room.naturalWidth,backing.height/room.naturalHeight);
      const w=room.naturalWidth*cover,h=room.naturalHeight*cover;
      ctx.drawImage(room,(backing.width-w)/2,(backing.height-h)/2,w,h);
     }
     ctx.drawImage(canvas,0,0);
     return {uri:backing.toDataURL('image/png'),morphs:used,camera:{position:camera.position.toArray(),fov:camera.fov}};
    }finally{
     for(const [weights,backup] of originals)for(let i=0;i<weights.length;i++)weights[i]=backup[i];
     for(const [bone,rotation] of bones)bone.quaternion.copy(rotation);
     renderer.setPixelRatio(originalDpr);
    }
   },pose);
   if(pose==='a')assert(morphs.viseme_aa>0,'Missing viseme_aa (A)');
   if(pose==='smile')assert(morphs.mouthSmileLeft>0&&morphs.mouthSmileRight>0,'Missing bilateral smile');
   const file=`${cast[0]}-${kind}-${pose}.webp`;
   const {data,info}=await sharp(Buffer.from(uri.split(',')[1],'base64')).webp({quality:86}).toBuffer({resolveWithObject:true});
   assert.deepEqual([info.width,info.height],[1170,2532]);
   assert(data.length>9000,'Likely empty capture');
   await writeFile(join(output,file),data);
   records[pose]={file,bytes:data.length,sha256:digest(data),morphs,camera};
   console.log(file,info.width,info.height);
  }
  assert.equal(new Set(Object.values(records).map(r=>r.sha256)).size,4,'Four distinct frames required');
  assert.deepEqual(s.errors,[]);
  return {model:s.model,frames:records};
 }finally{await s.page.close()}
}

async function measure(cast,replacement){
 const s=await launch(cast,replacement,{capture:false});
 try{
  const samples=await s.canvas.evaluate(async el=>{
   const out=[];
   for(let i=0;i<5;i++){
    const start=performance.now(),frame=el.__callRenderedFrames;
    await new Promise(resolve=>setTimeout(resolve,1250));
    const ms=performance.now()-start,n=el.__callRenderedFrames-frame;
    out.push({frames:n,ms,fps:n*1000/ms,renderDpr:el.__callRenderMetrics?.dpr});
   }
   return out;
  });
  assert(samples.every(s=>s.renderDpr===1&&s.frames>0));
  assert.deepEqual(s.errors,[]);
  return {model:s.model,samples,medianFPS:+median(samples.map(s=>s.fps)).toFixed(2)};
 }finally{await s.page.close()}
}

try{
 await mkdir(output,{recursive:true});
 for(const cast of castKeys.filter(c=>!selected||selected===c[0])){
  const file=process.env['PHOTOREAL_'+cast[0].toUpperCase()];
  if(routeId!=='baseline'&&!file)continue;
  const replacement=file?await readFile(resolve(file)):null;
  if(replacement)assert(replacement.length<=modelLimit,`${cast[0]} exceeds the 8 MB GLB ceiling: ${replacement.length}`);
  const record=report.cast[cast[0]]={};
  if(shots)record.rocketbox=await makeFrames(cast,'rocketbox',null);
  if(shots&&replacement){
   record.candidate=await makeFrames(cast,routeId,replacement);
   record.pairs={};
   for(const pose of poses){
    const paths=[record.rocketbox.frames[pose],record.candidate.frames[pose]].map(i=>join(output,i.file));
    const halves=await Promise.all(paths.map(path=>sharp(path).toBuffer()));
    const file=`${cast[0]}-${routeId}-vs-rocketbox-${pose}.webp`;
    const info=await sharp({create:{width:2340,height:2532,channels:3,background:'#24282b'}})
     .composite(halves.map((input,i)=>({input,left:i*1170,top:0}))).webp({quality:85}).toFile(join(output,file));
    record.pairs[pose]={file,bytes:info.size,left:'Rocketbox',right:routeId};
   }
  }
  if(benchmark){
   record.rocketboxFPS=await measure(cast,null);
   if(replacement)record.candidateFPS=await measure(cast,replacement);
  }
  await writeFile(join(output,`audit-${routeId}${selected?'-'+selected:''}.json`),JSON.stringify(report,null,2)+'\n');
 }
 assert(Object.keys(report.cast).length>0,'No candidate supplied for the requested route');
}finally{await browser.close()}
