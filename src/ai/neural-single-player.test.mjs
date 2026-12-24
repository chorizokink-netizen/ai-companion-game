import test from 'node:test';
import assert from 'node:assert/strict';
import {createSingleNeuralPlayer} from './neural-single-player.mjs';
class Video extends EventTarget{
 dataset={}; readyState=2;videoWidth=540;videoHeight=960;duration=.01;currentTime=0;
 calls=[]; src='';
 play(){this.calls.push('play');return Promise.resolve()}
 pause(){this.calls.push('pause')}
 removeAttribute(k){assert.equal(k,'src');this.src='';this.calls.push('src=empty')}
 load(){assert.equal(this.src,'');this.calls.push('load')}
}
const tick=()=>Promise.resolve();
test('switches with one decoder, unloads before revoking, and releases on abort',async()=>{
 const v=new Video(),p=createSingleNeuralPlayer(v), a=new AbortController();
 const clip=id=>({url:'blob:'+id,release(){assert.equal(v.src,'');v.calls.push('release:'+id)}});
 p.show(clip('first'),{loop:true,signal:a.signal});await tick();assert.equal(v.dataset.front,'true');
 p.show(clip('second'),{loop:true,signal:a.signal});await tick();assert.equal(v.src,'blob:second');
 a.abort();p.reset();assert.deepEqual(v.calls,['play','pause','src=empty','load','release:first','play','pause','src=empty','load','release:second']);
});
test('releases the media on ended before reporting completion',async()=>{
 const v=new Video(),p=createSingleNeuralPlayer(v),calls=[];
 p.show({url:'blob:one',release:()=>calls.push('revoke')},{onEnd:()=>calls.push('end')});await tick();
 v.dispatchEvent(new Event('ended'));assert.deepEqual(calls,['revoke','end']);assert.equal(v.dataset.ready,'false');
});
test('stale readiness and a failed replacement cannot reveal a removed clip',async()=>{
 const v=new Video(),p=createSingleNeuralPlayer(v);let frames=0,failures=0;
 p.show({url:'blob:one'},{onStart:()=>frames++});
 p.show({url:'blob:two'},{onStart:()=>frames++,onFail:()=>failures++});
 v.dispatchEvent(new Event('error'));await tick();
 assert.equal(frames,0);assert.equal(failures,1);assert.equal(v.src,'');
});

test('direct active native URL plays immediately with metadata preload and one sourced element',async()=>{
 const v=new Video(),p=createSingleNeuralPlayer(v);
 v.readyState=0;v.videoWidth=0;v.videoHeight=0;
 let frame;
 v.requestVideoFrameCallback=fn=>{frame=fn;return 7;};
 v.cancelVideoFrameCallback=()=>{};
 let started=0;
 p.show({url:'https://game.test/mira-2/listen.mp4',direct:true},{loop:true,onStart:()=>started++});
 assert.equal(v.preload,'metadata');assert.deepEqual(v.calls,['play']);
 await tick();assert.equal(typeof frame,'function');assert.equal(started,0);
 v.readyState=2;v.videoWidth=1080;v.videoHeight=1920;frame();assert.equal(started,1);
 p.reset();assert.deepEqual(v.calls,['play','pause','src=empty','load']);
});

test('native direct clock is established before src/play, with no redundant setter at normal speed',async()=>{
 const v=new Video(),p=createSingleNeuralPlayer(v);
 let rate=1,defaultRate=1,rateWrites=[];
 Object.defineProperties(v,{playbackRate:{get:()=>rate,set:x=>{rate=x;rateWrites.push(['rate',x,v.src]);}},defaultPlaybackRate:{get:()=>defaultRate,set:x=>{defaultRate=x;rateWrites.push(['default',x,v.src]);}}});
 const play=v.play.bind(v);v.play=()=>{assert.equal(rate,defaultRate);return play();};
 const clip=x=>({url:'https://game.test/mira-2/'+x+'.mp4',direct:true});
 p.show(clip('day'),{loop:true,playbackRate:1});await tick();assert.deepEqual(rateWrites,[]);
 p.show(clip('night'),{loop:true,playbackRate:.9});await tick();
 assert.deepEqual(rateWrites,[['default',.9,''],['rate',.9,'']]);
 p.show(clip('state'),{loop:true,playbackRate:1});await tick();
 assert.deepEqual(rateWrites.slice(2),[['default',1,''],['rate',1,'']]);p.reset();
});

test('native release boundary frees source immediately and waits for emptied task',async()=>{
 const v=new Video(),a=[];
 const p=createSingleNeuralPlayer(v,{releaseBoundary:true,onReleaseBoundary:r=>a.push(r)});
 p.show({url:'https://game.test/mira-2/listen.mp4',direct:true},{loop:true});
 await tick();
 const retired=p.reset();
 assert.equal(v.src,'');
 assert.equal(v.calls.at(-1),'load');
 let resolved=false;retired.then(()=>resolved=true);
 await tick();assert.equal(resolved,false);
 v.dispatchEvent(new Event('emptied'));await retired;
 assert.equal(resolved,true);assert.equal(a[0].event,'emptied');assert.equal(a[0].src,'');assert.equal(p.reset(),retired);
});

test('failed native loop seek may reload the same URL only after verified empty boundary',async()=>{
 const v=new Video(),actions=[];let recover;
 v.load=function(){assert.equal(this.src,'');this.readyState=0;this.calls.push('load');};
 const play=v.play.bind(v);v.play=()=>{v.readyState=2;return play();};
 const p=createSingleNeuralPlayer(v,{releaseBoundary:true,loopRecovery:true,
  createLoopWatch:o=>{recover=o.recover;return {sample(){}}},onLoopRecovery:r=>actions.push(r.action)});
 let releases=0;const clip={url:'https://game.test/mira-2/listen.mp4',direct:true,release(){releases++;}};
 p.show(clip,{loop:true});await tick();assert.equal(v.src,clip.url);
 recover({action:'seek',target:1/30});assert.equal(v.src,clip.url);
 recover({action:'reload'});assert.equal(v.src,'');assert.equal(releases,0);
 await tick();assert.equal(v.src,'');
 v.dispatchEvent(new Event('emptied'));await new Promise(r=>setTimeout(r,10));
 assert.equal(v.src,clip.url);assert.equal(v.dataset.front,'true');assert.equal(releases,0);
 const stopped=p.reset();v.dispatchEvent(new Event('emptied'));await stopped;assert.equal(releases,1);
 assert.deepEqual(actions,['seek','reload']);
});

test('native loop reload cannot resurrect a clip retired during its empty boundary',async()=>{
 const v=new Video();let recover,releases=0;
 v.load=function(){this.readyState=0;this.calls.push('load');};
 const p=createSingleNeuralPlayer(v,{releaseBoundary:true,loopRecovery:true,
  createLoopWatch:o=>{recover=o.recover;return {sample(){}}}});
 p.show({url:'https://game.test/mira-2/listen.mp4',direct:true,release(){releases++;}},{loop:true});
 await tick();recover({action:'reload'});const barrier=p.reset();
 assert.equal(v.src,'');assert.equal(releases,1);
 v.dispatchEvent(new Event('emptied'));await barrier;await tick();assert.equal(v.src,'');
 assert.equal(v.calls.filter(c=>c==='play').length,1);
});
