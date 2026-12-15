import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backDestination,isAndroidApp,listenForAndroidBack,nativePlugin,trackWebViewport,viewportMetrics} from './platform.js';

const root={keyboard:false,editing:false,panel:null,view:'room',step:0,avatar:true,activity:'room'};

test('Android back prioritizes IME, sheet, creation and activity before exiting',()=>{
  assert.equal(backDestination({...root,panel:'chat',keyboard:true,editing:true}),'keyboard');
  assert.equal(backDestination({...root,panel:'chat'}),'panel');
  assert.equal(backDestination({...root,view:'create',step:1}),'previous-step');
  assert.equal(backDestination({...root,view:'create'}),'room');
  assert.equal(backDestination({...root,activity:'movie'}),'room');
  assert.equal(backDestination(root),'exit');
});

test('native keyboard geometry avoids double offset under Android adjustResize',()=>{
  const visible=(height,offsetTop=0,scale=1)=>({height,offsetTop,scale});
  assert.deepEqual(viewportMetrics(844,visible(544),844,true,300),{height:544,bottom:300,keyboard:true});
  assert.deepEqual(viewportMetrics(544,visible(544),844,true,300),{height:544,bottom:0,keyboard:true});
  assert.deepEqual(viewportMetrics(844,visible(844),844,true,300),{height:544,bottom:300,keyboard:true});
  assert.deepEqual(viewportMetrics(844,visible(544),844,true,0),{height:544,bottom:300,keyboard:true});
  assert.deepEqual(viewportMetrics(844,visible(544,15,1.3),844,true,0),{height:544,bottom:0,keyboard:false});
  assert.deepEqual(viewportMetrics(844,visible(844),844,true,0),{height:844,bottom:0,keyboard:false});
});

test('browser Capacitor proxy is not mistaken for Android native bridge',()=>{
  const web={Capacitor:{isNativePlatform:()=>false,getPlatform:()=> 'web',Plugins:{App:{}}}};
  assert.equal(isAndroidApp(web),false);
  assert.equal(nativePlugin('App',web),null);
});

test('native back listener unregisters deterministically',async()=>{
  let fire,removals=0,clicks=0;
  const app={async addListener(event,handler){assert.equal(event,'backButton');fire=handler;return {remove(){removals++}}}};
  const host={Capacitor:{isNativePlatform:()=>true,getPlatform:()=> 'android',Plugins:{App:app}}};
  const stop=listenForAndroidBack(plugin=>{assert.equal(plugin,app);clicks++},host);
  await Promise.resolve();
  fire();
  stop();
  fire();
  assert.equal(clicks,1);
  assert.equal(removals,1);
});

test('Safari sheet follows keyboard viewport and panning, ignores zoom, restores on blur',()=>{
  const values=new Map();
  const element={clientHeight:844,dataset:{},style:{
    setProperty:(key,value)=>values.set(key,value),
    removeProperty:key=>values.delete(key)
  }};
  const host=Object.assign(new EventTarget(),{innerHeight:844});
  const document=Object.assign(new EventTarget(),{documentElement:element,activeElement:null});
  const viewport=Object.assign(new EventTarget(),{height:844,offsetTop:0,scale:1});
  let callback,next=0;
  Object.assign(host,{document,visualViewport:viewport,
    requestAnimationFrame(fn){callback=fn;return ++next;},
    cancelAnimationFrame(){callback=null;}
  });
  const flush=()=>{const fn=callback;callback=null;fn?.();};
  const trigger=(event='resize')=>{viewport.dispatchEvent(new Event(event));flush();};
  const stop=trackWebViewport(host);
  viewport.height=510;
  trigger();
  assert.equal(element.dataset.webKeyboard,undefined,'resize without editor does not move sheet');
  document.activeElement={matches:()=>true};
  document.dispatchEvent(new Event('focusin'));flush();
  assert.equal(element.dataset.webKeyboard,'');
  assert.equal(values.get('--web-viewport-height'),'510px');
  assert.equal(values.get('--web-viewport-bottom'),'334px');
  viewport.offsetTop=80;trigger('scroll');
  assert.equal(values.get('--web-viewport-bottom'),'254px');
  viewport.scale=1.3;trigger();
  assert.equal(element.dataset.webKeyboard,undefined,'pinch zoom is not an onscreen keyboard');
  assert.equal(values.size,0);
  viewport.scale=1;trigger();
  assert.equal(element.dataset.webKeyboard,'');
  viewport.height=844;viewport.offsetTop=0;trigger();
  assert.equal(values.size,0,'dismissal clears offset even if editor remains focused');
  viewport.height=510;trigger();
  document.activeElement=null;
  document.dispatchEvent(new Event('focusout'));flush();
  assert.equal(values.size,0);
  stop();
  document.activeElement={matches:()=>true};trigger();
  assert.equal(values.size,0,'cleanup removes the listener');
});
