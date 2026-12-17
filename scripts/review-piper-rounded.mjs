/** Review the shipped local Piper path. This replaces only the test reply text,
 * not the player, PCM, speech clock or morphs. Run Vite with --mode review. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4231/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/face-life');
const viewport={width:390,height:844},dpr=3;
const castList=[['mira','female'],['marko','male']].filter(([cast])=>!process.env.FACE_CAST||process.env.FACE_CAST===cast);
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const testLine='Ааа. Оооо. Уууу. Оооо. Уууу. Оля обрала музику. Уранці було прохолодно. Потім виглянуло сонце.';
const prompt='Покажи артикуляцію голосних.';
const results={browser:'Chromium iPhone 13 viewport emulation',viewport:[390,844],dpr,text:testLine,
 voice:'Local production Piper worker from #80; test replaces only the response text',casts:{}};
await mkdir(output,{recursive:true});
const browser=await chromium.launch({
 executablePath:process.env.CHROMIUM_BIN,
 args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
});
async function open(cast,gender){
 const page=await browser.newPage({...devices['iPhone 13'],viewport,screen:viewport,deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 const errors=[];
 page.on('pageerror',err=>errors.push(String(err)));
 page.on('console',m=>{if(/(?:avatar failed|THREE.WebGLProgram: Shader Error)/i.test(m.text()))errors.push(m.text())});
 await page.addInitScript(()=>{
   Date.prototype.getHours=()=>12;
   window.__portraitProfileSettings={ratio:1,fixed:true,idleProbe:true};
   const state=window.__faceCapture={armed:false,frames:[],audio:null,starts:[],head:null};
   const nativeStart=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){
     const result=nativeStart.apply(this,args);
     if(state.armed&&this.buffer&&!state.audio){
       state.head?.renderer.setPixelRatio(3);
       state.audio={ctx:this.context,start:Math.max(this.context.currentTime,Number(args[0])||0),duration:this.buffer.duration};
       const pcm=this.buffer.getChannelData(0),block=Math.round(this.buffer.sampleRate*.01),levels=[];
       for(let i=0;i<pcm.length;i+=block){
         let value=0;for(let j=i;j<Math.min(pcm.length,i+block);j++)value+=pcm[j]*pcm[j];
         levels.push(Math.sqrt(value/Math.min(block,pcm.length-i)));
       }
       state.levels=levels;
       state.starts.push({audioSeconds:this.buffer.duration,at:performance.now(),sampleRate:this.buffer.sampleRate});
     }
     return result;
   };
   const image=document.createElement('canvas'),ctx=image.getContext('2d',{alpha:false});
   const roomCache=document.createElement('canvas'),roomCtx=roomCache.getContext('2d',{alpha:false});
   image.width=roomCache.width=1170;image.height=roomCache.height=2532;
   let roomSrc;
   window.__faceLifeCaptureFrame=(head,canvas,node,now)=>{
     state.head=head;
     if(!state.armed||!state.audio||state.frames.length>=240||canvas.width!==1170||canvas.height!==2532)return;
     const audioMs=canvas.__callMouthProbe?.cue?.audioMs;
     if(!Number.isFinite(audioMs))return;
     if(audioMs<0||audioMs>state.audio.duration*1000||(state.lastSavedMs!==undefined&&audioMs-state.lastSavedMs<24))return;
     state.lastSavedMs=audioMs;
     const room=node.parentElement.querySelector('.talking-head-room:not([data-room-staged])');
     if(!room?.complete||!room.naturalWidth)return;
     const s=Math.max(image.width/room.naturalWidth,image.height/room.naturalHeight);
     const width=room.naturalWidth*s,height=room.naturalHeight*s;
     const ideal=['aa','O','U','I','PP','FF'];
     const entry={frame:canvas.__callRenderedFrames,renderMs:Math.round(now*10)/10,audioMs:Math.round(audioMs),
       room:room.parentElement.dataset.callBackdrop,phase:document.querySelector('main[data-call-phase]')?.dataset.callPhase,
       mouth:canvas.__callMouthProbe,blink:canvas.__callBlink,guard:canvas.__callIdleGuard,
       learned:canvas.__callFaceLife?.motion??null,faceLife:canvas.__callFaceLife??null,
       morphs:Object.fromEntries(ideal.map(shape=>[shape,head.getValue('viseme_'+shape)??0])),
       face:Object.fromEntries(['jawOpen','mouthFunnel','mouthPucker','mouthRollLower','browInnerUp','eyeBlinkLeft','eyeBlinkRight','headRotateX','headRotateY','headRotateZ']
         .map(name=>[name,head.getValue(name)??0]))};
     // Read the just-drawn WebGL buffer before Chromium presents/clears it.
     // The room element uses object-fit: cover centered; reproduce the same
     // paint order with its decoded pixels and the unaltered avatar draw.
     if(room.currentSrc!==roomSrc){
       roomCtx.drawImage(room,(image.width-width)*.5,(image.height-height)*.5,width,height);
       roomSrc=room.currentSrc;
     }
     ctx.drawImage(roomCache,0,0);
     ctx.drawImage(canvas,0,0);
     const save=new Promise((yes,no)=>image.toBlob(blob=>blob?yes(blob):no(Error('Frame encoding failed')),'image/webp',.81));
     state.frames.push({entry,save});
   };
 });
 await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
   const response=await route.fetch({maxRetries:2}),source=await response.text();
   const marker=/canvas\.__callExpression\s*=\s*expression\s*;/;
   assert(marker.test(source),'Review frame hook could not find the real renderer');
   await route.fulfill({response,body:source.replace(marker,match=>match+' window.__faceLifeCaptureFrame?.(head,canvas,node,now);')});
 });
 await page.route(/\/src\/ai\/local-dialog\.js(?:\?.*)?$/,async route=>{
   const response=await route.fetch(),source=await response.text();
   const marker='reply(input){';
   assert(source.includes(marker));
   const replacement=marker+'if(input==='+JSON.stringify(prompt)+')return {text:'+JSON.stringify(testLine)+',reaction:{mood:"surprised"}};';
   await route.fulfill({response,body:source.replace(marker,replacement)});
 });
 const buttons=name=>page.getByRole('button',{name,exact:true});
 await page.goto(url);
 console.log(cast,"page open",page.url());
 await buttons('Мені є 18').tap();
 await page.locator('[data-persona="'+gender+'"]').tap();
 const canvas=page.locator('[data-avatar-variant="rb"][data-avatar-ready="true"] canvas');
 await expect(canvas).toBeVisible({timeout:45000});
 console.log(cast,'Rocketbox canvas ready');
 await expect.poll(()=>canvas.evaluate(item=>item.__callHeadFramed),{timeout:22000}).toBe(true);
 await page.locator('.talking-head-room:not([data-room-staged])').evaluate(el=>el.decode());
 const surface=buttons('Керування дзвінком'),menu=page.locator('#clean-call-controls');
 return {page,buttons,canvas,menu,surface,errors};
}
async function run(state){
 const {page,buttons,surface,menu}=state;
 await surface.tap();
 const marks=()=>page.evaluate(()=>performance.getEntriesByName('tykho:local-voice-start').map(e=>e.detail));
 await expect.poll(async()=> (await marks())[0]?.source,{timeout:20000}).toBe('bundled');
 console.log('Bundled greeting started');
 await page.waitForTimeout(4300);
 if(!await menu.isVisible())await surface.tap();
 await buttons('Написати повідомлення').tap();
 await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(prompt);
 await page.evaluate(()=>Object.assign(window.__faceCapture,{audio:null,armed:true,frames:[],starts:[],lastSavedMs:undefined}));
 await buttons('Надіслати повідомлення').tap();
 await expect.poll(async()=> (await marks())[1]?.source,{timeout:55000}).toBe('piper');
 console.log('Dynamic Piper reply started');
 await page.waitForFunction(()=>window.__faceCapture.starts.length===1,undefined,{timeout:15000});
 await page.waitForFunction(()=>{const a=window.__faceCapture.audio;return !!a&&(a.ctx.currentTime-a.start)>a.duration+.10},undefined,{timeout:35000});
 const data=await page.evaluate(()=>{
   const c=window.__faceCapture;
   c.armed=false;c.head.renderer.setPixelRatio(1);
   return {frames:c.frames.map(x=>x.entry),starts:c.starts,levels:c.levels};
 });
 console.log('Captured',data.frames.length,data.frames.at(-1)?.audioMs,(await marks()).map(m=>m.source));
 assert(data.frames.length>=12);
 const floor=Math.max(.0005,Math.max(...data.levels)*.014),pauses=[];
 for(let i=0;i<data.levels.length;i++){
   if(data.levels[i]>=floor)continue;
   const start=i;while(i<data.levels.length&&data.levels[i]<floor)i++;
   if(i-start>=6)pauses.push([start*10,i*10]);
 }
 data.pauses=pauses;
 const gapFrames=data.frames.filter(entry=>pauses.some(([from,to])=>entry.audioMs>=from+40&&entry.audioMs<to-10));
 const nonNeutral=gapFrames.filter(entry=>entry.mouth.open>.02||entry.face.jawOpen>.01);
 assert(gapFrames.length>=2&&!nonNeutral.length,JSON.stringify({error:'Real quiet must render neutral',pauses,frames:gapFrames.map(x=>[x.audioMs,x.mouth,x.face.jawOpen])}));
 console.log('PCM pauses:',JSON.stringify(pauses),'neutral frames',gapFrames.length);
 assert(data.frames.every((entry,i)=>!i||entry.frame>data.frames[i-1].frame));
 assert(data.frames.every(entry=>!entry.guard?.cup));
 assert(data.frames.every(entry=>entry.faceLife.brows.every(b=>b<.001)),'No elevated brows in declarative surprise');
 return data;
}
function sequence(frames,earliest){
 const candidates=[];
 for(let start=earliest;start<=earliest+1600;start+=10){
   const times=Array.from({length:6},(_,i)=>start+i*500);
   const sequence=times.map(target=>{
     const around=frames.filter(x=>Math.abs(x.audioMs-target)<=180);
     const cost=x=>Math.abs(x.audioMs-target)+(x.mouth?.source==='viseme'?0:90)+(x.learned?.base==='talking'?0:35);
     const best=around.sort((a,b)=>cost(a)-cost(b))[0];
     return best?{target,frame:best,cost:cost(best)}:null;
   });
   if(sequence.some(x=>!x))continue;
   if(sequence.some((x,i)=>i>0&&x.frame.frame<=sequence[i-1].frame.frame))continue;
   const diversity=new Set(sequence.map(x=>x.frame.mouth.viseme)).size;
   const scored=sequence.reduce((sum,x)=>sum+x.cost,0)-diversity*35;
   candidates.push({sequence,scored});
 }
 assert(candidates.length,'No six sampled speaking frames at half-second spacing');
 return candidates.sort((a,b)=>a.scored-b.scored)[0].sequence;
}
async function saveFrame(page,cast,key,frame,index){
 const encoded=await page.evaluate(async frameId=>{
   const record=window.__faceCapture.frames.find(x=>x.entry.frame===frameId);
   if(!record)throw Error('Missing draw '+frameId);
   const blob=await record.save;
   return new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=no;reader.readAsDataURL(blob)});
 },frame.frame);
 const bytes=Buffer.from(encoded.split(',')[1],'base64'),meta=await sharp(bytes).metadata();
 assert.deepEqual([meta.width,meta.height],[1170,2532]);
 const file=cast+'-'+key+'.webp';
 await writeFile(resolve(output,file),bytes);
 console.log(file,frame.frame,frame.audioMs,frame.mouth?.viseme);
 return {file,...frame,bytes:bytes.length,fixture:index,sha256:sha256(bytes)};
}
try{
 for(const [cast,gender] of castList){
   const state=await open(cast,gender);
   try{
     const data=await run(state),sequential=[],phonemes=[];
     for(const [i,{target,frame}] of sequence(data.frames,(data.pauses.filter(([a,b])=>b-a>=130&&a>0)[4]?.[1]??3000)+100).entries())
       sequential.push({targetAudioMs:target,offsetMs:frame.audioMs-target,...await saveFrame(state.page,cast,'speaking-0'+(i+1),frame,0)});
     for(const [letter,tag,shape,channel,min] of [['А','a','aa','jawOpen',0],['О','o','O','mouthFunnel',.56],['У','u','U','mouthPucker',.65]]){
       const sentenceGaps=data.pauses.filter(([a,b])=>b-a>=130&&a>0);
       const indexes=tag==='a'?[0]:tag==='o'?[1,3]:[2,4];
       const inKnownVowel=at=>indexes.some(i=>at>=(sentenceGaps[i-1]?.[1]??0)&&at<(sentenceGaps[i]?.[0]??0));
       const visible=data.frames.filter(x=>inKnownVowel(x.audioMs)&&x.mouth.viseme===shape&&x.morphs[shape]>.62&&x.face[channel]>=min)
         .sort((a,b)=>a.blink-b.blink||b.morphs[shape]-a.morphs[shape]);
       assert(visible.length,cast+' has no rendered '+letter);
       phonemes.push({letter,shape,...await saveFrame(state.page,cast,'sound-'+tag,visible[0],0)});
     }
     assert.deepEqual(state.errors,[]);
     results.casts[cast]={sequential,phonemes,mediaStarts:data.starts,quietRunsMs:data.pauses,
       renderTimeline:data.frames.map(({audioMs,mouth,faceLife})=>({audioMs,viseme:mouth.viseme,strength:mouth.open,
         brow:Math.max(...faceLife.brows),jaw:faceLife.mouthRefinement.jawOpen}))};
     await writeFile(resolve(output,'piper-rounded-audit.json'),JSON.stringify(results,null,2)+'\n');
   }finally{await state.page.close()}
 }
}finally{await browser.close()}
