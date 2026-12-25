// Render the public release status after the normal video-mode build. The
// released manifest, not an authored count, determines the prerecorded total.
import {lstat,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {ACTIVE_HEROINE} from '../shared/heroine-config.mjs';
import {heroineSourceFingerprint} from './heroine-status-fingerprint.mjs';
import {heroineDialogueProfile} from '../shared/heroine-dialogue-profile.mjs';

const sourceRoot=fileURLToPath(new URL('../',import.meta.url));
const fileName=/^[a-z0-9][a-z0-9-]{0,55}\.mp4$/;
const normalized=text=>text.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('uk');
const escapeHtml=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const readJson=async path=>JSON.parse(await readFile(path,'utf8'));
const number=(n,digits=1)=>Number(n).toLocaleString('uk-UA',{maximumFractionDigits:digits,minimumFractionDigits:digits});
const change=n=>`${n>=0?'+':''}${number(n,2)} МБ`;

export async function collectSpeechInventory(out,config,additionalDialogue){
  const dir=join(out,'video-mode','media-r5','neural-packs','v4',config.id);
  const manifest=await readJson(join(dir,'manifest.json'));
  if(manifest.version!==4||manifest.portraitId!==config.id||manifest.width!==config.runtime.width||manifest.height!==config.runtime.height||!Array.isArray(manifest.phrases))
    throw Error('Status page: published pack does not match active heroine');
  const text=new Set(),files=new Set();
  for(const p of manifest.phrases){
    if(p.voiced!==true||typeof p.text!=='string'||!p.text.trim()||!fileName.test(p.file)||files.has(p.file))
      throw Error('Status page: invalid prerecorded item');
    const audio=p.file.replace(/\.mp4$/,'.m4a');
    const [videoInfo,audioInfo]=await Promise.all([lstat(join(dir,p.file)),lstat(join(dir,audio))]);
    if(!videoInfo.isFile()||videoInfo.size!==p.bytes||!audioInfo.isFile()||audioInfo.size<1024||p.audio?.bytes&&audioInfo.size!==p.audio.bytes)
      throw Error('Status page: missing or mismatched prerecorded media '+p.file);
    files.add(p.file);text.add(normalized(p.text));
  }
  const additional=new Set();
  for(const rows of Object.values(additionalDialogue)){
    if(!Array.isArray(rows))throw Error('Status page: invalid additional dialogue bank');
    for(const line of rows){
      if(typeof line!=='string'||!line.trim())throw Error('Status page: invalid additional text');
      const key=normalized(line);
      if(!text.has(key))additional.add(key);
    }
  }
  return {recorded:text.size,clips:files.size,additionalText:additional.size};
}

export async function collectHistoricalEvidence(root){
  const [fps,phone13,phoneSE]=await Promise.all([
    readJson(join(root,'status/review/phone-eye-level/fps-audit.json')),
    readJson(join(root,'status/review/long-call/iphone13.json')),
    readJson(join(root,'status/review/long-call/iphonese.json')),
  ]);
  if(!Array.isArray(fps.after)||fps.after.length!==4||!fps.after.every(row=>Number.isFinite(row.fps)&&row.fps>0))throw Error('Status page: invalid historical FPS receipt');
  for(const r of [phone13,phoneSE])if(r.physicalDevice!==false||r.seconds!==1200||r.turns!==44||r.verifiedTurns!==44||!Number.isFinite(r.growthMB)||!Number.isFinite(r.peakGrowthMB))
    throw Error('Status page: invalid historical memory receipt');
  return {fpsRange:[Math.min(...fps.after.map(row=>row.fps)),Math.max(...fps.after.map(row=>row.fps))],phone13,phoneSE};
}

// Only a complete, explicitly matching receipt can add measurements for the
// active portrait. Keep the page available (unverified) on branches/heroine
// replacements without a new short-call receipt.
export function parseCurrentEvidence(r,config,expectedSourceDigest){
  if(expectedSourceDigest&&(!r?.release||r.release.sourceDigest!==expectedSourceDigest||!['packDigest','bundleDigest'].every(key=>/^[a-f0-9]{64}$/u.test(r.release[key]??''))||!r.release.packPath?.endsWith('/neural-packs/v4/'+config.id+'/manifest.json')))return null;
  if(!r||r.activeHeroine!==config.id||r.fatal!==null||r.noVoice!==false||r.physicalDevice!==false||r.recognitionFixture!==true||r.systemSpeechFixture!==true||r.generatedAudio!==false||
     !Array.isArray(r.rows)||r.rows.length!==21||!r.rows.every(row=>row.returnedToListen===true)||
     !Array.isArray(r.errors)||r.errors.length!==0||!Array.isArray(r.disabledRequests)||r.disabledRequests.length!==0||
     typeof r.device!=='string'||!['iPhone 13','iPhone SE'].includes(r.device)||typeof r.browser!=='string'||!/^\d+(?:\.\d+){1,3}$/u.test(r.browser))return null;
  try{const u=new URL(r.url);if(u.protocol!=='http:'||!['127.0.0.1','localhost'].includes(u.hostname)||u.pathname!=='/ai-companion-game/')return null;}catch{return null;}
  const cached=r.rows.filter(row=>row.reply==='cached');
  if(!cached.length||!cached.every(row=>Array.isArray(row.recordedPcm)&&row.recordedPcm.some(p=>Number.isFinite(p.nonzero)&&p.nonzero>1000)))return null;
  const system=r.rows.filter(row=>row.reply==='system');
  if(cached.length+system.length!==r.rows.length||!system.every(row=>typeof row.caption==='string'&&row.caption.trim()&&Array.isArray(row.systemFixture)&&row.systemFixture.some(p=>p.text===row.caption)))return null;
  // The playback-quality counter belongs to the currently visible video.
  // Omit short or unavailable samples, never replace them with a zero FPS.
  const fps=cached.map(row=>row.displayedFps).filter(n=>Number.isFinite(n)&&n>0);
  if(!fps.length)return null;
  const pss=r.shortCallPss;
  if(!pss||!Number.isFinite(pss.seconds)||pss.seconds<=0||pss.seconds>=1200||
     ![pss.startMiB,pss.endMiB,pss.peakMiB].every(n=>Number.isFinite(n)&&n>0)||!Number.isFinite(pss.growthMiB)||
     !r.rows.every(row=>Number.isFinite(row.browserPssMiB)&&row.browserPssMiB>0))return null;
  const near=(a,b)=>Math.abs(a-b)<0.02;
  if(!near(pss.endMiB, r.rows.at(-1).browserPssMiB)||!near(pss.growthMiB,pss.endMiB-pss.startMiB)||
     !near(pss.peakMiB,Math.max(pss.startMiB,...r.rows.map(row=>row.browserPssMiB))))return null;
  const testedAt=typeof r.testedAt==='string'&&/^\d{4}-\d{2}-\d{2}T[^ ]+(?:Z|\+00:00)$/u.test(r.testedAt)&&Number.isFinite(Date.parse(r.testedAt))?
    new Date(r.testedAt).toLocaleDateString('uk-UA',{timeZone:'UTC'}):null;
  return {device:r.device,browser:r.browser,testedAt,turns:r.rows.length,cachedTurns:cached.length,systemFixtureTurns:system.length,fpsSamples:fps.length,fpsRange:[Math.min(...fps),Math.max(...fps)],pss};
}

export function parseBenchmarkComparison(r,sourceDigest){
  if(!r||r.sourceDigest!==sourceDigest||r.physicalDevice!==false||r.sameInputsCaptionsPCM!==true||r.generatedAudio!==false)return null;
  const keys=['fpsMedian','growthMiB','endMiB','peakMiB'];
  const good=row=>row&&keys.every(k=>Number.isFinite(row[k]));
  const median=(runs,key)=>runs.map(row=>row[key]).sort((a,b)=>a-b)[1];
  function compare(runs,baseline,candidate){
    if(!good(baseline)||!good(candidate)||runs?.baseline?.length!==3||runs?.candidate?.length!==3||![...runs.baseline,...runs.candidate].every(good))return null;
    if(!keys.every(k=>Math.abs(median(runs.baseline,k)-baseline[k])<.00001&&Math.abs(median(runs.candidate,k)-candidate[k])<.00001))return null;
    return candidate.fpsMedian>=baseline.fpsMedian&&candidate.growthMiB<=baseline.growthMiB&&candidate.endMiB<=baseline.endMiB&&candidate.peakMiB<=baseline.peakMiB;
  }
  if(r.method!=='interleaved-3x2-no-screenshots')return null;
  const a=r.median?.baseline,b=r.median?.candidate;
  const pass13=compare(r.runs,a,b),passSE=compare(r.se?.runs,r.se?.median?.baseline,r.se?.median?.candidate);
  if(pass13===null||passSE===null||r.pass!==(pass13&&passSE))return null;
  return {pass:r.pass,pass13,passSE,baseline:a,candidate:b,seBaseline:r.se.median.baseline,seCandidate:r.se.median.candidate};
}
export async function collectCurrentEvidence(root,config){
  let digest;try{digest=await heroineSourceFingerprint(root,config);}catch{return null;}
  for(const path of ['status/review/heroine-dialogue-profile/benchmark-candidate.json','status/review/heroine-conversation-long/long-checks.json']){
    try{const parsed=parseCurrentEvidence(await readJson(join(root,path)),config,digest);if(parsed){
      let comparison=null;try{comparison=parseBenchmarkComparison(await readJson(join(root,'status/review/heroine-dialogue-profile/benchmark-summary.json')),digest);}catch{}
      return {...parsed,source:path,comparison};
    }}catch{}
  }
  return null;
}

function renderCurrentEvidence(config,current){
  if(!current)return '<p><span class="badge pending">Поточна героїня: новий вимір потрібен</span></p>';
  const {pss}=current, mib=n=>`${number(n,2)} МіБ`, growth=`${pss.growthMiB>=0?'+':''}${mib(pss.growthMiB)}`;
  const date=current.testedAt?`${escapeHtml(current.testedAt)} UTC · `:'Дата не записана · ';
  const c=current.comparison,comparison=c?`<p><span class="badge ${c.pass?'ready':'pending'}">A/B: ${c.pass?'PASS':'FAIL'}</span> Три однакові короткі дзвінки iPhone 13: медіанний FPS ${escapeHtml(number(c.baseline.fpsMedian,2))} → ${escapeHtml(number(c.candidate.fpsMedian,2))}; приріст PSS ${escapeHtml(mib(c.baseline.growthMiB))} → ${escapeHtml(mib(c.candidate.growthMiB))}. Три парні тести SE: FPS ${escapeHtml(number(c.seBaseline.fpsMedian,2))} → ${escapeHtml(number(c.seCandidate.fpsMedian,2))}; приріст PSS ${escapeHtml(mib(c.seBaseline.growthMiB))} → ${escapeHtml(mib(c.seCandidate.growthMiB))} (${c.passSE?'PASS':'FAIL'}). <a href="https://github.com/chorizokink-netizen/ai-companion-game/blob/main/status/review/heroine-dialogue-profile/benchmark-summary.json">Порівняння</a>.</p>`:'';
  return `<div><p><span class="badge ready">Короткий тест поточної героїні</span></p>
    <p><strong>${date}${escapeHtml(config.id)} · ${escapeHtml(current.device)}</strong></p>
    <p class="row"><span>Кадри видимого записаного відео</span><strong>${escapeHtml(current.fpsRange.map(n=>number(n)).join('–'))} FPS</strong></p>
    <p class="muted">${current.fpsSamples} вимірів із ${current.cachedTurns} записаних відповідей; швидкість за лічильником totalVideoFrames у видимому відео, не мінімальний миттєвий FPS.</p>
    <p class="row"><span>PSS · початок → кінець</span><strong>${escapeHtml(mib(pss.startMiB))} → ${escapeHtml(mib(pss.endMiB))}</strong></p>
    <p class="row"><span>PSS · пік серед вимірів</span><strong>${escapeHtml(mib(pss.peakMiB))}</strong></p>
    <p class="row"><span>PSS · зміна за ${escapeHtml(pss.seconds)} с</span><strong>${escapeHtml(growth)}</strong></p>
    <p class="muted">${current.turns}/21 відповідей повернулися до слухання. Локальний production-кандидат, Chromium ${escapeHtml(current.browser)}, емульований профіль iPhone, синтетичний мікрофон. ${current.cachedTurns} відповідей із реальним PCM наявних кліпів, ${current.systemFixtureTurns} текстових відповідей через імітований системний голос без генерації звуку. PSS суми процесів Chromium, не JS-heap; цей короткий прогін не є 20-хвилинним тестом витоку пам’яті чи фізичним тестом iPhone.</p>
    ${comparison}<p><a href="https://github.com/chorizokink-netizen/ai-companion-game/blob/main/${escapeHtml(current.source??'status/review/heroine-conversation-long/long-checks.json')}">Журнал короткого тесту</a></p></div>`;
}

export function renderStatusPage(template,config,inventory,evidence,current=null){
  const heroineName=/^mira-[0-9]+$/u.test(config.id)?'Міра '+config.id.slice(5):config.id;
  const goal=config.speech.recordedGoal;
  const missing=Math.max(0,goal-inventory.recorded);
  const fields={
    HEROINE_NAME:heroineName,HEROINE_ID:config.id,WIDTH:config.runtime.width,HEIGHT:config.runtime.height,
    VOICE:config.voice.speaker==='lada'?'Лада':config.voice.speaker,
    RECORDED:inventory.recorded,ADDITIONAL_TEXT:inventory.additionalText,RECORDED_GOAL:goal,
    GOAL_CLASS:missing?'pending':'ready',GOAL_STATUS:missing?'У роботі':'Досягнуто',
    GOAL_DETAIL:missing?`До цілі ще ${missing} записаних реплік.`:`Підписаний пакет містить щонайменше ${goal} унікальних записаних реплік.`,
    FPS_RANGE:evidence.fpsRange.map(n=>number(n)).join('–'),MEMORY_13:change(evidence.phone13.growthMB),MEMORY_SE:change(evidence.phoneSE.growthMB),
    PEAK_13:change(evidence.phone13.peakGrowthMB),PEAK_SE:change(evidence.phoneSE.peakGrowthMB),
    VOICE_WORK:missing?'Окремий етап: додаткові записи з голосом і синхронними кліпами. Для записів потрібен Sound; текстові варіанти не зараховуються як аудіозаписи.':'Ціль записаних реплік досягнута; далі перевірка різноманіття та довгих дзвінків.',
  };
  return template.replace(/\{\{([A-Z_0-9]+)\}\}/g,(_,name)=>{
    if(name==='CURRENT_PERFORMANCE')return renderCurrentEvidence(config,current);
    if(!Object.hasOwn(fields,name))throw Error('Status page: unknown template field '+name);
    return escapeHtml(fields[name]);
  });
}

export async function buildStatusPage(out,root=sourceRoot,config=ACTIVE_HEROINE,additionalDialogue){
  const options=additionalDialogue??{configured:heroineDialogueProfile(config).entries.filter(row=>row.kind==='text').map(row=>row.text)};
  const [template,inventory,evidence,current]=await Promise.all([
    readFile(join(root,'status/index.html'),'utf8'),collectSpeechInventory(out,config,options),collectHistoricalEvidence(root),collectCurrentEvidence(root,config),
  ]);
  const target=join(out,'status');
  await mkdir(target,{recursive:true});
  await writeFile(join(target,'index.html'),renderStatusPage(template,config,inventory,evidence,current));
  console.log('Release status:',JSON.stringify({heroine:config.id,...inventory}));
  return inventory;
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await buildStatusPage(resolve(process.argv[2]??'dist'));
