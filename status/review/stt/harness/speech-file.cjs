// Alternate real Chromium Web Speech probe: feed only public fixtures via fake
// microphone capture. No generated recognition events or transcript stubs.
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const work=path.resolve(process.argv[2]);
const manifest=JSON.parse(fs.readFileSync(path.join(work,"fixture/corpus.json")));
const {defaultBrowserType,...profile}=devices["iPhone 13"];
const entries=[];
const server=http.createServer((_,res)=>res.end("<!doctype html><meta charset=utf-8><button>Start speech probe</button>"));
(async()=>{
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const origin="http://127.0.0.1:"+server.address().port;
    let version,userAgent,api;
    for(const entry of manifest.entries.slice(0,process.env.PROBE_ONE==="1"?1:20)) {
       const file=path.join(work,"fixture",entry.wav);
       const sha=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
       if(sha!==entry.testWavSha256)throw Error('Incorrect fixture '+entry.id);
       const browser=await chromium.launch({headless:true,
          ...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),
          args:["--no-sandbox","--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream",`--use-file-for-fake-audio-capture=${file}%noloop`,
              // Playwright otherwise uses --mute-audio, which can suppress the media path in some builds.
          ],ignoreDefaultArgs:["--mute-audio"]});
       try {
          version=browser.version();
          const ctx=await browser.newContext({...profile,viewport:{width:390,height:844},locale:"uk-UA",permissions:["microphone"]});
          const page=await ctx.newPage();
          await page.goto(origin);
          const diagnostic=await page.evaluate(()=>{
              return {userAgent:navigator.userAgent,api:(window.SpeechRecognition||window.webkitSpeechRecognition)?.name,secureContext:isSecureContext};
          });
          userAgent=diagnostic.userAgent;api=diagnostic.api;
          await page.evaluate(({sec})=>{
            window.measure=new Promise(resolve=>{
              document.querySelector("button").onclick=()=>{
                const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
                if(!Speech){resolve({outcome:"unavailable",error:"no SpeechRecognition constructor",ms:null});return}
                const rec=new Speech(),t0=performance.now(),events={},transcripts=[];
                let ended=false;
                const end=(outcome,error)=>{
                   if(ended)return;
                   ended=true;clearTimeout(timeout);
                   resolve({outcome,error,eventsMs:events,text:transcripts.join(" "),
                            totalAttemptMs:Math.round(performance.now()-t0),
                            ms:outcome==="ok"&&events.lastFinal!==undefined&&events.speechend!==undefined?
                              Math.max(0,events.lastFinal-events.speechend):null});
                };
                rec.lang="uk-UA"; rec.continuous=true; rec.interimResults=false;
                for(const name of ["start","audiostart","speechstart","speechend","soundstart","soundend","audioend"])rec["on"+name]=()=>{events[name]=Math.round(performance.now()-t0)};
                const timeout=setTimeout(()=>{end(transcripts.length?"ok":"timeout", "bounded capture time");rec.abort()},sec*1000+6000);
                rec.onresult=e=>{
                    for(let i=e.resultIndex;i<e.results.length;i++) if(e.results[i].isFinal) {
                        transcripts.push(e.results[i][0].transcript.trim());events.lastFinal=Math.round(performance.now()-t0);
                    }
                };
                rec.onerror=e=>end(e.error==="no-speech"&&events.audiostart!==undefined?"no-match":"unavailable",e.error);
                rec.onnomatch=()=>end("no-match",null);
                rec.onend=()=>end(transcripts.length?"ok":events.audiostart!==undefined?"no-match":"unavailable",null);
                try{rec.start()}catch(error){end("unavailable",String(error))}
              };
            });
          },{sec:entry.actualAudioSeconds});
          await page.getByRole("button").tap();
          const result=await page.evaluate(()=>window.measure);
          entries.push({id:entry.id,condition:entry.condition,...result});
          console.log(JSON.stringify(entries.at(-1)));
       } finally {await browser.close()}
    }
    fs.writeFileSync(path.join(work,process.env.PROBE_ONE==="1"?"chrome-speech-probe.json":"chromium-speech.json"),JSON.stringify({
       implementation:"Web Speech API",engine:"Chromium",browserVersion:version,lang:"uk-UA",
       cpu:os.cpus()[0]?.model,profile:"Playwright iPhone 13 (390x844/touch/UA only, host CPU)",
       method:"recorded public WAV fixture via Chromium fake microphone capture",
       userAgent,constructor:api,entries},null,2)+"\n");
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>server.close());
