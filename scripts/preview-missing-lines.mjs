// Rebuild: node scripts/preview-missing-lines.mjs
// Check byte reproducibility: node scripts/preview-missing-lines.mjs --check
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRichLocalDialogue,richCorpora} from '../src/ai/rich-local-dialog.mjs';
import {choosePiperStyle} from '../src/ai/piper-style.mjs';
import {previewDialogueKey,selectPreviewDialogueClip} from '../preview/neural/preview-missing-lines-match.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const read=path=>JSON.parse(readFileSync(join(root,path),'utf8'));
const reviewPath='status/review/dialog-rich/scenarios.json';
const dest=join(root,'status/review/neural-preview/missing-lines.json');
const scenarios=read(reviewPath);
const casts=[
  {id:'mira',gender:'female',actor:'mira',piper:{speaker:'lada',speakerId:0}},
  {id:'marko',gender:'male',actor:'mark',piper:{speaker:'mykyta',speakerId:1}},
];
// One illustrative ordinary-call prompt sequence for each documented #94
// intent. These are authored stimuli, not user-transcript samples.
const probes={
  greeting:['Привіт!','Добрий день!','Добрий вечір!','Вітаю!'],
  wellbeing:['Як у тебе справи?','Як ти почуваєшся?','Чи все у тебе гаразд?','Як твій настрій?'],
  sadness:['Мені сумно.','Сьогодні був важкий день.','Щось мені зовсім погано.','У мене нічого не склалося.'],
  loneliness:['Мені самотньо.','Сьогодні ні з ким поговорити.','Усі роз’їхалися, вдома тихо.','Немає з ким побути.'],
  tired:['Я дуже втомився.','Геть немає сил.','Та просто ноги гудуть.','Я змучений після дня.'],
  joy:['Сьогодні радію.','Усе вдалося!','Я така щаслива!','У мене хороша новина!'],
  work:['Трохи хвилююся через роботу.','У мене співбесіда завтра.','На роботі дедлайн.','Мій керівник дав нове завдання.'],
  study:['Готуюся до іспиту.','Я вчуся весь вечір.','Залишився один розділ.','Не можу зрозуміти конспект.'],
  relationships:['Ми з подругою посварилися.','Хочу написати їй.','Вона сказала, що я її не слухаю.','Ми з другом нарешті поговорили.'],
  weather:['За вікном сьогодні дощ.','У нас спека.','Додому добіг без парасолі.','На вулиці сніг.'],
  food:['Хочу щось поїсти.','Мабуть, зроблю суп.','Я люблю борщ.','Яка їжа тобі подобається?'],
  sleep:['Не можу заснути.','Я хочу спати.','Досі не сплю.','Важко заснути сьогодні.'],
  joke:['Розкажи короткий жарт.','Ще один жарт.','Ха, це було смішно.','Розкажи анекдот.'],
  persona:['Розкажи про себе.','Хто ти насправді?','Що ти любиш?','Що тобі цікаво?'],
  goodbye:['Бувай!','До зустрічі!','До завтра!','На добраніч.'],
  clarify:['Я не зрозумів.','Повтори, будь ласка.','Можеш сказати інакше?','Не розчув останнього речення.'],
  general:['Послухай, тут така історія.','І що далі?','Я тобі розкажу дещо.','Ну й от що сталося.'],
};
const fresh=gender=>{
  const kv=new Map();
  let time=Date.UTC(2026,0,1,18);
  const dialogue=createRichLocalDialogue(gender,{
    getItem:key=>kv.get(key)??null,setItem:(key,value)=>kv.set(key,value),removeItem:key=>kv.delete(key)
  },true,{now:()=>time});
  return {dialogue,tick(){time+=5000;}};
};
function castSwap(input,cast){
  return cast==='mira'
   ? input.replace(/(?<![\p{L}])(?:Марку|Марко)(?![\p{L}])/giu,word=>word.toLocaleLowerCase('uk')==='марку'?'Міро':'Міра')
   : input.replace(/(?<![\p{L}])(?:Міро|Міра)(?![\p{L}])/giu,word=>word.toLocaleLowerCase('uk')==='міро'?'Марку':'Марко');
}
const counts={};
const lines=[];
const eligible={};
for(const cast of casts){
  const portraits=Array.from({length:3},(_,i)=>`${cast.id}-${i+1}`);
  const manifests=portraits.flatMap(p=>[1,2].map(v=>read(`public/neural-packs/v${v}/${p}/manifest.json`)));
  const cacheByAny=text=>manifests.find(manifest=>selectPreviewDialogueClip(manifest,text));
  const canonical=new Map(Object.entries(richCorpora[cast.id]).flatMap(([intent,entries])=>entries.map((text,index)=>[previewDialogueKey(text),{intent,index,text}])));
  const records=new Map();
  let total=0, staticHits=0, cached=0, hits=0;
  function record(result,kind){
    total++;
    const key=previewDialogueKey(result.text);
    const line=canonical.get(key);
    // Exact literal equality excludes contextual rewrites that introduce an
    // individual name, a recalled fact, or other variable private content.
    if(!line||line.text!==result.text)return;
    staticHits++;
    if(cacheByAny(line.text)){cached++;return;}
    hits++;
    const cur=records.get(key)??{...line,authoredScenarioHits:0,representativeProbeHits:0,mood:result.reaction?.mood??'neutral',voiceStyle:result.reaction?.voiceStyle??choosePiperStyle(result.text),gesture:result.reaction?.gesture??'nod'};
    cur[kind]++;
    records.set(key,cur);
  }
  for(const scene of scenarios){
    const sample=fresh(cast.gender);
    sample.dialogue.greeting();
    for(const input of scene.turns){
      sample.tick();record(sample.dialogue.reply(scene.persona===cast.id?input:castSwap(input,cast.id)),'authoredScenarioHits');
    }
  }
  for(const seq of Object.values(probes)){
    // Include both the opening turn for each probe and a short topical
    // exchange so subsequent non-repeating choices can earn real replay hits.
    for(const input of seq){
      const isolated=fresh(cast.gender);
      isolated.tick();record(isolated.dialogue.reply(input),'representativeProbeHits');
    }
    const topical=fresh(cast.gender);
    for(const input of seq){
      topical.tick();record(topical.dialogue.reply(input),'representativeProbeHits');
    }
  }
  const score=row=>3*row.authoredScenarioHits+row.representativeProbeHits;
  const ranked=[...records.values()].sort((a,b)=>score(b)-score(a)||b.authoredScenarioHits-a.authoredScenarioHits||
    (a.intent<b.intent?-1:a.intent>b.intent?1:0)||a.index-b.index);
  if(ranked.length<30)throw Error(`Insufficient eligible clips for ${cast.id}: ${ranked.length}`);
  eligible[cast.id]=ranked.length;
  counts[cast.id]={dialogueTurnsReplayed:total,staticCorpusHits:staticHits,alreadyCachedStaticHits:cached,uncachedStaticHits:hits,eligibleUniqueLines:ranked.length};
  ranked.slice(0,30).forEach((row,index)=>lines.push({
    id:`rich-${cast.id}-${row.intent}-${String(row.index+1).padStart(2,'0')}`,
    rankWithinPersona:index+1,persona:cast.id,actor:cast.actor,portraitIds:portraits,piper:cast.piper,
    text:row.text,intent:row.intent,corpusOrdinal:row.index+1,
    mood:row.mood,voiceStyle:row.voiceStyle,gesture:row.gesture,
    benchmark:{weightedScore:score(row),authoredScenarioHits:row.authoredScenarioHits,representativeProbeHits:row.representativeProbeHits},
  }));
}
const out={
  version:1,
  language:'uk-UA',
  handoff:'Пакет для Inal: згенерувати репліки дослівно з text для вказаних портретів; стани, ідентичність і кадрування лишити як у #102.',
  dialogueSource:{pullRequest:94,linesPerPersona:306,files:['src/ai/local-dialog/mira.json','src/ai/local-dialog/marko.json']},
  packReference:{pullRequest:102,revision:2,width:720,height:1280,fps:25,videoCodec:'H.264',subtitleTextField:'text'},
  ranking:{method:'weighted-qa-replay',realUsageTelemetry:false,notes:'Порядок оцінено на відтворюваних тестових діалогах, не на статистиці гравців. 30 статичних реплік на кожного персонажа. Вага: 3 × попадання в редакційних сценаріях #94 + попадання у відкритих синтетичних пробах за 17 намірами. Репліки, які вже є в SD/HD пакеті дослівно або за безпечним еквівалентом, не включено. Імена, змінні підстановки й приватні транскрипти не використовуються.',scenarioFile:reviewPath,generator:'scripts/preview-missing-lines.mjs',matcher:'preview/neural/preview-missing-lines-match.mjs',sourceCounts:counts},
  lineCount:lines.length,
  lines,
};
const serialized=JSON.stringify(out,null,2)+'\n';
if(process.argv.includes('--check')){
  if(readFileSync(dest,'utf8')!==serialized)throw Error('missing-lines.json is stale');
}else writeFileSync(dest,serialized);
console.log(JSON.stringify({lines:lines.length,eligible,counts}));
