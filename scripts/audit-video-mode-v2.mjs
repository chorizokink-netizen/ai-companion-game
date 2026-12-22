import assert from 'node:assert/strict';
import {readdir,readFile,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {videoSelfieFiles,videoSelfieMaxBytes,videoSelfieScenes} from '../src/call-video-handheld.js';
import {continuitySelfieFiles} from '../src/call-selfie-continuity.js';
import {readNeuralManifest} from '../src/ai/neural-pack-v1.js';
import {graphicsBaselineBytes,graphicsBudget} from './stage-video-graphics-v1.mjs';
import {ENABLED_COMPANION_IDS,ENABLED_NEURAL_PORTRAIT_IDS,MARKO_ENABLED} from '../shared/companion-roster.mjs';
import {assertShippedCompanionAssets,castGenders,isMarkoAsset} from './companion-build-assets.mjs';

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
const portraits=ENABLED_NEURAL_PORTRAIT_IDS;
await assertShippedCompanionAssets(root);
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
assert.equal(lines.size,30*ENABLED_COMPANION_IDS.length);
const expectedSelfies=portraits.length*videoSelfieScenes.length+portraits.flatMap(id=>continuitySelfieFiles(id)).length;
assert.equal(selfieHashes.size,expectedSelfies);
assert(selfieBytes<=expectedSelfies*videoSelfieMaxBytes,'Video selfie payload too large');
assert(!(await readdir(root)).some(path=>path==='neural-packs'||/^selfies-v\d+$/.test(path)),'Video media do not belong in the 3D root');
const sw=await readFile(join(root,'sw.js'),'utf8');
const release=JSON.parse(sw.match(/^const release = (.*);$/m)?.[1]??'null');
assert.deepEqual(release?.enabledCompanionIds,ENABLED_COMPANION_IDS);
assert.deepEqual(Object.keys(release.rocketboxModels),castGenders);
if(!MARKO_ENABLED){
 const refs=[...release.buildAssets,...Object.keys(release.modelHashes),...Object.keys(release.voiceAssets),...Object.values(release.callPosters)];
 assert(!refs.some(isMarkoAsset),'Root precache advertises a disabled asset');
 const html=await readFile(join(root,'index.html'),'utf8');
 const posters=JSON.parse(html.match(/<script id="boot-posters" type="application\/json">(.*?)<\/script>/)?.[1]??'null');
 assert(!posters?.male&&!posters?.rocketbox?.male&&posters?.female,'Boot HTML must embed only Mira');
 const preview=await readFile(join(root,'preview/neural/index.html'),'utf8');
 assert(preview.includes('../../video-mode/'),'Historic preview must not reintroduce a disabled roster');
}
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
const bytes=await size(root), videoBytes=await size(video);
assert(bytes<480_000_000,'Pages release exceeds the internal static budget');
console.log(JSON.stringify({bytes,videoBytes,packBytes:counts,graphicsPackBytes,newLines:lines.size,newClips:portraits.length*30,selfies:selfieHashes.size,selfieBytes},null,2));
