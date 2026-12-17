import test from 'node:test';
import assert from 'node:assert/strict';
import {connectNeural,createNeuralReceiver,isNeuralWave,neuralSettings,playNeuralMedia} from './call-neural.js';

const config=neuralSettings('https://192.168.10.2:8443/render/','long-pair-secret','female');
const settled=()=>new Promise(resolve=>setImmediate(resolve));
function wave(){
 const bytes=new ArrayBuffer(46),head=new DataView(bytes);
 head.setUint32(0,0x52494646);head.setUint32(8,0x57415645);return bytes;
}
test('requires explicit secure opt-in and rejects credentials/mixed content on Pages',()=>{
 assert.equal(neuralSettings('','secret','female'),null);
 for(const source of ['http://10.0.0.3:80','https://q:p@user-pc.example','https://pc.example/path?q=1','https://pc.example/#token'])
  assert.throws(()=>neuralSettings(source,'long-pair-secret','female'));
 assert.throws(()=>neuralSettings('https://pc.example','short','female'));
 assert.deepEqual(config,{endpoint:'https://192.168.10.2:8443/render',mode:'paired',token:'long-pair-secret'});
 assert.deepEqual(neuralSettings('https://pc.example/live.m3u8?lease=keep','', 'male'),{mode:'feed',endpoint:'https://pc.example/live.m3u8?lease=keep',gender:'male'});
});
test('hosts explicit exact companion WAV only, then releases the session; no third origin or credentials',async()=>{
 const calls=[];
 const fetchImpl=async(url,request)=>{
  calls.push({url,request});
  if(request.method==='DELETE')return {ok:true};
  return {ok:true,json:async()=>url.endsWith('/audio')?{clipUrl:'/media/clip.m3u8'}:{id:'session-12345',playlistUrl:'/media/idle.m3u8'}};
 };
 assert.equal(isNeuralWave(wave()),true);
 assert.equal(isNeuralWave(new ArrayBuffer(44)),false);
 assert.equal(isNeuralWave(new ArrayBuffer(2_000_001)),false);
 const session=await connectNeural(config,'male',{fetchImpl});
 assert.equal(session.playlist,'https://192.168.10.2:8443/media/idle.m3u8');
 assert.equal(await session.prepare(new ArrayBuffer(44)),null);
 const audio=wave();
 assert.equal(await session.prepare(audio),'https://192.168.10.2:8443/media/clip.m3u8');
 session.dispose();session.dispose();
 assert.equal(calls.length,3);
 assert.equal(calls[0].url,config.endpoint+'/sessions');
 assert.deepEqual(JSON.parse(calls[0].request.body),{avatar:'marko'});
 assert.equal(calls[1].request.body,audio);
 assert.equal(calls[1].request.headers['Content-Type'],'audio/wav');
 assert.equal(calls[2].request.method,'DELETE');
 assert.ok(calls.every(({request})=>request.headers.Authorization===`Bearer ${config.token}`&&request.credentials==='omit'&&request.cache==='no-store'&&request.redirect==='error'));
});
test('bad media origin releases the host session without connecting to the returned site',async()=>{
 const cleanup=[];
 const fetchImpl=async(url,request)=>{
  cleanup.push([url,request.method]);
  return {ok:true,json:async()=>({id:'session-12345',playlistUrl:'https://third-party.example/live.m3u8'})};
 };
 await assert.rejects(connectNeural(config,'female',{fetchImpl}),/Unexpected media origin/);
 assert.deepEqual(cleanup,[[config.endpoint+'/sessions','POST'],[config.endpoint+'/sessions/session-12345','DELETE']]);
});
test('direct feed is cast-bound, never creates a session, and sends no audio',async()=>{
 const fetchImpl=()=>{throw Error('direct video must not call control API')};
 const direct=neuralSettings('https://pc.example/marko.m3u8','','male');
 assert.equal(await connectNeural(direct,'female',{fetchImpl}),null);
 const session=await connectNeural(direct,'male',{fetchImpl});
 assert.equal(session.playlist,direct.endpoint);
 assert.equal(session.prepare,undefined);
});
test('normal Rocketbox still renders on missing PC; ready video is replaceable per utterance',async()=>{
 const states=[];
 const failed=createNeuralReceiver({config,gender:'female',connect:async()=>{throw Error('network unavailable');},onState:state=>states.push(state)});
 await settled();
 assert.deepEqual(states,['fallback']);assert.equal(failed.prepare(wave()),null);
 failed.stop();states.length=0;
 let reportedLoss,removed=0,uploaded=0,lastRate;
 const idle={},clip={};
 const receiver=createNeuralReceiver({config,gender:'female',idle,clip,onState:state=>states.push(state),
  connect:async()=>({playlist:'https://pc.example/idle.m3u8',dispose(){removed++},prepare:async wav=>{assert.equal(isNeuralWave(wav),true);uploaded++;return 'https://pc.example/clip.m3u8'}}),
  play:async(video,_url,opts)=>{if(video===idle)reportedLoss=opts.onLoss;else{lastRate=opts.rate;assert.equal(video,clip);}return {stop(){}}}});
 assert.equal(receiver.prepare(wave()),null);
 await settled();
 assert.equal(receiver.canPrepare(),true);
 const response=await receiver.prepare(wave(),{rate:1.04});
 assert.equal(uploaded,1);assert.equal(lastRate,1.04);assert.deepEqual(states,['ready','speaking']);
 response.finish();reportedLoss();
 assert.deepEqual(states,['ready','speaking','ready','fallback']);
 assert.equal(receiver.prepare(wave()),null);
 receiver.stop();assert.equal(removed,1);
});
test('video must decode a moving frame, and decoder/network error restores the previous layer',async()=>{
 class FakeVideo extends EventTarget{
  paused=true;currentTime=0;videoWidth=0;volume=1;
  canPlayType(){return 'probably'}
  async play(){this.paused=false;queueMicrotask(()=>{this.videoWidth=140;this.dispatchEvent(new Event('playing'))})}
  pause(){this.paused=true}
  removeAttribute(){this.src=''}
  load(){}
 }
 const video=new FakeVideo(),events=[];
 const playback=await playNeuralMedia(video,'https://pc.example/play.m3u8',{onLoss:()=>events.push('fallback')});
 assert.ok(playback);assert.equal(video.muted,true);assert.equal(video.playsInline,true);
 assert.equal(video.crossOrigin,'anonymous');assert.equal(video.volume,0);
 video.muted=false;video.volume=1;video.dispatchEvent(new Event('volumechange'));
 assert.equal(video.muted,true);assert.equal(video.volume,0);
 video.dispatchEvent(new Event('error'));
 assert.deepEqual(events,['fallback']);assert.equal(video.src,'');
 const idle=new FakeVideo();
 const idleLoop=await playNeuralMedia(idle,'https://pc.example/idle.m3u8',{repeat:true,onLoss:()=>events.push('idle closed')});
 idle.currentTime=2;idle.dispatchEvent(new Event('ended'));
 assert.equal(idle.currentTime,0);assert.equal(idle.paused,false);
 assert.deepEqual(events,['fallback']);idleLoop.stop();
 const noFrames=new FakeVideo();noFrames.play=()=>new Promise(()=>{});
 assert.equal(await playNeuralMedia(noFrames,'https://pc.example/play.m3u8',{timeout:10}),null);
});

test('waits for the renderer to finish warming before asking the HLS decoder for idle',async()=>{
 let polls=0,played=0,ready,removed=0;
 const opened=new Promise(resolve=>ready=resolve);
 const receiver=createNeuralReceiver({config,gender:'female',onState:ready,
   connect:async()=>({playlist:'https://pc.example/idle.m3u8',dispose(){removed++},check:async()=>++polls>=2}),
   play:async()=>{played++;assert.equal(polls,2);return {}}});
 assert.equal(played,0);
 assert.equal(await opened,'ready');
 receiver.stop();assert.equal(removed,1);
});
