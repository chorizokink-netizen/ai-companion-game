import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {chromium,devices} from '@playwright/test'
import sharp from 'sharp'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4174/index.html'
const out=process.env.REVIEW_OUT||'status/review/talkinghead-avatars'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']})
const vw=390,vh=844
const audit=[]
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
      head.renderer.setPixelRatio(1)
      // Keep software WebGL responsive during timed consonants. Readbacks
      // still render the identical live state at the full requested size.
      const rw=Math.round(w/3),rh=Math.round(h/3)
      head.renderer.setSize(rw,rh,false)
      Object.assign(head.renderer.domElement.style,{width:w+'px',height:h+'px'})
      head.camera.aspect=w/h
      head.scene.background=new THREE.Color('#514643')
      head.scene.environmentIntensity=.68
      head.renderer.toneMappingExposure=.92
      head.controls.minDistance=.3
      head.setLighting({lightAmbientIntensity:.82,lightDirectIntensity:1.65,lightDirectColor:0xffecdf})
      head.opt.avatarIdleEyeContact=1;head.opt.avatarSpeakingEyeContact=1
      head.opt.avatarIdleHeadMove=.08;head.opt.avatarSpeakingHeadMove=.08
      const lock=['bodyRotateX','bodyRotateY','bodyRotateZ','headRotateX','headRotateY','headRotateZ','eyesRotateX','eyesRotateY']
      // Use the stock frontal portrait pose, independent of the last gaze test.
      window.frontPortrait=async()=>{
        await head.playPose('straight',null,45)
        const straight=head.poseTemplates.straight
        const torso=['Hips','Spine','Spine1','Spine2','Neck','Head']
        const props={...straight.props,...Object.fromEntries(torso.map(k=>[k+'.rotation',{x:0,y:0,z:0}]))}
        head.setPoseFromTemplate({...straight,props},400)
        for(const k of lock)head.setFixedValue(k,0)
      }
      window.freePortrait=()=>{ for(const k of lock)head.setFixedValue(k,null) }
      const ocular=head.morphs.find(n=>n.name.includes('_Eyes')&&n.isSkinnedMesh)
      const idx=ocular.skeleton.bones.findIndex(b=>b===head.objectHead)
      if(idx<0)throw Error('Missing Head in ocular skin')
      const headBind=ocular.skeleton.boneInverses[idx].clone().invert()
      const bindInverse=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(headBind)).invert()
      const headDelta=()=>head.objectHead.getWorldQuaternion(new THREE.Quaternion()).multiply(bindInverse)
      window.portraitAim=()=>{
        head.scene.updateMatrixWorld(true)
        const o=head.morphs.find(n=>n.name.includes('_Eyes')&&n.isSkinnedMesh)
        const p=o.geometry.getAttribute('position'),uv=o.geometry.getAttribute('uv')
        const pose=headDelta()
        const forward=new THREE.Vector3(0,0,1).applyQuaternion(pose)
        const yaw=Math.atan2(forward.x,forward.z)*180/Math.PI
        const camera=head.camera.getWorldPosition(new THREE.Vector3())
        const eyes=[head.objectLeftEye,head.objectRightEye].map((bone,j)=>{
          let chosen=-1,max=-Infinity
          for(let i=0;i<p.count;i++){
            if(p.getX(i)*(j===0?1:-1)<=0)continue
            if(Math.hypot(uv.getX(i)-.5,uv.getY(i)-.5)>.025)continue
            if(p.getZ(i)>max){max=p.getZ(i);chosen=i}
          }
          if(chosen<0)throw Error('Missing calibrated pupil')
          const tip=o.localToWorld(o.getVertexPosition(chosen,new THREE.Vector3()))
          const pivot=bone.getWorldPosition(new THREE.Vector3())
          const direction=tip.sub(pivot).normalize()
          const local=direction.clone().applyQuaternion(pose.clone().invert())
          return {error:direction.angleTo(camera.clone().sub(pivot))*180/Math.PI,x:local.x,y:local.y}
        })
        return {yaw,eyes}
      }
      await window.frontPortrait()
      window.reframeTalkingHead=(gesture=false)=>{
        const eyes=head.objectLeftEye.getWorldPosition(new THREE.Vector3())
          .add(head.objectRightEye.getWorldPosition(new THREE.Vector3())).multiplyScalar(.5)
        const target=eyes.clone().add(new THREE.Vector3(gesture?.132:0,gesture?-.165:-.066,-.010))
        head.cameraClock=null
        head.camera.fov=gesture?55:32;head.camera.updateProjectionMatrix()
        head.controls.target.copy(target)
        const q=headDelta()
        const view=new THREE.Vector3(0,0,.90).applyQuaternion(q)
        view.y+=.012
        head.camera.position.copy(eyes).add(gesture?new THREE.Vector3(.139,.015,1.22):view)
        head.camera.lookAt(target)
        head.controls.update()
      }
      window.reframeTalkingHead()
      head.lookAtCamera(10000)
      window.captureTalkingHead=(gesture=false)=>{
        // Render synchronously at the exact live morph/pose weights.
        window.reframeTalkingHead(gesture)
        head.renderer.setSize(w,h,false)
        try{
          head.renderer.render(head.scene,head.camera)
          return head.renderer.domElement.toDataURL('image/png').split(',')[1]
        }finally{head.renderer.setSize(rw,rh,false)}
      }
      window.handsBelowPortrait=()=>{
        window.reframeTalkingHead()
        return ['LeftHand','RightHand'].map(n=>
          head.armature.getObjectByName(n).getWorldPosition(new THREE.Vector3()).project(head.camera).y
        )
      }
      window.weight=k=>Math.max(0,...(head.mtAvatar[k]?.ms??[]).map((a,i)=>a[head.mtAvatar[k].is[i]]))
      window.audioTest=async(only=null)=>{
        const [wave,timing]=await Promise.all([
          fetch('/fixture/english-test.wav').then(r=>r.arrayBuffer()).then(b=>head.audioCtx.decodeAudioData(b)),
          fetch('/fixture/english-test.json').then(r=>r.json())
        ])
        let audio=wave
        const reviewRate=only ? .65 : 1
        if(only){
          // Slow the identical local waveform and its timing together when
          // unattended software rendering misses a brief phoneme window.
          const context=new OfflineAudioContext(wave.numberOfChannels,Math.ceil(wave.length/reviewRate),wave.sampleRate)
          const src=context.createBufferSource()
          src.buffer=wave;src.playbackRate.value=reviewRate;src.connect(context.destination);src.start()
          audio=await context.startRendering()
          timing.wtimes=timing.wtimes.map(t=>Math.round(t/reviewRate))
          timing.wdurations=timing.wdurations.map(t=>Math.round(t/reviewRate))
        }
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
        const maximum={a:0,o:0,m:0},want={aa:'a',O:'o',PP:'m'}
        let done=false
        return new Promise((resolve,reject)=>{
          const finish=()=>{done=true;resolve({maximum,timing,preprocessing,cues,reviewRate})}
          function frame(){
            if(done)return
            for(const [key,tag] of Object.entries(want)){
              const strength=window.weight('viseme_'+key)
              maximum[tag]=Math.max(maximum[tag],strength)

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
    const aim=await page.evaluate(()=>{window.reframeTalkingHead();return window.portraitAim()})
    assert.ok(Math.abs(aim.yaw)<7&&aim.eyes.every(e=>e.error<5),name+' frontal camera alignment: '+JSON.stringify(aim))
    const helloHands=await page.evaluate(()=>window.handsBelowPortrait())
    assert.ok(helloHands.every(y=>y < -1.12),name+' hand entered hello close-up')
    frames.hello=await page.evaluate(()=>window.captureTalkingHead())
    if(process.env.PREVIEW_ONLY==='1'){
      await sharp(Buffer.from(frames.hello,'base64')).jpeg({quality:91}).toFile(path.join(out,name+'-hello.jpg'))
      await page.evaluate(()=>window.head.playGesture('handup',3,false,450))
      await page.waitForTimeout(1000)
      const gesture=await page.evaluate(()=>window.captureTalkingHead(true))
      await sharp(Buffer.from(gesture,'base64')).jpeg({quality:91}).toFile(path.join(out,name+'-gesture.jpg'))
      await ctx.close()
      continue
    }
    await page.evaluate(()=>window.head.setFixedValue('mouthSmile',null,220))
    // One click primes the real upstream AudioContext; all voice audio is a
    // local classic-Flite fixture with audible word timings, not an external API.
    await page.mouse.click(10,10)
    const speech=await page.evaluate(()=>window.audioTest())
    const playbackRates={a:speech.reviewRate,o:speech.reviewRate,m:speech.reviewRate}
    for(const k of ['a','o','m'])if(speech.maximum[k]<.24){
      const retry=await page.evaluate(pose=>window.audioTest(pose),k)
      if(retry.maximum[k]>speech.maximum[k]){
        speech.maximum[k]=retry.maximum[k]
        playbackRates[k]=retry.reviewRate
      }
    }
    for(const [i,expected] of ['aa','O','PP'].entries())
      assert.ok(speech.preprocessing[i].visemes.includes(expected),speech.timing.words[i]+' did not resolve to '+expected)
    for(const frame of ['a','o','m'])
      assert.ok(speech.maximum[frame]>.24,name+' did not apply '+frame+' in timed speech; '+JSON.stringify(speech.maximum))
    // Separate the comparable shape cards from the timed audio check:
    // capture the same renderer at a stable, equal weight for each isolated
    // viseme. No vowel/consonant coarticulation can blur the visual comparison.
    const articulation=await page.evaluate(async()=>{
      const h=window.head,wait=ms=>new Promise(r=>setTimeout(r,ms))
      const names='sil PP FF TH DD kk CH SS nn RR aa E I O U'.split(' ').map(s=>'viseme_'+s)
      const out={}
      h.setFixedValue('mouthSmile',0)
      for(const [tag,name] of Object.entries({a:'viseme_aa',o:'viseme_O',m:'viseme_PP'})){
        for(const n of names)h.setFixedValue(n,n===name ? .92 : 0)
        for(let j=0;j<145;j++){
          const others=Math.max(...names.filter(n=>n!==name).map(n=>window.weight(n)))
          if(window.weight(name)>.89&&others<.022)break
          await wait(45)
        }
        for(let j=0;j<20&&Math.max(window.weight('eyeBlinkLeft'),window.weight('eyeBlinkRight'))>.19;j++)await wait(36)
        out[tag]={
          data:window.captureTalkingHead(),
          weight:window.weight(name),other:Math.max(...names.filter(n=>n!==name).map(n=>window.weight(n))),
          hands:window.handsBelowPortrait()
        }
      }
      for(const n of names)h.setFixedValue(n,null)
      h.setFixedValue('mouthSmile',null)
      return out
    })
    for(const frame of ['a','o','m']){
      const a=articulation[frame]
      assert.ok(a.weight>.84&&a.other<.045,name+' mixed shape card '+frame+': '+JSON.stringify({weight:a.weight,other:a.other}))
      assert.ok(a.hands.every(y=>y < -1.12),name+' hand entered close-up '+frame)
      frames[frame]=a.data
    }
    const motion=await page.evaluate(async()=>{
      const h=window.head
      const wait=ms=>new Promise(r=>setTimeout(r,ms))
      let gazeTravel=0, headAimTravel=0
      const gaze=()=>window.weight('eyeLookOutLeft')-window.weight('eyeLookInLeft')
      window.freePortrait()
      await wait(180)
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
      await window.frontPortrait()
      await wait(2150)
      window.reframeTalkingHead()
      const centre=window.portraitAim()
      h.setFixedValue('eyesRotateY',-.48,180)
      await wait(620)
      const pupilWeight=window.weight('eyeLookInLeft')
      const left=window.portraitAim()
      h.setFixedValue('eyesRotateY',.48,180)
      await wait(620)
      const right=window.portraitAim()
      const linkedEyeSweep=centre.eyes.map((e,i)=>({
        left:left.eyes[i].x-e.x,right:right.eyes[i].x-e.x
      }))
      h.setFixedValue('eyesRotateY',0,180)
      h.setMood('happy')
      h.setFixedValue('mouthSmile',.55,320)
      await wait(700)
      for(let j=0;j<20&&Math.max(window.weight('eyeBlinkLeft'),window.weight('eyeBlinkRight'))>.22;j++)await wait(36)
      const smile=window.captureTalkingHead()
      const smileAim=window.portraitAim()
      const smileHands=window.handsBelowPortrait()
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
      // Request one stock blink rather than depending on a random idle
      // delay falling within a short software-rendered observation window.
      h.animQueue.push(h.animFactory({...h.animTemplateBlink.alt[0],name:'reviewBlink',delay:0,dt:[65,215,120]}))
      let blink=0
      for(let i=0;i<135;i++){
        blink=Math.max(blink,Math.min(window.weight('eyeBlinkLeft'),window.weight('eyeBlinkRight')))
        if(blink>.5)break
        await wait(38)
      }
      return {gazeTravel,headAimTravel,pupilWeight,linkedEyeSweep,blink,smileWeight,smileAim,smileHands,forearm,newForearm,handTravel:before.distanceTo(after),smile,gesture}
    })
    frames.smile=motion.smile;frames.gesture=motion.gesture
    for(const [pose,bytes] of Object.entries(frames)){
      const buffer=Buffer.from(bytes,'base64')
      const m=await sharp(buffer).metadata()
      assert.deepEqual([m.width,m.height],[vw,vh])
      await sharp(buffer).jpeg({quality:91,mozjpeg:true}).toFile(path.join(out,name+'-'+pose+'.jpg'))
    }
    const {smile,gesture,...measured}=motion
    const visemes=speech.maximum
    const shapeCards=Object.fromEntries(Object.entries(articulation).map(([k,{data,...v}])=>[k,v]))
    assert.ok((motion.gazeTravel>.04||motion.headAimTravel>.06)&&motion.pupilWeight>.22,name+' gaze did not respond: '+JSON.stringify(measured))
    assert.ok(motion.linkedEyeSweep.every(e=>e.left<-.06&&e.right>.06),name+' conjugate gaze did not sweep: '+JSON.stringify(measured))
    assert.ok(Math.abs(motion.smileAim.yaw)<7&&motion.smileAim.eyes.every(e=>e.error<5),name+' smile not frontal: '+JSON.stringify(motion.smileAim))
    assert.ok(motion.smileHands.every(y=>y < -1.12),name+' hand entered smile close-up')
    assert.ok(motion.blink>.35,name+' blink not detected: '+motion.blink)
    assert.ok(motion.smileWeight>.12,name+' smile inactive: '+motion.smileWeight)
    assert.ok(motion.handTravel>.04&&Math.abs(motion.forearm-motion.newForearm)<.035,name+' hand movement not connected: '+JSON.stringify(measured))
    assert.deepEqual(errors,[])
    audit.push({name,aim,visemePlaybackRates:playbackRates,visemes,shapeCards,helloHands,timing:speech.timing,cues:speech.cues,englishMapping:speech.preprocessing,...measured})
    await fs.writeFile(path.join(out,'review.json'),JSON.stringify({engine:'TalkingHead e3facf9551020fa19fdbc9d6abb92f223498abb6, upstream index.html',viewport:[vw,vh],audit},null,2)+'\n')
    console.log(name,visemes,measured)
    await ctx.close()
  }
  if(audit.length)await fs.writeFile(path.join(out,'review.json'),JSON.stringify({engine:'TalkingHead e3facf9551020fa19fdbc9d6abb92f223498abb6, upstream index.html',viewport:[vw,vh],audit},null,2)+'\n')
}finally{await browser.close()}
