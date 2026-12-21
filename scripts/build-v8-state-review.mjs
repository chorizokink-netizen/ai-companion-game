import {build} from 'esbuild';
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
