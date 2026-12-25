import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {ACTIVE_HEROINE} from '../shared/heroine-config.mjs';
import {additionalHeroineDialogue} from '../preview/neural/heroine-conversation-options.mjs';
import {buildStatusPage,collectSpeechInventory,collectHistoricalEvidence,collectCurrentEvidence,parseCurrentEvidence,parseBenchmarkComparison,renderStatusPage} from './build-status-page.mjs';

const sourceRoot=fileURLToPath(new URL('../',import.meta.url));
const config=ACTIVE_HEROINE;
const phrases=[
  {file:'say-hi.mp4',text:'Привіт!',bytes:2048,voiced:true},
  {file:'say-goodbye.mp4',text:'До зустрічі!',bytes:2048,voiced:true},
];
const dialogue={greeting:['ПРИВІТ!','  Доброго дня.  '],general:['Доброго дня.','Ти як?']};
async function fixture(t){
  const out=await mkdtemp(join(tmpdir(),'heroine-status-'));
  t.after(()=>rm(out,{recursive:true,force:true}));
  const dir=join(out,'video-mode','media-r5','neural-packs','v4',config.id);
  await mkdir(dir,{recursive:true});
  const manifest={version:4,portraitId:config.id,width:config.runtime.width,height:config.runtime.height,phrases};
  await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest));
  await Promise.all(phrases.flatMap(p=>[
    writeFile(join(dir,p.file),Buffer.alloc(p.bytes)),
    writeFile(join(dir,p.file.replace(/\.mp4$/,'.m4a')),Buffer.alloc(1024)),
  ]));
  return {out,dir,manifest};
}

test('status page counts distinct matching recording pairs separately from additional authored text',async t=>{
  const {out}=await fixture(t);
  assert.deepEqual(await collectSpeechInventory(out,config,dialogue),{recorded:2,clips:2,additionalText:2});
  const inventory=await buildStatusPage(out,sourceRoot,config,dialogue);
  assert.equal(inventory.recorded,2);
  const html=await readFile(join(out,'status/index.html'),'utf8');
  assert.match(html,/lang="uk"/);
  assert.match(html,/href="\.\.\/"/);
  assert(html.includes(config.id));
  assert.match(html,/2<\/strong> Унікальні записані репліки/);
  assert.match(html,/2<\/strong> Додаткові текстові варіанти/);
  assert.match(html,/До цілі ще 111 записаних реплік/);
  assert.match(html,/34,3–57,3 FPS/);
  assert.match(html,/\+12,19 МБ/);
  assert.match(html,/\+28,44 МБ/);
  assert.match(html,/Архівні портрети/);
  assert.match(html,/Фізичний iPhone/);
  assert(!html.includes('{{'));
});

test('status inventory fails closed for missing audio instead of claiming an unauthenticated recording',async t=>{
  const {out,dir}=await fixture(t);
  await rm(join(dir,'say-hi.m4a'));
  await assert.rejects(collectSpeechInventory(out,config,dialogue));
});

test('status inventory fails closed for a mismatched active portrait',async t=>{
  const {out,dir,manifest}=await fixture(t);
  await writeFile(join(dir,'manifest.json'),JSON.stringify({...manifest,portraitId:'wrong'}));
  await assert.rejects(collectSpeechInventory(out,config,dialogue),/does not match active heroine/);
});

test('status records the actual distinct text bank and goal crossing without claiming audio generation',async()=>{
  assert(Object.values(additionalHeroineDialogue).flat().length>=27);
  const template=await readFile(join(sourceRoot,'status/index.html'),'utf8');
  const evidence=await collectHistoricalEvidence(sourceRoot);
  const html=renderStatusPage(template,config,{recorded:113,clips:113,additionalText:27},evidence);
  assert.match(html,/badge ready">Досягнуто/);
  assert.match(html,/27<\/strong> Додаткові текстові варіанти без окремого запису/);
  assert.match(html,/Текстові варіанти не є записаними кліпами/);
});


// Synthetic unit fixture: tests the receipt validation, not FPS or memory of
// the real app. Real measurements enter only through the browser QA receipt.
function currentReceipt(){
  const rows=Array.from({length:21},(_,i)=>({returnedToListen:true,reply:i<3?'cached':'system',recordedPcm:i<3?[{nonzero:10000}]:[],caption:'Текстова відповідь '+i,systemFixture:i<3?[]:[{text:'Текстова відповідь '+i}],displayedFps:i===0?24.8:i===1?22.5:null,browserPssMiB:310+i}));
  return {activeHeroine:config.id,fatal:null,noVoice:false,physicalDevice:false,recognitionFixture:true,systemSpeechFixture:true,generatedAudio:false,
    testedAt:'2026-12-24T11:00:00.123456+00:00',device:'iPhone 13',browser:'140.0.7339.186',url:'http://127.0.0.1:41400/ai-companion-game/',
    errors:[],disabledRequests:[],rows,shortCallPss:{seconds:70,startMiB:300,endMiB:330,peakMiB:330,growthMiB:30}};
}

test('current status admits a complete matching short synthetic receipt and keeps PCM separate from fixture',async()=>{
  const current=parseCurrentEvidence(currentReceipt(),config);
  assert.deepEqual(current.fpsRange,[22.5,24.8]);
  assert.equal(current.fpsSamples,2);
  assert.equal(current.cachedTurns,3);
  assert.equal(current.systemFixtureTurns,18);
  const template=await readFile(join(sourceRoot,'status/index.html'),'utf8');
  const evidence=await collectHistoricalEvidence(sourceRoot);
  const inventory={recorded:53,clips:53,additionalText:54};
  const html=renderStatusPage(template,config,inventory,evidence,current);
  assert.match(html,/24\.12\.2026 UTC/);
  assert.match(html,/22,5–24,8 FPS/);
  assert.match(html,/\+30,00 МіБ/);
  assert.match(html,/21\/21 відповідей повернулися/);
  assert.match(html,/не JS-heap/);
  assert.match(html,/3 відповідей із реальним PCM наявних кліпів, 18 текстових відповідей через імітований системний голос без генерації звуку/);
  assert.match(html,/не є 20-хвилинним тестом/);
  assert.match(html,/34,3–57,3 FPS/); // historical evidence remains visible
  assert.match(html,/53<\/strong> Унікальні записані репліки/);
});

test('missing, failed, incomplete, unverified or stale-heroine receipt never claims measurements',async t=>{
  const out=await mkdtemp(join(tmpdir(),'heroine-status-receipt-'));
  t.after(()=>rm(out,{recursive:true,force:true}));
  assert.equal(await collectCurrentEvidence(out,config),null);
  const receipt=currentReceipt();
  assert.equal(parseCurrentEvidence({...receipt,fatal:'failed'},config),null);
  assert.equal(parseCurrentEvidence({...receipt,activeHeroine:'wrong'},config),null);
  assert.equal(parseCurrentEvidence({...receipt,rows:receipt.rows.slice(1)},config),null);
  assert.equal(parseCurrentEvidence({...receipt,rows:receipt.rows.map(row=>({...row,returnedToListen:false}))},config),null);
  assert.equal(parseCurrentEvidence({...receipt,rows:receipt.rows.map(row=>({...row,displayedFps:0}))},config),null);
  assert.equal(parseCurrentEvidence({...receipt,shortCallPss:{...receipt.shortCallPss,growthMiB:0}},config),null);
  assert.equal(parseCurrentEvidence({...receipt,shortCallPss:{...receipt.shortCallPss,endMiB:null}},config),null);
  assert.equal(parseCurrentEvidence({...receipt,generatedAudio:true},config),null);
  assert.equal(parseCurrentEvidence({...receipt,disabledRequests:['unexpected']},config),null);
  assert.equal(parseCurrentEvidence({...receipt,noVoice:true},config),null);
  const template=await readFile(join(sourceRoot,'status/index.html'),'utf8');
  const evidence=await collectHistoricalEvidence(sourceRoot);
  assert.match(renderStatusPage(template,config,{recorded:53,clips:53,additionalText:54},evidence,null),/Поточна героїня: новий вимір потрібен/);
});


test('current status rejects a stale measurement even with the same heroine ID after profile/media source changes',()=>{
 const r=currentReceipt(),sha='a'.repeat(64);
 const bound={...r,release:{sourceDigest:sha,packPath:'/video-mode/media-mobile-720-x/neural-packs/v4/'+config.id+'/manifest.json',packDigest:'b'.repeat(64),bundleDigest:'c'.repeat(64)}};
 assert(parseCurrentEvidence(bound,config,sha));
 assert.equal(parseCurrentEvidence(r,config,sha),null);
 assert.equal(parseCurrentEvidence(bound,config,'d'.repeat(64)),null);
 assert.equal(parseCurrentEvidence({...bound,release:{...bound.release,packDigest:'wrong'}},config,sha),null);
});


test('A/B status cannot mark slower same-source candidate PASS',()=>{
 const sha='a'.repeat(64),a={fpsMedian:24.8,growthMiB:22,endMiB:323,peakMiB:332},b={fpsMedian:24.8,growthMiB:25,endMiB:326,peakMiB:333};
 const receipt={sourceDigest:sha,physicalDevice:false,sameInputsCaptionsPCM:true,generatedAudio:false,method:'interleaved-3x2-no-screenshots',median:{baseline:a,candidate:b},runs:{baseline:[a,a,a],candidate:[b,b,b]},se:{median:{baseline:a,candidate:a},runs:{baseline:[a,a,a],candidate:[a,a,a]}},pass:false};
 assert.equal(parseBenchmarkComparison(receipt,sha).pass,false);
 assert.equal(parseBenchmarkComparison({...receipt,pass:true},sha),null);
 assert.equal(parseBenchmarkComparison(receipt,'b'.repeat(64)),null);
 assert.equal(parseBenchmarkComparison({...receipt,se:{...receipt.se,median:{baseline:a,candidate:b}}},sha),null);
 const green={...receipt,median:{baseline:a,candidate:a},runs:{baseline:[a,a,a],candidate:[a,a,a]},pass:true};
 assert.equal(parseBenchmarkComparison(green,sha).pass,true);
});
