import {ACTIVE_HEROINE} from '../shared/heroine-config.mjs';
import {MARKO_ENABLED} from '../shared/companions.mjs';
import {assertVideoCompanionsClean,videoCompanionIds as portraits} from './video-companion-output.mjs';
import assert from 'node:assert/strict';
import {readdir,readFile,stat} from 'node:fs/promises';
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
await assertVideoCompanionsClean(root);
const counts={}, lines=new Set(), selfieHashes=new Set();
let selfieBytes=0;
const bounded=ACTIVE_HEROINE.mode==='validated-master';
const boundedDirs=(await readdir(video)).filter(path=>/^media-mobile-540-[a-f0-9]{16}$/.test(path));
if(bounded){assert.equal(boundedDirs.length,1);assert(!(await readdir(video)).some(path=>path==='media-r5'||/^media-mobile-720-/.test(path)),'Replacement must ship only bounded runtime');}
for(const id of portraits){
  const dir=join(video,bounded?boundedDirs[0]:'media-r5','neural-packs','v4',id);
  const bytes=await readFile(join(dir,'manifest.json'));
  const pack=readNeuralManifest(JSON.parse(bytes),id,new URL('https://example.test/'),4,bytes.length,bounded?'mobile-540':'standard');
  const leonid=Object.values(pack.assets).filter(x=>x.source==='leonid-v4');
  assert.equal(leonid.length,ACTIVE_HEROINE.mode==='legacy'&&id.endsWith('-1')?6:0);
  const extra=pack.phrases.filter(x=>x.tier==='background');
  assert.equal(extra.length,30);
  for(const clip of [...Object.values(pack.assets),...pack.phrases]){
    const body=await readFile(join(dir,clip.file));
    assert.equal(body.length,clip.bytes);
    assert.equal(createHash('sha256').update(body).digest('hex'),clip.sha256);
    if(clip.text){const audio=await readFile(join(dir,clip.file.replace(/\.mp4$/,'.m4a')));assert(audio.length>=1024);if(ACTIVE_HEROINE.mode==='validated-master'){assert.equal(audio.length,clip.audio?.bytes);assert.equal(createHash('sha256').update(audio).digest('hex'),clip.audio?.sha256);}}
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
assert.equal(lines.size,MARKO_ENABLED?60:30);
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
   assert(bytes<=(ACTIVE_HEROINE.mode==='legacy'?graphicsBudget(id):12_000_000),'Handset pack exceeds cap: '+id+' / '+width);
   graphicsPackBytes[width][id]={bytes,baseline:ACTIVE_HEROINE.mode==='legacy'?graphicsBaselineBytes[id]:null};
  }
 }
}
const bytes=await size(root), videoBytes=await size(video);
assert(bytes<480_000_000,'Pages release exceeds the internal static budget');
console.log(JSON.stringify({bytes,videoBytes,packBytes:counts,graphicsPackBytes,newLines:lines.size,newClips:portraits.length*30,selfies:selfieHashes.size,selfieBytes},null,2));
