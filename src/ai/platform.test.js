import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backDestination,isAndroidApp,listenForAndroidBack,nativePlugin,viewportMetrics} from './platform.js';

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
