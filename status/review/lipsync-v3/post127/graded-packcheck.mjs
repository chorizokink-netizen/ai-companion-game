import {readFile,readdir,stat,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import assert from 'node:assert/strict';

const [before,after,output]=process.argv.slice(2);
assert(before&&after&&output,'Usage: node graded-packcheck.mjs <before dist> <after dist> <receipt.json>');
const ids=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const qa=JSON.parse(await readFile(new URL('./changes.json',import.meta.url),'utf8'));
const reports=[];
const h=b=>createHash('sha256').update(b).digest('hex');
for(const width of [540,720]){
 const paths=await Promise.all([before,after].map(async dist=>{
  const dir=resolve(dist,'video-mode');const shell=await readFile(join(dir,'preview.js'),'utf8');
  const tier=shell.match(new RegExp(`(media-mobile-${width}-[a-f0-9]{16})/`))?.[1];assert(tier);return join(dir,tier,'neural-packs/v4');
 }));
 let unchangedAAC=0,unchangedStates=0,improved=0;const totals=[];
 for(const id of ids){
  const [a,b]=await Promise.all(paths.map(async path=>{
   const dir=join(path,id),data=await readFile(join(dir,'manifest.json'));
   const m=JSON.parse(data.toString());const names=await readdir(dir);
   const bytes=(await Promise.all(names.map(async n=>(await stat(join(dir,n))).size))).reduce((x,y)=>x+y,0);
   return {dir,manifest:m,bytes};
  }));
  assert.equal(b.manifest.width,width);assert.equal(b.manifest.height,width===540?960:1280);
  totals.push({id,before:a.bytes,after:b.bytes,delta:b.bytes-a.bytes});
  const map=new Map(a.manifest.phrases.map(p=>[p.id,p]));
  assert.equal(b.manifest.phrases.length,map.size);
  for(const p of b.manifest.phrases){
   const old=map.get(p.id);assert(old?.audio&&p.audio);assert.equal(p.audio.sha256,old.audio.sha256);
   const audio=p.file.replace(/\.mp4$/,'.m4a');
   assert.equal(h(await readFile(join(b.dir,audio))),p.audio.sha256);unchangedAAC++;
   if(qa[id+'/'+p.id]){assert.notEqual(p.sha256,old.sha256);improved++;}
  }
  for(const [label,p] of Object.entries(b.manifest.assets)){
   assert.equal(p.sha256,a.manifest.assets[label].sha256);unchangedStates++;
  }
 }
 assert.equal(improved,16);assert.equal(unchangedAAC,318);assert.equal(unchangedStates,36);
 reports.push({width,unchangedAAC,unchangedStates,improved,totals});
}
await mkdir(dirname(output),{recursive:true});
await writeFile(output,JSON.stringify({reports},null,2)+'\n');
for(const r of reports){console.log(JSON.stringify({width:r.width,delta:r.totals.map(({id,delta})=>[id,delta]),max:Math.max(...r.totals.map(t=>t.after))}));}
assert(reports.every(r=>r.totals.every(t=>t.delta<=0)),'At least one graded portrait bundle grew');
