import assert from 'node:assert/strict';
import {readdir,readFile,rm,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {videoSelfieFiles,videoSelfieMaxBytes,videoSelfieScenes} from '../src/call-video-handheld.js';
import {continuitySelfieFiles} from '../src/call-selfie-continuity.js';
import {readNeuralManifest} from '../src/ai/neural-pack-v1.js';
import {graphicsBaselineBytes,graphicsBudget} from './stage-video-graphics-v1.mjs';

const root=resolve(process.argv[2]??'dist'), video=join(root,'video-mode');
async function size(dir){
  let bytes=0;
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const path=join(dir,entry.name);
    assert(!entry.isSymbolicLink(),'Pages must not include symlinks: '+path);
    bytes+=entry.isDirectory()?await size(path):(await stat(path)).size;
  }
  return bytes;
}
const portraits=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const counts={}, lines=new Set(), selfieHashes=new Set();
let selfieBytes=0;
for(const id of portraits){
  const dir=join(video,'media-r5','neural-packs','v4',id);
  const bytes=await readFile(join(dir,'manifest.json'));
  const pack=readNeuralManifest(JSON.parse(bytes),id,new URL('https://example.test/'),4,bytes.length);
  const leonid=Object.values(pack.assets).filter(x=>x.source==='leonid-v4');
  assert.equal(leonid.length,id.endsWith('-1')?6:0);
  const extra=pack.phrases.filter(x=>x.tier==='background');
  assert.equal(extra.length,30);
  for(const clip of [...Object.values(pack.assets),...pack.phrases]){
    const body=await readFile(join(dir,clip.file));
    assert.equal(body.length,clip.bytes);
    assert.equal(createHash('sha256').update(body).digest('hex'),clip.sha256);
    if(clip.text)assert((await stat(join(dir,clip.file.replace(/\.mp4$/,'.m4a')))).size>=1024);
    if(clip.tier==='background')lines.add(clip.text);
  }
  for(const file of [...videoSelfieFiles(id),...continuitySelfieFiles(id)]){
    const body=await readFile(join(video,file));
    assert(body.length>1024&&body.length<=videoSelfieMaxBytes&&body[0]===255&&body[1]===216,'Invalid video selfie: '+file);
    const digest=createHash('sha256').update(body).digest('hex');
    assert(!selfieHashes.has(digest),'Duplicate still: '+file);
    selfieHashes.add(digest);
    selfieBytes+=body.length;
  }
  counts[id]=await size(dir);
}
assert.equal(lines.size,60);
const expectedSelfies=portraits.length*videoSelfieScenes.length+portraits.flatMap(id=>continuitySelfieFiles(id)).length;
assert.equal(selfieHashes.size,expectedSelfies);
assert(selfieBytes<=expectedSelfies*videoSelfieMaxBytes,'Video selfie payload too large');
assert(!(await readdir(root)).some(path=>path==='neural-packs'||/^selfies-v\d+$/.test(path)),'Video media do not belong in the 3D root');
const sw=await readFile(join(root,'sw.js'),'utf8');
assert(!/video-mode\/(?:media|index|selfies)|neural-packs\/v4/.test(sw),'The 3D worker must not precache v4');
const graphicsPackBytes={};
const graded=(await readdir(video)).filter(path=>/^media-mobile-720-[a-f0-9]{16}$/.test(path));
if(graded.length){
 assert.equal(graded.length,1);
 const mobile=(await readdir(video)).filter(path=>/^media-mobile-540-[a-f0-9]{16}$/.test(path));
 assert.equal(mobile.length,1);
 for(const [width,release] of [[540,mobile[0]],[720,graded[0]]]){
  graphicsPackBytes[width]={};
  for(const id of portraits){
   const dir=join(video,release,'neural-packs','v4',id);
   const body=await readFile(join(dir,'manifest.json'));
   const pack=readNeuralManifest(JSON.parse(body),id,'https://audit.invalid/',4,body.length,'mobile-'+width);
   let bytes=body.length;
   for(const clip of [...Object.values(pack.assets),...pack.phrases]){
    const movie=await readFile(join(dir,clip.file));
    assert.equal(movie.length,clip.bytes);
    assert.equal(createHash('sha256').update(movie).digest('hex'),clip.sha256);
    bytes+=movie.length;
    if(clip.text){
     const audio=await readFile(join(dir,clip.file.replace(/\.mp4$/,'.m4a')));
     assert.equal(audio.length,clip.audio.bytes);
     assert.equal(createHash('sha256').update(audio).digest('hex'),clip.audio.sha256);
     bytes+=audio.length;
    }
   }
   assert.equal(await size(dir),bytes,'Unexpected graded video payload: '+id);
   assert(bytes<=graphicsBudget(id),'Graded pack exceeds +20%: '+id+' / '+width);
   graphicsPackBytes[width][id]={bytes,baseline:graphicsBaselineBytes[id]};
  }
 }
}
const v8PackBytes={};
const v8ReleaseDirs=(await readdir(video)).filter(path=>/^media-v8-(?:540|720)-[a-f0-9]{16}$/.test(path));
if(v8ReleaseDirs.length){
 assert.equal(v8ReleaseDirs.length,2,'Need exactly two V8 runtime tiers');
 const newEntry=await readFile(join(video,'v8.html'),'utf8');
 assert(newEntry.includes('src="./preview-v8.js"'),'V8 shell has a stale script URL');
 const compiled=await readFile(join(video,'preview-v8.js'),'utf8');
 const digest=body=>createHash('sha256').update(body).digest('hex');
 for(const width of [540,720]){
  const release=v8ReleaseDirs.find(path=>path.startsWith('media-v8-'+width+'-'));
  assert(release&&compiled.includes(release+'/'),'V8 tier is not embedded in the shell');
  v8PackBytes[width]={};
  for(const id of portraits){
   const poster=await readFile(join(video,'portraits-v8',id+'.webp'));
   assert(poster.subarray(8,12).toString()==='WEBP','Missing V8 reserve/chooser portrait');
   const dir=join(video,release,'neural-packs','v8',id);
   const body=await readFile(join(dir,'manifest.json'));
   assert(compiled.includes(digest(body)),'Unsigned V8 pack '+id);
   const pack=readNeuralManifest(JSON.parse(body),id,'https://audit.invalid/',8,body.length,'mobile-'+width);
   assert(pack.phrases.some(x=>x.id==='intro-day')&&pack.phrases.some(x=>x.id==='intro-night'),'A silent V8 portrait cannot be published');
   let bytes=body.length;
   for(const clip of new Map([...Object.values(pack.assets),...pack.phrases].map(x=>[x.file,x])).values()){
    const movie=await readFile(join(dir,clip.file));
    assert.equal(movie.length,clip.bytes);
    assert.equal(digest(movie),clip.sha256);
    bytes+=movie.length;
    if(clip.audio){
     const audio=await readFile(join(dir,clip.file.replace(/\.mp4$/,'.m4a')));
     assert.equal(audio.length,clip.audio.bytes);
     assert.equal(digest(audio),clip.audio.sha256);
     bytes+=audio.length;
    }
   }
   assert.equal(await size(dir),bytes,'Unexpected V8 video payload: '+id);
   assert(bytes<=12_000_000,'V8 video package exceeds 12 MB: '+id);
   v8PackBytes[width][id]=bytes;
  }
 }
 // The old handset tiers are verified above for the engineering tests, but
 // are not part of the public default V8 call. Remove only those exact
 // generated folders from dist, never the source or standalone preview.
 for(const path of (await readdir(video)).filter(name=>/^media-mobile-(?:540|720)-[a-f0-9]{16}$/.test(name))){
  await rm(join(video,path),{force:true,recursive:true});
 }
}
const bytes=await size(root), videoBytes=await size(video);
assert(bytes<480_000_000,'Pages release exceeds the internal static budget');
console.log(JSON.stringify({bytes,videoBytes,packBytes:counts,graphicsPackBytes,v8PackBytes,newLines:lines.size,newClips:portraits.length*30,selfies:selfieHashes.size,selfieBytes},null,2));
