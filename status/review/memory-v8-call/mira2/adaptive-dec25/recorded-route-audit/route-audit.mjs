// Run from the source-bound branch root: node /path/to/route-audit.mjs <checkout>.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]??'.');
const moduleAt=path=>pathToFileURL(resolve(root,path)).href;
const {previewDialogue}=await import(moduleAt('preview/neural/dialogue-v3.js'));
const {selectPreviewDialogueClip}=await import(moduleAt('preview/neural/preview-missing-lines-match.mjs'));
const {warmMicClarification}=await import(moduleAt('shared/call-mic-clarification.mjs'));
const manifest=JSON.parse(readFileSync(resolve(root,'status/review/memory-v8-call/mira2/voiced30-derivative/output/manifest.json')));
assert.equal(manifest.portrait,'mira-2');assert.equal(manifest.version,8);assert.equal(manifest.productionApproved,false);
const source=manifest.portraits['mira-2'];
const prompts=['Нарешті вдалося!','Сьогодні мені дуже сумно','Ого, це несподівано!','Розкажи жарт'];
function audit(night,positive){
  const state=new Map([['tykho:call-memory-browser','off']]);
  globalThis.localStorage={getItem:k=>state.get(k)??null,setItem:(k,v)=>state.set(k,v),removeItem:k=>state.delete(k)};
  const dialogue=previewDialogue('mira-2',{game:true});
  const select=result=>{const match=selectPreviewDialogueClip(source,warmMicClarification(result.text,'uk'));return {intent:result.intent,clip:match?.exact?match.clip.id:null};};
  const greeting=select(dialogue.greeting(night));assert.equal(greeting.clip,night?'intro-night':'intro-day');
  const turns=Array.from({length:100},(_,i)=>{const index=night?i%2===0?0:3:i%4;let prompt=prompts[index];if(positive&&index===0)prompt='Я дуже рада.';return {turn:i+1,...select(dialogue.reply(prompt))};});
  if(positive)assert.equal(turns[0].clip,'rich-mira-joy-01');
  return {tier:night?'SE':'iPhone 13',positive,greeting,exactRecordedSelections:turns.filter(t=>t.clip),fallbackTurns:turns.filter(t=>!t.clip).length};
}
const result=[audit(true,false),audit(false,false),audit(true,true),audit(false,true)];
console.log(JSON.stringify({kind:'offline route selection only',nativePlayback:false,audibleOutput:false,cases:result},null,2));
