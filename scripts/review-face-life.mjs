/** Capture consecutive real avatar draws while the normal call UI plays a Piper WAV.
 * Playback uses the server's own createCallVoice payload over /api/call/turn; the
 * review hook observes the renderer without setting any expression or audio clock.
 *
 * Start Vite with --mode review. Set FACE_FIXTURES to the folder containing
 * mira.json, marko.json, and optional mira-letters.json / marko-letters.json.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4231/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/face-life');
const fixtureDir=resolve(process.env.FACE_FIXTURES||'/tmp/facelife-piper');
const endpoint='https://face-life-review.example.test';
const viewport={width:390,height:844},dpr=3;
const castList=[['mira','female'],['marko','male']].filter(([cast])=>!process.env.FACE_CAST||process.env.FACE_CAST===cast);
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const phonemes=[['а','a','aa'],['о','o','O'],['у','u','U'],['і','i','I'],['м','m','PP'],['п','p','PP'],['в','v','FF'],['ф','f','FF']];
const selected=['aa','O','U','I','PP','FF'];
const fixtures={};
const results={browser:'Chromium iPhone 13 viewport emulation (not physical iPhone)',viewport:[390,844],dpr,
 capture:'Live call WebGL draws and the actual CSS-cover room image; overlays omitted. No manually set poses or held audio clock.',
 voice:'Real Ukrainian Piper production createCallVoice payloads replayed unchanged in the normal NDJSON call-turn envelope.',casts:{}};
await mkdir(output,{recursive:true});
for(const [cast] of castList){
 const main=JSON.parse(await readFile(resolve(fixtureDir,cast+'.json'),'utf8'));
 const other=await readFile(resolve(fixtureDir,cast+'-letters-repeat.json'),'utf8').catch(error=>{
   if(error.code!=='ENOENT')throw error;
   return readFile(resolve(fixtureDir,cast+'-letters.json'),'utf8');
 }).then(JSON.parse,error=>{if(error.code==='ENOENT')return null;throw error});
 const unpack=item=>{
   if(!item)return null;
   const voice=item.voice??item.payload??item;
   const text=item.text??voice.text;
   assert(voice.engine==='piper'&&voice.audio?.base64&&voice.audio.mimeType==='audio/wav'&&voice.durationMs>1000);
   assert.equal(typeof text,'string','Piper fixture must preserve the exact spoken sentence');
   const wav=Buffer.from(voice.audio.base64,'base64');
   assert.equal(wav.toString('ascii',0,4),'RIFF');
   assert.equal(wav.toString('ascii',8,12),'WAVE');
   return {voice,text,cueWindows:item.cueWindows??item.letterWindows??item.windows??null,
     wavSha256:sha256(wav),wavBytes:wav.length};
 };
 fixtures[cast]=[unpack(main),unpack(other)].filter(Boolean);
}
const browser=await chromium.launch({
 executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',
 args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
});
async function open(cast,gender){
 const page=await browser.newPage({...devices['iPhone 13'],viewport,screen:viewport,deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 const errors=[],turns=[];
 page.on('pageerror',err=>errors.push(String(err)));
 page.on('console',m=>{if(/(?:avatar failed|THREE.WebGLProgram: Shader Error)/i.test(m.text()))errors.push(m.text())});
 await page.addInitScript(({endpoint})=>{
   Date.prototype.getHours=()=>19;
   localStorage.setItem('tykho:call-server',JSON.stringify(endpoint));
   window.__portraitProfileSettings={ratio:1,fixed:true,idleProbe:true};
   // The optional browser greeting is not part of this fixture. Use a no-audio
   // stub only for that system TTS, not for the actual server WAV path below.
   Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}});
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[],resume(){},cancel(){},speak(line){
     setTimeout(()=>line.onstart?.(),0);setTimeout(()=>line.onend?.(),80);
   }}});
   const state=window.__faceCapture={armed:false,frames:[],audio:null,starts:[],head:null};
   const nativeStart=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){
     const result=nativeStart.apply(this,args);
     if(state.armed&&this.buffer&&Math.abs(this.buffer.duration*1000-state.durationMs)<100){
       state.head.renderer.setPixelRatio(3);
       state.audio={ctx:this.context,start:Math.max(this.context.currentTime,Number(args[0])||0),duration:this.buffer.duration};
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
     if(!state.armed||!state.audio||state.frames.length>=115||canvas.width!==1170||canvas.height!==2532)return;
     const audioMs=(state.audio.ctx.currentTime-state.audio.start)*1000;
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
 },{endpoint});
 await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
   const response=await route.fetch({maxRetries:2}),source=await response.text();
   const marker=/canvas\.__callExpression\s*=\s*expression\s*;/;
   assert(marker.test(source),'Review frame hook could not find the real renderer');
   await route.fulfill({response,body:source.replace(marker,match=>match+' window.__faceLifeCaptureFrame?.(head,canvas,node,now);')});
 });
 let caseIndex=0;
 await page.route(endpoint+'/**',async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   const headers={'access-control-allow-origin':new URL(url).origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'Content-Type, Authorization, X-Memory-Key'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(path==='/api/call/warm')return route.fulfill({status:202,headers,json:{ok:true}});
   if(path==='/api/health')return route.fulfill({status:200,headers,json:{ok:true,mode:'live'}});
   assert.equal(path,'/api/call/turn');
   assert.equal(req.method(),'POST');
   const body=req.postDataJSON();
   assert.equal(body.adultConfirmed,true);
   assert.equal(body.companion.gender,gender);
   assert.equal(body.language,'uk');
   const spoken=body.opening?null:fixtures[cast][Math.min(caseIndex++,fixtures[cast].length-1)];
   console.log(cast,'API turn',body.opening?'opening':spoken?.voice.engine);
   turns.push({opening:body.opening,message:body.message,voice:spoken?.voice.engine??null,wavSha256:spoken?.wavSha256??null});
   const payload=[{type:'start',version:1,language:'uk',crisis:false},
     {type:'sentence',seq:0,text:spoken?.text??'Привіт! Як пройшов твій день?',mood:'neutral'},
     ...(spoken?[{...spoken.voice,type:'audio',seq:0}]:[{type:'audio',seq:0,engine:'browser',audio:null,timing:'none',visemes:[]}]),
     {type:'done',sentences:1,mode:'live'}];
   return route.fulfill({status:200,headers,contentType:'application/x-ndjson',body:payload.map(x=>JSON.stringify(x)).join('\n')+'\n'});
 });
 const buttons=name=>page.getByRole('button',{name,exact:true});
 await page.goto(url);
 await buttons('Мені є 18').tap();
 await page.locator('[data-persona="'+gender+'"]').tap();
 const canvas=page.locator('[data-avatar-variant="rb"][data-avatar-ready="true"] canvas');
 await expect(canvas).toBeVisible({timeout:45000});
 console.log(cast,'Rocketbox canvas ready');
 await expect.poll(()=>canvas.evaluate(item=>item.__callHeadFramed),{timeout:22000}).toBe(true);
 await page.locator('.talking-head-room:not([data-room-staged])').evaluate(el=>el.decode());
 const surface=buttons('Керування дзвінком'),menu=page.locator('#clean-call-controls');
 return {page,buttons,canvas,menu,surface,errors,turns};
}
async function run(state,fixture,index){
 const {page,buttons,canvas,surface,menu}=state;
 if(!await menu.isVisible())await surface.tap();
 await buttons('Написати повідомлення').tap();
 const field=page.getByRole('textbox',{name:'Повідомлення під час дзвінка'});
 const line=index?'Повтори, будь ласка, звуки.':'Розкажи мені невеличку історію.';
 await field.evaluate((input,text)=>{
   input.focus();
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,text);
   input.dispatchEvent(new InputEvent('input',{bubbles:true,data:text,inputType:'insertText'}));
   input.dispatchEvent(new Event('change',{bubbles:true}));
 },line);
 await page.evaluate(durationMs=>{
   const c=window.__faceCapture;
   Object.assign(c,{audio:null,durationMs,armed:true,frames:[],starts:[],lastSavedMs:undefined});
 },fixture.voice.durationMs);
 await expect(buttons('Надіслати повідомлення')).toBeEnabled({timeout:4000});
 console.log('Submitting fixture',index,fixture.voice.durationMs);
 await buttons('Надіслати повідомлення').tap();
 await expect.poll(()=>page.evaluate(()=>window.__faceCapture.starts.length),{timeout:22000}).toBeGreaterThan(0);
 console.log('Piper playback started',index);
 await expect.poll(()=>page.evaluate(()=>{const a=window.__faceCapture.audio;return (a.ctx.currentTime-a.start)>a.duration+.10}),{timeout:30000}).toBe(true);
 const data=await page.evaluate(()=>{
   const c=window.__faceCapture;
   c.armed=false;c.head.renderer.setPixelRatio(1);
   return {frames:c.frames.map(x=>x.entry),starts:c.starts};
 });
 console.log('Captured renderer frames',data.frames.length,index, data.frames[0]?.audioMs,data.frames.at(-1)?.audioMs);
 assert(data.frames.length>=6,'Audio path did not present enough real production draws');
 assert(data.frames.every((entry,i)=>!i||entry.frame>data.frames[i-1].frame));
 assert(data.frames.every(entry=>!entry.guard?.cup),'Cup drawn during actual Piper speech');
 return data;
}
function sequence(frames){
 const candidates=[];
 for(let start=200;start<=1100;start+=10){
   const times=Array.from({length:6},(_,i)=>start+i*500);
   const sequence=times.map(target=>{
     const around=frames.filter(x=>Math.abs(x.audioMs-target)<=165);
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
function letterWindows(fixture){
 // The isolated Ukrainian fixture says exactly «А, о, у, і, ма, па, ва, фа»
 // once or repeatedly. Read its aligned track in order, preserving separate
 // acoustic intervals for м, п, в, ф even when their morph target is shared.
 const phrase='а, о, у, і, ма, па, ва, фа';
 const phrases=fixture.text.toLowerCase().split(/[.!?]/u).map(x=>x.trim()).filter(Boolean);
 if(!phrases.length||phrases.some(x=>x!==phrase))return null;
 const track=fixture.voice.talkingHead, intervals={};
 if(!track)return null;
 let scan=0;
 const read=shape=>{
   const i=track.visemes.findIndex((value,i)=>i>=scan&&value==='viseme_'+shape);
   if(i<0)return null;
   const startMs=track.vtimes[i],endMs=startMs+track.vdurations[i];scan=i+1;
   return {startMs,endMs};
 };
 for(const _ of phrases)for(const [letter,,shape] of phonemes){
   const interval=read(shape);
   if(!interval)return null;
   (intervals[letter]??=[]).push(interval);
   if(['м','п','в','ф'].includes(letter)&&!read('aa'))return null;
 }
 return intervals;
}
function windowsFor(fixture,letter){
 const all=fixture.cueWindows??letterWindows(fixture);
 if(!all)return [];
 const item=Array.isArray(all)?all.find(x=>(x.letter??x.label??x.symbol)===letter):all[letter];
 if(!item)return [];
 if(Array.isArray(item))return Array.isArray(item[0])||typeof item[0]==='object'
   ?item.map(x=>Array.isArray(x)?{startMs:x[0],endMs:x[1]}:x)
   :[{startMs:item[0],endMs:item[1]}];
 return [{startMs:item.startMs??item.start,endMs:item.endMs??item.end}];
}
function distanceToWindow(at,w){
 return at<w.startMs?w.startMs-at:at>=w.endMs?at-w.endMs:0;
}
function bestFor(frames,shape,windows=[],exclude=new Set()){
 const distance=x=>windows.length?Math.min(...windows.map(w=>distanceToWindow(x.audioMs,w))):0;
 const candidates=frames.filter(x=>x.mouth?.viseme===shape&&!exclude.has(x.frame)&&distance(x)<=90);
 const score=x=>(x.morphs[shape]??0)-(x.blink??0)*.20-distance(x)/230;
 return candidates.sort((a,b)=>score(b)-score(a))[0]??null;
}

try{
 for(const [cast,gender] of castList){
   const state=await open(cast,gender),castOut={sequential:[],phonemes:[],capture:[],turns:state.turns};
   try{
     let photographed=new Set();
     const repeat=fixtures[cast].length>1?[fixtures[cast].at(-1)]:[];
     for(const [index,fixture] of [...fixtures[cast],...repeat].entries()){
       if(index>=fixtures[cast].length&&photographed.size===phonemes.length)break;
       const data=await run(state,fixture,index);
       castOut.capture.push({fixture:index,text:fixture.text,engine:fixture.voice.engine,timing:fixture.voice.timing,
         wavSha256:fixture.wavSha256,voiceMs:fixture.voice.durationMs,wavBytes:fixture.wavBytes,mediaStarts:data.starts,
         frames:data.frames.length,renderedVisemes:[...new Set(data.frames.map(x=>x.mouth?.viseme))],
         rendererSpeech:data.frames.filter(x=>x.phase==='speaking'||x.guard?.speaking).length,
         ...(fixture.cueWindows?{cueWindows:fixture.cueWindows}:{})});
       if(index===0){
         for(const [i,{target,frame}] of sequence(data.frames).entries())
           castOut.sequential.push({targetAudioMs:target,offsetMs:frame.audioMs-target,
             ...await saveFrame(state.page,cast,'speaking-0'+(i+1),frame,index)});
       }
       const usedFrames=new Set();
       for(const [letter,tag,shape] of phonemes){
         if(photographed.has(letter))continue;
         const windows=windowsFor(fixture,letter);
         if(!windows.length)continue;
         const target=bestFor(data.frames,shape,windows,usedFrames);
         if(!target)continue;
         const interval=windows.slice().sort((a,b)=>distanceToWindow(target.audioMs,a)-distanceToWindow(target.audioMs,b))[0];
         usedFrames.add(target.frame);
         castOut.phonemes.push({letter,shape,interval,cueDistanceMs:distanceToWindow(target.audioMs,interval),...await saveFrame(state.page,cast,'sound-'+tag,target,index)});
         photographed.add(letter);
       }
       if(index===0&&!fixtures[cast].slice(1).length&&!fixture.cueWindows){
         // If only the production viseme payload is available, show its six
         // audited shapes without pretending it differentiates м/п or в/ф.
         for(const shape of selected){
           const target=bestFor(data.frames,shape);
           if(!target)continue;
           castOut.phonemes.push({shape,...await saveFrame(state.page,cast,'viseme-'+shape.toLowerCase(),target,index)});
         }
       }
     }
     // A short isolated sound can fall between software-rendered draws. For
     // vowels, also accept an audited occurrence within the natural utterance,
     // reusing its already-captured sequential image (never fabricate a pose).
     const natural=fixtures[cast][0].voice.talkingHead;
     for(const [letter,,shape] of phonemes.slice(0,4)){
       if(photographed.has(letter)||!natural)continue;
       for(const entry of castOut.sequential){
         if(entry.mouth?.viseme!==shape)continue;
         const i=natural.visemes.findIndex((key,i)=>key==='viseme_'+shape&&
           entry.audioMs>=natural.vtimes[i]&&entry.audioMs<natural.vtimes[i]+natural.vdurations[i]);
         if(i<0)continue;
         castOut.phonemes.push({...entry,letter,shape,cueDistanceMs:0,
           interval:{startMs:natural.vtimes[i],endMs:natural.vtimes[i]+natural.vdurations[i]},
           reusedSequential:true});
         break;
       }
     }
     assert.deepEqual(state.errors,[]);
     results.casts[cast]=castOut;
     await writeFile(resolve(output,'capture-audit.json'),JSON.stringify(results,null,2)+'\n');
   }finally{await state.page.close()}
 }
 console.log('Face-life gallery passed',Object.keys(results.casts));
}finally{await browser.close()}
