import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {chromium,devices} from '@playwright/test'
import sharp from 'sharp'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4174/index.html'
const out=process.env.REVIEW_OUT||'status/review/talkinghead-avatars'
const browser=await chromium.launch({args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']})
const vw=390,vh=844
const audit=[]
const delay=ms=>new Promise(r=>setTimeout(r,ms))
try{
  await fs.mkdir(out,{recursive:true})
  for(const name of ['mira','marko'].filter(n=>!process.env.CAST||n===process.env.CAST)){
    const ctx=await browser.newContext({...devices['iPhone 13'],viewport:{width:vw,height:vh},deviceScaleFactor:1,serviceWorkers:'block'})
    const page=await ctx.newPage(),errors=[]
    page.on('pageerror',e=>{errors.push(String(e));console.error('page',name,String(e))})
    page.on('console',m=>{if(['warning','error'].includes(m.type())&&/avatar object|GLTFLoader|GL_INVALID|shader|morph|TypeError|ReferenceError/i.test(m.text())){errors.push(m.text());console.error('console',name,m.text())}})
    await page.route('**/*',route=>{
      const r=new URL(route.request().url()),here=new URL(url)
      // No keys, TTS APIs, profiles, or off-origin fetches in the upstream demo.
      return r.origin===here.origin?route.continue():route.fulfill({status:200,contentType:'application/json',body:'{}'})
    })
    await page.goto(url+'?cast='+name)
    await page.waitForFunction(n=>window.head?.avatar?.url==='/avatars/'+n+'.glb'&&!!window.head?.objectLeftEye,name,{timeout:35000})
    const frames={}
    await page.evaluate(async({w,h})=>{
      const head=window.head,node=head.nodeAvatar,THREE=await import('three')
      // Tile isolation only; this is still the upstream index.html and renderer.
      document.body.appendChild(node)
      Object.assign(node.style,{position:'fixed',inset:'0',width:w+'px',height:h+'px',zIndex:'999999',background:'#3b3534'})
      head.renderer.setPixelRatio(1);head.renderer.setSize(w,h)
      head.camera.aspect=w/h
      head.scene.background=new THREE.Color('#514643')
      head.scene.environmentIntensity=.68
      head.renderer.toneMappingExposure=.92
      head.controls.minDistance=.3
      head.setLighting({lightAmbientIntensity:.82,lightDirectIntensity:1.65,lightDirectColor:0xffecdf})
      head.opt.avatarIdleEyeContact=1;head.opt.avatarSpeakingEyeContact=1
      head.opt.avatarIdleHeadMove=.08;head.opt.avatarSpeakingHeadMove=.08
      window.reframeTalkingHead=(gesture=false)=>{
        const eyes=head.objectLeftEye.getWorldPosition(new THREE.Vector3())
          .add(head.objectRightEye.getWorldPosition(new THREE.Vector3())).multiplyScalar(.5)
        const target=eyes.clone().add(new THREE.Vector3(gesture?.125:0,gesture?-.111:-.090,-.010))
        head.cameraClock=null
        head.camera.fov=gesture?51:38;head.camera.updateProjectionMatrix()
        head.controls.target.copy(target)
        head.camera.position.copy(eyes).add(new THREE.Vector3(gesture?.108:.006,.015,gesture?1.22:.87))
        head.camera.lookAt(target)
        head.controls.update()
      }
      window.reframeTalkingHead()
      head.lookAtCamera(10000)
      window.captureTalkingHead=(gesture=false)=>{
        // Render synchronously at the exact live morph/pose weights.
        window.reframeTalkingHead(gesture)
        head.renderer.render(head.scene,head.camera)
        return head.renderer.domElement.toDataURL('image/png').split(',')[1]
      }
      window.weight=k=>Math.max(0,...(head.mtAvatar[k]?.ms??[]).map((a,i)=>a[head.mtAvatar[k].is[i]]))
      window.audioTest=async()=>{
        const [audio,timing]=await Promise.all([
          fetch('/fixture/english-test.wav').then(r=>r.arrayBuffer()).then(b=>head.audioCtx.decodeAudioData(b)),
          fetch('/fixture/english-test.json').then(r=>r.json())
        ])
        await head.audioCtx.resume()
        if(head.audioCtx.state!=='running')throw Error('Audio context did not start')
        const preprocessing=timing.words.map(w=>head.lipsyncWordsToVisemes(head.lipsyncPreProcessText(w,'en'),'en'))
        // The fixed local voice fixture exercises TalkingHead's reported
        // word mapping, then supplies phoneme timings for the demo WAV.
        // This is the same public speakAudio path a real timed TTS reply uses.
        const cues=[]
        function put(word,key,fraction,length){
          cues.push([key,Math.round(timing.wtimes[word]+timing.wdurations[word]*fraction),
                          Math.round(timing.wdurations[word]*length)])
        }
        put(0,'aa',.05,.82)
        put(1,'nn',0,.19);put(1,'O',.25,.68)
        put(2,'PP',0,.24);put(2,'aa',.28,.44);put(2,'PP',.76,.24)
        put(3,'I',0,.14);put(3,'E',.15,.22);put(3,'nn',.39,.18);put(3,'O',.61,.32)
        put(4,'TH',0,.30);put(4,'E',.32,.32);put(4,'RR',.66,.25)
        const snapshots={},maximum={a:0,o:0,m:0},want={aa:'a',O:'o',PP:'m'}
        let done=false
        return new Promise((resolve,reject)=>{
          const finish=()=>{done=true;resolve({snapshots,maximum,timing,preprocessing,cues})}
          function frame(){
            if(done)return
            for(const [key,tag] of Object.entries(want)){
              const strength=window.weight('viseme_'+key)
              maximum[tag]=Math.max(maximum[tag],strength)
              // Only one readback per pose so capture never consumes the
              // next short consonant's rendering window.
              if(strength>.24&&!snapshots[tag]){
                snapshots[tag]={data:window.captureTalkingHead(),weight:strength}
              }
            }
            requestAnimationFrame(frame)
          }
          try{
            head.speakAudio({audio,...timing,visemes:cues.map(c=>c[0]),vtimes:cues.map(c=>c[1]),vdurations:cues.map(c=>c[2])},{lipsyncLang:'en'})
            requestAnimationFrame(frame);setTimeout(finish,8500)
          }catch(e){reject(e)}
        })
      }
    },{w:vw,h:vh})
    await page.waitForTimeout(2300)
    if(process.env.TALKINGHEAD_GESTURE_ONLY==='1'){
      await page.evaluate(()=>window.head.playGesture('handup',3,false,450))
      await page.waitForTimeout(950)
      const image=await page.evaluate(()=>window.captureTalkingHead(true))
      const buffer=Buffer.from(image,'base64'),m=await sharp(buffer).metadata()
      assert.deepEqual([m.width,m.height],[vw,vh]);assert.deepEqual(errors,[])
      await sharp(buffer).jpeg({quality:91,mozjpeg:true}).toFile(path.join(out,name+'-gesture.jpg'))
      await ctx.close()
      continue
    }
    await page.evaluate(()=>window.head.setFixedValue('mouthSmile',.23,250))
    await page.waitForTimeout(500)
    frames.hello=await page.evaluate(()=>window.captureTalkingHead())
    await page.evaluate(()=>window.head.setFixedValue('mouthSmile',null,220))
    // One click primes the real upstream AudioContext; all voice audio is a
    // local classic-Flite fixture with audible word timings, not an external API.
    await page.mouse.click(10,10)
    const speech=await page.evaluate(()=>window.audioTest())
    if(['a','o','m'].some(k=>!speech.snapshots[k])){
      const retry=await page.evaluate(()=>window.audioTest())
      for(const [k,v] of Object.entries(retry.snapshots))if(!speech.snapshots[k])speech.snapshots[k]=v
    }
    for(const [i,expected] of ['aa','O','PP'].entries())
      assert.ok(speech.preprocessing[i].visemes.includes(expected),speech.timing.words[i]+' did not resolve to '+expected)
    for(const frame of ['a','o','m']){
      assert.ok(speech.snapshots[frame]?.weight>.24,name+' did not apply '+frame+'; '+JSON.stringify(speech.maximum))
      frames[frame]=speech.snapshots[frame].data
    }
    const motion=await page.evaluate(async()=>{
      const h=window.head
      const wait=ms=>new Promise(r=>setTimeout(r,ms))
      let gazeTravel=0, headAimTravel=0
      const gaze=()=>window.weight('eyeLookOutLeft')-window.weight('eyeLookInLeft')
      const start=gaze()
      const headAtStart=h.objectHead.getWorldQuaternion(h.objectHead.quaternion.clone())
      h.lookAt(.90*innerWidth,.51*innerHeight,1900)
      for(let i=0;i<36;i++){
        await wait(42)
        gazeTravel=Math.max(gazeTravel,Math.abs(gaze()-start))
        headAimTravel=Math.max(headAimTravel,headAtStart.angleTo(h.objectHead.getWorldQuaternion(h.objectHead.quaternion.clone())))
      }
      const pupilLayer=h.morphs.find(m=>/Eyes/.test(m.name)&&m.morphTargetDictionary.eyeLookOutLeft!==undefined)
      if(!pupilLayer)throw Error('Eyes do not have a gaze morph')
      // The upstream lookAt routine deliberately randomizes the head/eye
      // split. Separately prove the bound pupil morph really applies.
      h.setFixedValue('eyesRotateY',-.48,180)
      await wait(520)
      const pupilWeight=window.weight('eyeLookInLeft')
      h.setFixedValue('eyesRotateY',null,180)


      h.lookAtCamera(12000)
      h.setMood('happy')
      h.setFixedValue('mouthSmile',.55,320)
      await wait(1700)
      const smile=window.captureTalkingHead()
      const v=h.weight??window.weight
      const smileWeight=v('mouthSmile')+v('mouthSmileLeft')+v('mouthSmileRight')
      h.setFixedValue('mouthSmile',null,220)
      h.setMood('neutral')
      const bone=h.armature.getObjectByName('LeftHand'),arm=h.armature.getObjectByName('LeftForeArm')
      const before=bone.getWorldPosition(bone.position.clone())
      const forearm=arm.getWorldPosition(arm.position.clone()).distanceTo(before)
      h.playGesture('handup',3,false,450)
      await wait(920)
      const after=bone.getWorldPosition(bone.position.clone())
      const newForearm=arm.getWorldPosition(arm.position.clone()).distanceTo(after)
      for(let j=0;j<12&&Math.max(window.weight('eyeBlinkLeft'),window.weight('eyeBlinkRight'))>.48;j++)await wait(36)
      const gesture=window.captureTalkingHead(true)
      let blink=0
      for(let i=0;i<180;i++){
        blink=Math.max(blink,window.weight('eyeBlinkLeft'),window.weight('eyeBlinkRight'))
        if(blink>.5)break
        await wait(38)
      }
      return {gazeTravel,headAimTravel,pupilWeight,blink,smileWeight,forearm,newForearm,handTravel:before.distanceTo(after),smile,gesture}
    })
    frames.smile=motion.smile;frames.gesture=motion.gesture
    for(const [pose,bytes] of Object.entries(frames)){
      const buffer=Buffer.from(bytes,'base64')
      const m=await sharp(buffer).metadata()
      assert.deepEqual([m.width,m.height],[vw,vh])
      await sharp(buffer).jpeg({quality:91,mozjpeg:true}).toFile(path.join(out,name+'-'+pose+'.jpg'))
    }
    const {smile,gesture,...measured}=motion
    const visemes=Object.fromEntries(Object.entries(speech.snapshots).map(([k,v])=>[k,v.weight]))
    assert.ok((motion.gazeTravel>.04||motion.headAimTravel>.06)&&motion.pupilWeight>.22,name+' gaze did not respond: '+JSON.stringify(measured))
    assert.ok(motion.blink>.35,name+' blink not detected: '+motion.blink)
    assert.ok(motion.smileWeight>.12,name+' smile inactive: '+motion.smileWeight)
    assert.ok(motion.handTravel>.04&&Math.abs(motion.forearm-motion.newForearm)<.035,name+' hand movement not connected: '+JSON.stringify(measured))
    assert.deepEqual(errors,[])
    audit.push({name,visemes,timing:speech.timing,cues:speech.cues,englishMapping:speech.preprocessing,...measured})
    await fs.writeFile(path.join(out,'review.json'),JSON.stringify({engine:'TalkingHead e3facf9551020fa19fdbc9d6abb92f223498abb6, upstream index.html',viewport:[vw,vh],audit},null,2)+'\n')
    console.log(name,visemes,measured)
    await ctx.close()
  }
  if(audit.length)await fs.writeFile(path.join(out,'review.json'),JSON.stringify({engine:'TalkingHead e3facf9551020fa19fdbc9d6abb92f223498abb6, upstream index.html',viewport:[vw,vh],audit},null,2)+'\n')
}finally{await browser.close()}
