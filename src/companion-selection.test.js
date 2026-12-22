import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENABLED_COMPANION_GENDERS,ENABLED_NEURAL_PORTRAIT_IDS,
  MARKO_ENABLED,companionFamily,companionGender,isCompanionEnabled,
} from '../shared/companion-roster.mjs';
import {avatarStorageKey,readActiveAvatar} from './companion-selection.js';
import {callVideoPreferenceKey,callVideoUrl,noWebGLVideoPortrait,readCallVideoOverride,readCallVideoPrefs,saveCallVideoPrefs} from './call-video-mode.js';
import {loadNeuralManifest,neuralPortraitFor,prefetchNeuralPack} from './ai/neural-pack-v1.js';
import {callModelPath} from './call-experience.js';
import {embeddedGame} from '../preview/neural/game-embed.js';
import {connectNeural} from './ai/neural-stream.js';

function setup(k,value){
  let items=new Map([[k,JSON.stringify(value)]]);
  return {getItem:k=>items.get(k),setItem:(k,v)=>items.set(k,v)};
}

test('release roster keeps the three Mira variants and gates old companion aliases',()=>{
  assert.deepEqual(ENABLED_COMPANION_GENDERS,MARKO_ENABLED?['female','male']:['female']);
  assert.deepEqual(ENABLED_NEURAL_PORTRAIT_IDS.slice(0,3),['mira-1','mira-2','mira-3']);
  for(const alias of ['male','mark','man','Marko','marko-2']){
    assert.equal(companionFamily(alias),'marko');
    assert.equal(isCompanionEnabled(alias),MARKO_ENABLED);
    assert.equal(companionGender(alias),MARKO_ENABLED?'male':'female');
  }
  assert.equal(companionFamily('marko-9'),null);
  assert.equal(isCompanionEnabled('mira-2'),true);
});

test('legacy saved Marko never leaks Marko name or styling into Mira; existing Mira is unchanged',()=>{
  const legacy={gender:'male',hair:'side-sweep',name:'Марко',outfit:'turtleneck',skin:'#db9878'};
  const storage=setup(avatarStorageKey,legacy);
  const expected=MARKO_ENABLED?legacy:{gender:'female',hair:'bob',outfit:'sport'};
  assert.deepEqual(readActiveAvatar(storage),expected);
  assert.deepEqual(JSON.parse(storage.getItem(avatarStorageKey)),expected);
  const mira={gender:'female',hair:'low-ponytail',outfit:'night'};
  assert.deepEqual(readActiveAvatar(setup(avatarStorageKey,mira)),mira);
  assert.equal(readActiveAvatar(setup(avatarStorageKey,{gender:'unknown'})),null);
  assert.equal(readActiveAvatar({getItem(){throw Error('disabled')}}),null);
});

test('video preferences preserve the dormant face without returning it to runtime',()=>{
  const prefs=setup(callVideoPreferenceKey,{enabled:true,faces:{female:'mira-2',male:'marko-3'}});
  const read=readCallVideoPrefs(prefs);
  assert.equal(read.enabled,true);
  assert.equal(read.faces.female,'mira-2');
  assert.equal(read.faces.male,MARKO_ENABLED?'marko-3':undefined);
  saveCallVideoPrefs(prefs,{...read,faces:{...read.faces,female:'mira-1'}});
  assert.equal(JSON.parse(prefs.getItem(callVideoPreferenceKey)).faces.male,'marko-3');
  assert.equal(noWebGLVideoPortrait(read,null,'male'),MARKO_ENABLED?'marko-3':'');
  assert.equal(callVideoUrl('marko-3','./','https://test.example/game/')?.search??null,
    MARKO_ENABLED?'?game=1&face=marko-3':null);
});

test('old same-origin authorised embed uses Mira but game checks approval and origin as before',()=>{
  const host={location:{search:'?game=1&face=marko-2',protocol:'https:',origin:'https://test.example'},
    parent:{location:{origin:'https://test.example'}},localStorage:setup('tykho:age',true)};
  assert.equal(embeddedGame(host).authorized,true);
  assert.equal(embeddedGame(host).face,MARKO_ENABLED?'marko-2':'mira-1');
  host.parent.location.origin='https://other.example';
  assert.equal(embeddedGame(host).enabled,false);
});

test('disabled render/media entrypoints cannot fetch Marko or invoke a peer',async t=>{
  if(MARKO_ENABLED)return t.skip('Marko deliberately enabled in this build');
  assert.equal(callModelPath('male',true),'avatars/mira-rb.glb');
  assert.equal(callModelPath('marko-2',false),'avatars/mira.glb');
  assert.equal(neuralPortraitFor('male','?portrait=marko-2'),'mira-1');
  assert.equal(readCallVideoOverride('?video=marko-2'),null);
  assert.throws(()=>loadNeuralManifest('marko-2',{origin:'https://test.example/',fetcher:()=>assert.fail('unexpected fetch')}),
    /Unknown portrait pack/);
  const navigator={get serviceWorker(){assert.fail('unexpected service worker read');}};
  assert.equal(await prefetchNeuralPack('marko-1',{navigator}),false);
  await assert.rejects(connectNeural(null,'mark'),/Remote companion unavailable/);
});
