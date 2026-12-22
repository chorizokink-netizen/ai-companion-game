import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {cp,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {stageNeuralV8} from './stage-neural-v8.mjs';

// This entry is only used for named state-review artifacts while the voiced
// release input is missing. The normal Pages build uses the release gate.
const root=resolve(process.argv[2]??'dist/video-mode');
const v8=await stageNeuralV8(root,{reviewOnly:true});
await build({entryPoints:['preview/neural/entry.js'],bundle:true,format:'esm',target:'safari17',minify:true,define:{
 'import.meta.env.BASE_URL':'"./"',
 __VERIFIED_V3_RELEASE__:'null',
 __MOBILE_540_RELEASE__:'null',
 __MOBILE_720_RELEASE__:'null',
 __V8_MOBILE_540_RELEASE__:JSON.stringify(v8[540]),
 __V8_MOBILE_720_RELEASE__:JSON.stringify(v8[720]),
},outfile:join(root,'preview-v8.js')});
const index=(await readFile('preview/neural/index.html','utf8')).replace('src="./preview.js"','src="./preview-v8.js"');
await writeFile(join(root,'v8.html'),index);
const styles=await Promise.all(['preview/neural/preview.css','preview/neural/handheld-v1.css','src/call-photos.css','preview/neural/photos-v3.css'].map(f=>readFile(f,'utf8')));
await writeFile(join(root,'preview.css'),styles.join('\n'));
for(const f of ['h264-packed-core.mjs','h264-packed-core.wasm'])await cp('preview/neural/ffmpeg-wasm/runtime/'+f,join(root,f));

// Use the same offline worker as the Pages shell, with only files emitted by
// this isolated state build. This avoids a 404 and stale mixed test fixtures.
const shell=['v8.html','preview-v8.js','preview.css','h264-packed-core.mjs','h264-packed-core.wasm',
 ...['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'].map(id=>'portraits-v8/'+id+'.webp')];
const hash=createHash('sha256');
for(const name of shell)hash.update(await readFile(join(root,name)));
const worker=(await readFile('preview/neural/offline-template.js','utf8'))
 .replace('__BUILD__',hash.digest('hex').slice(0,16)).replace('__SHELL__',JSON.stringify(shell));
await writeFile(join(root,'offline.js'),worker);
