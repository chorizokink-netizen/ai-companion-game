import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const [argDir,pattern='extended',argN='50']=process.argv.slice(2);
assert.ok(argDir&&['comparison','extended'].includes(pattern),'Provide a results directory and comparison or extended prefix');
const dir=path.resolve(argDir),expected=Number(argN);
assert.ok(Number.isInteger(expected)&&expected>0&&expected%2===0);
const samples=[];
const metric=(rows,field)=>{
  const sorted=rows.map(r=>Number.isFinite(r[field])?r[field]:Infinity).sort((a,b)=>a-b);
  const at=q=>{const x=sorted[Math.ceil(q*sorted.length)-1];return Number.isFinite(x)?Math.round(x*10)/10:null;};
  return {n:rows.length,p50:at(.5),p95:at(.95),max:at(1),notMeasured:sorted.filter(x=>!Number.isFinite(x)).length};
};
const id=row=>[row.portrait,row.trial,row.clip].join('/');
for(const engine of ['chromium','webkit']){
  const read=async variant=>{
    const f=path.join(dir,pattern+'-'+engine+'-'+variant+'.json');
    const data=JSON.parse(await fs.readFile(f,'utf8'));
    assert.equal(data.engine,engine);assert.equal(data.variant,variant);
    assert.equal(data.n,expected);assert.equal(data.rows.length,expected);
    assert.equal(new Set(data.rows.map(id)).size,expected);
    for(const portrait of ['mira-1','marko-1'])assert.equal(data.rows.filter(r=>r.portrait===portrait).length,expected/2);
    return data;
  };
  const b=await read('baseline'),a=await read('prewarm');
  assert.equal(a.version,b.version);assert.equal(a.device,b.device);assert.equal(a.assetSource,b.assetSource);
  assert.deepEqual(a.rows.map(id).sort(),b.rows.map(id).sort(),'Unmatched inputs/signed states');
  const summary=rows=>{
    // Keep unavailable/uncounted audible dispatches as missing, not zeros.
    const speech=rows.map(r=>r.audioState==='playing'?r:{...r,firstSpeechDispatchMs:null});
    return {
      first:metric(rows,'ms'),fullyOpaque:metric(rows,'fullMs'),returnToListen:metric(rows,'returnToListenMs'),
      firstSpeechDispatch:metric(speech,'firstSpeechDispatchMs'),
      within300:rows.filter(r=>r.status==='visible'&&Number.isFinite(r.ms)&&r.ms<=300).length,
      shown:rows.filter(r=>r.status==='visible').length,
      warmedDecodedFrames:rows.filter(r=>r.warmedFrame).length,
    };
  };
  const before=summary(b.rows),after=summary(a.rows);
  const audioChange=before.firstSpeechDispatch.p95===null||after.firstSpeechDispatch.p95===null?null:
    Math.round((after.firstSpeechDispatch.p95-before.firstSpeechDispatch.p95)*10)/10;
  samples.push({engine,version:a.version,device:a.device,assetSource:a.assetSource,before,after,
    audioDispatchP95ChangeMs:audioChange,
    visualTargetMet:after.first.p95!==null&&after.first.p95<=300,
    allReturned:after.returnToListen.notMeasured===0,
    disclaimer:'Audio dispatch is not physical audible PCM. Signed static mirror, real Video/iframe app route, no physical iPhone test.'});
}
console.log(JSON.stringify({pairedRunsPerVariantPerEngine:expected,samples},null,2));
