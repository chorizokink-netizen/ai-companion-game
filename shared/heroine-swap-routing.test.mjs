import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,cp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {ACTIVE_HEROINE} from './heroine-config.mjs';

test('isolated non-mira ID goes through parent, iframe, manifest and signed dialogue; live selection stays untouched',async t=>{
  const tmp=await mkdtemp(join(tmpdir(),'heroine-routing-fixture-'));t.after(()=>rm(tmp,{recursive:true,force:true}));
  for(const name of ['shared','src','server'])await cp(resolve(name),join(tmp,name),{recursive:true});
  await mkdir(join(tmp,'preview/neural'),{recursive:true});
  for(const name of ['game-embed.js','dialogue-v3.js','heroine-signed-dialogue.mjs','heroine-conversation-options.mjs','heroine-runtime-profile.mjs','heroine-scenario-bank.mjs','preview-missing-lines-match.mjs'])await cp(resolve('preview/neural',name),join(tmp,'preview/neural',name));
  await writeFile(join(tmp,'package.json'),'{"type":"module"}');
  const source=await readFile(join(tmp,'shared/heroine-config.mjs'),'utf8');
  const replacement={...ACTIVE_HEROINE,id:'heroine-routingfixture',mode:'validated-master',assetRoot:'assets-src/heroine-candidates/heroine-routingfixture',manifest:'master/manifest.json',runtime:{width:1080,height:1920,assetLayout:'validated-master',selfies:true}};
  const config=source.replace(/export const ACTIVE_HEROINE = Object\.freeze\(\{[\s\S]*?\}\);/u,'export const ACTIVE_HEROINE = Object.freeze('+JSON.stringify(replacement)+');');
  assert.notEqual(config,source);await writeFile(join(tmp,'shared/heroine-config.mjs'),config);
  await writeFile(join(tmp,'check.mjs'),`import assert from 'node:assert/strict';
import {ACTIVE_HEROINE,heroineVoiceFiles} from './shared/heroine-config.mjs';
import {heroineDialogueProfile} from './shared/heroine-dialogue-profile.mjs';
import {isDisabledCompanionAsset} from './shared/companions.mjs';
import {readCallVideoPrefs,callVideoPortrait,callVideoUrl,videoFaces} from './src/call-video-mode.js';
import {neuralPortraitFor,readNeuralManifest} from './src/ai/neural-pack-v1.js';
import words from './shared/heroine-signed-uk.json' with {type:'json'};
import {embeddedGame} from './preview/neural/game-embed.js';
import {previewDialogue} from './preview/neural/dialogue-v3.js';
const id='heroine-routingfixture';
assert.deepEqual(videoFaces.female,[id]);assert.equal(ACTIVE_HEROINE.id,id);
for(const old of ['mira-1','mira-2','mira-3','marko-1']){
 const p=readCallVideoPrefs({getItem:()=>JSON.stringify({faces:{female:old}})});assert.equal(callVideoPortrait(p,null,'female'),id);
 assert.equal(callVideoUrl(old,'./','https://game.test/','https://game.test').searchParams.get('face'),id);
 assert(isDisabledCompanionAsset('portraits/'+old+'.webp'));
}
assert.equal(neuralPortraitFor('female','?portrait=heroine-unselected'),id);
const clip=file=>({file,bytes:1024,sha256:'a'.repeat(64),durationMs:1200});
const manifest={version:4,portraitId:id,actor:'mira',width:1080,height:1920,assets:Object.fromEntries(['listen','think','smile','empathy','greet','farewell'].map(n=>[n,clip(n+'.mp4')])),phrases:words.map((p,i)=>({...p,...clip('line-'+i+'.mp4'),audio:{bytes:1500,sha256:'b'.repeat(64)}}))};
assert.equal(readNeuralManifest(manifest,id,'https://game.test/',4).width,1080);
assert.throws(()=>readNeuralManifest({...manifest,width:720,height:1280},id,'https://game.test/',4));

assert(isDisabledCompanionAsset('portraits/heroine-unselected.webp'));
const parent={location:new URL('https://game.test/'),postMessage(){}};
const location=new URL('https://game.test/video-mode/?game=1&face='+id);
const host={location,parent,localStorage:{getItem:k=>k==='tykho:age'?'true':null}};
assert.equal(embeddedGame(host).face,id);location.searchParams.set('face','mira-2');assert.equal(embeddedGame(host).face,id);
location.searchParams.set('face','heroine-unknown');assert.equal(embeddedGame(host).face,null);
const d=previewDialogue(id);d.greeting(false);
assert.equal(heroineDialogueProfile().entries.length,180);assert.equal(heroineVoiceFiles.length,4);
assert(heroineDialogueProfile().scenario.morningGreeting.includes(d.reply('Доброго ранку!').text));
assert.equal(d.reply('Привіт!').text,'Привіт!');assert.equal(d.reply('Привіт!').text,'Вітаю!');
assert.equal(d.reply('Сьогодні важко на роботі.').intent,'work');
assert.match(d.reply('Що ще?').text,/справу|головне/u);
assert.match(d.reply('Про що ми говорили?').text,/роботу/u);
for(let i=0;i<3;i++)assert.match(d.reply('Ти ШІ?').text,/ШІ.*не людина/u);
`);
  const outcome=spawnSync(process.execPath,[join(tmp,'check.mjs')],{cwd:tmp,encoding:'utf8'});
  assert.equal(outcome.status,0,outcome.stderr);assert.notEqual(ACTIVE_HEROINE.id,'heroine-routingfixture');
});
