import {createHash} from 'node:crypto';
import {readFile,readdir,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const [before,after,out,keysPath]=process.argv.slice(2);
assert(keysPath, 'Parameters: baseline-dist final-dist receipt.json approved-clips.json');
const expected=new Set(JSON.parse(await readFile(keysPath)));
assert(expected.size>0);
const actors=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const hash=b=>createHash('sha256').update(b).digest('hex');
const readJSON=async p=>JSON.parse(await readFile(p,'utf8'));
async function paths(dist,width){
  const root=join(dist,'video-mode');
  const js=await readFile(join(root,'preview.js'),'utf8');
  const tier=js.match(new RegExp(`media-mobile-${width}-[a-f0-9]{16}`))?.[0];
  assert(tier,'missing grade for '+width);
  return join(root,tier,'neural-packs','v4');
}
async function file(dir, name, data){
  assert.match(name,/^[a-z0-9][a-z0-9-]*\.(mp4|m4a)$/);
  const bytes=await readFile(join(dir,name));
  assert.equal(bytes.length,data.bytes,join(dir,name));
  assert.equal(hash(bytes),data.sha256,join(dir,name));
}
const tiers=[];
for(const width of [540,720]){
  const [base,next]=await Promise.all([paths(before,width),paths(after,width)]);
  const checked=new Set(), totals=[];
  let audioCount=0,silenceCount=0;
  for(const id of actors){
    const was=join(base,id), now=join(next,id);
    const [a,b]=await Promise.all([readJSON(join(was,'manifest.json')),readJSON(join(now,'manifest.json'))]);
    assert(a.width===width&&b.width===width&&b.height===(width===540?960:1280));
    assert.equal(a.phrases.length,53);assert.equal(b.phrases.length,53);
    assert.deepEqual(Object.keys(a.assets).sort(),Object.keys(b.assets).sort());
    assert.equal(Object.keys(b.assets).length,6);
    for(const [key,asset] of Object.entries(b.assets)){
      assert.deepEqual(asset,a.assets[key],id+'/'+key+' unchanged state');
      await file(now,asset.file,asset);silenceCount++;
    }
    const beforeById=new Map(a.phrases.map(p=>[p.id,p]));
    for(const clip of b.phrases){
      const older=beforeById.get(clip.id),key=id+'/'+clip.id;
      assert(older, key);
      for(const field of ['id','file','text','tags','durationMs','tier','audio'])assert.deepEqual(clip[field],older[field],key+' '+field);
      assert.equal(clip.sha256!==older.sha256,expected.has(key),key+' changed by policy');
      if(expected.has(key))checked.add(key);
      await Promise.all([file(now,clip.file,clip),file(now,clip.file.replace(/\.mp4$/,'.m4a'),clip.audio)]);audioCount++;
    }
    const bytes=async dir=>(await Promise.all((await readdir(dir)).map(n=>stat(join(dir,n))))).reduce((s,p)=>s+p.size,0);
    const [oldBytes,bytesNow]=await Promise.all([bytes(was),bytes(now)]);
    assert(bytesNow<=12_000_000,id+' package above 12 MB');
    totals.push({id,oldBytes,bytesNow,delta:bytesNow-oldBytes});
  }
  assert.equal(audioCount,318);assert.equal(silenceCount,36);assert.deepEqual(checked,expected);
  tiers.push({width,audioCount,silenceCount,verifiableChanged:[...checked],totals});
}
await writeFile(out,JSON.stringify({tiers},null,2)+'\n');
