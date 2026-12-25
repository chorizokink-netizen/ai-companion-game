// The only release selection. The owner has not chosen a replacement yet.
// A future selection changes this descriptor, not the call/player code.
// `legacy` is the currently verified release; `validated-master` requires
// the independent 1080p intake gate and a prepared runtime package.
export const ACTIVE_HEROINE = Object.freeze({
  id:'mira-2',
  mode:'legacy',
  assetRoot:'assets-src/neural-video',
  manifest:'neural-packs/v4/{id}/manifest.json',
  packs:Object.freeze({1:'neural-packs/v1/{id}',2:'neural-packs/v2/{id}',4:'neural-packs/v4/{id}'}),
  // The dialogue profile is loaded only by the call/player and status builder.
  speech:Object.freeze({manifest:'verified-v3-speech/{id}/manifest.json',audit:'verified-v3-speech/audit.json',dialogue:'signed-uk',subtitles:'phrase.text',recordedGoal:113}),
  voice:Object.freeze({model:'uk_UA-ukrainian_tts-medium',speaker:'lada',speakerId:0,runtime:'ort-wasm-simd-threaded'}),
  mouthRegion:Object.freeze([91,112,19,11]),
  runtime:Object.freeze({width:720,height:1280,assetLayout:'legacy',selfies:true}),
});
// Historical IDs are data, not enabled selections. Leave all source in Git.
export const ARCHIVED_FEMALE_IDS=Object.freeze(['mira-1','mira-2','mira-3']);
export const ARCHIVED_MALE_IDS=Object.freeze(['marko-1','marko-2','marko-3']);
export const LEGACY_PORTRAIT_IDS=Object.freeze([...ARCHIVED_FEMALE_IDS,...ARCHIVED_MALE_IDS]);
// New candidate identifiers use the heroine- prefix, never collide with
// generic room/voice/3D assets, and are not recognized unless configured.
export const isHeroineId=id=>typeof id==='string'&&/^(?:mira-[1-9][0-9]*|heroine-[a-z0-9]+)$/u.test(id)&&id.length<=48;
export const knownPortraitIds=Object.freeze([...new Set([...ARCHIVED_FEMALE_IDS,ACTIVE_HEROINE.id,...ARCHIVED_MALE_IDS])]);
export const isKnownPortrait=id=>knownPortraitIds.includes(id);
export const femalePortraitIds=Object.freeze([...new Set([...ARCHIVED_FEMALE_IDS,ACTIVE_HEROINE.id])]);
export const isConfiguredHeroine=id=>id===ACTIVE_HEROINE.id;
export const heroinePath=(template,id=ACTIVE_HEROINE.id)=>template.replaceAll('{id}',id);
export const heroinePackSource=(version,id=ACTIVE_HEROINE.id)=>`${ACTIVE_HEROINE.assetRoot}/${heroinePath(ACTIVE_HEROINE.packs[version],id)}`;
export const heroineSpeechRoot=()=>`${ACTIVE_HEROINE.assetRoot}/${ACTIVE_HEROINE.speech.audit.replace(/\/[^/]+$/u,'')}`;
export const heroineManifestPath=()=>`${ACTIVE_HEROINE.assetRoot}/${heroinePath(ACTIVE_HEROINE.manifest)}`;
export const heroineVoiceFiles=Object.freeze([ACTIVE_HEROINE.voice.model+'-q8.onnx',ACTIVE_HEROINE.voice.model+'.onnx.json',ACTIVE_HEROINE.voice.runtime+'.wasm',ACTIVE_HEROINE.voice.runtime+'.mjs']);

// Validate at import time in both the build and runtime. A malformed
// replacement fails closed, instead of falling back to somebody else's face.
const relativePath=value=>typeof value==='string'&&value.length<=240&&/^[a-zA-Z0-9_{}./-]+$/u.test(value)&&!value.startsWith('/')&&!value.split('/').some(part=>!part||part==='.'||part==='..');
export function assertHeroineConfig(config){
  if(!config||!isHeroineId(config.id)||!['legacy','validated-master','validated-phone'].includes(config.mode))throw Error('Invalid active heroine id/mode');
  if(!relativePath(config.assetRoot)||!relativePath(config.manifest)||!config.assetRoot.startsWith('assets-src/'))throw Error('Invalid heroine asset path');
  if(config.speech?.dialogue!=='signed-uk'||config.speech?.subtitles!=='phrase.text'||!Number.isInteger(config.speech.recordedGoal)||config.speech.recordedGoal<53)throw Error('Unsupported heroine dialogue/subtitle profile');
  // The shipped Ukrainian model is the explicit approved fallback; a
  // different voice model also requires matching licensed runtime assets.
  if(config.voice?.model!=='uk_UA-ukrainian_tts-medium'||config.voice?.runtime!=='ort-wasm-simd-threaded'||
    config.voice?.speaker!=='lada'||config.voice?.speakerId!==0)throw Error('Unsupported or unmatched heroine voice assets');
  if(!Array.isArray(config.mouthRegion)||config.mouthRegion.length!==4||!config.mouthRegion.every(Number.isFinite)||
    config.mouthRegion.some(n=>n<=0)||config.mouthRegion[0]+config.mouthRegion[2]>180||config.mouthRegion[1]+config.mouthRegion[3]>320)throw Error('Invalid heroine mouth region');
  if(config.runtime?.selfies!==true)throw Error('A replacement must provide matching selfie assets');
  if(config.mode==='legacy'){
    if(!ARCHIVED_FEMALE_IDS.includes(config.id)||config.runtime.assetLayout!=='legacy'||config.runtime.width!==720||config.runtime.height!==1280||
      ![1,2,4].every(n=>relativePath(config.packs?.[n]))||!relativePath(config.speech.audit)||!relativePath(config.speech.manifest))throw Error('Invalid legacy heroine layout');
  }else if(config.mode==='validated-phone'){
    if(config.id!=='heroine-006'||config.runtime.assetLayout!=='validated-phone'||config.runtime.width!==540||config.runtime.height!==960||!relativePath(config.phoneIntake))throw Error('Invalid owner-authorized phone layout');
  }else if(config.runtime.assetLayout!=='validated-master'||config.runtime.width!==1080||config.runtime.height!==1920||
    !config.id.startsWith('heroine-')&&!/^mira-[4-9][0-9]*$|^mira-[1-9][0-9]+$/u.test(config.id)||ARCHIVED_FEMALE_IDS.includes(config.id))throw Error('Invalid validated heroine layout');
  return config;
}
assertHeroineConfig(ACTIVE_HEROINE);
export function heroineCaptionFor(phrase){
  // Master intake requires subtitle === text; the published v4 manifest
  // stores the single signed source of truth as phrase.text.
  return ACTIVE_HEROINE.speech.subtitles==='phrase.text'?phrase.text:'';
}
