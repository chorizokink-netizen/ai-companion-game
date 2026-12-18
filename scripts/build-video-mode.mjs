import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile), digest=data=>createHash('sha256').update(data).digest('hex');
const output=resolve(process.argv[2]??'dist/video-mode');
await mkdir(join(output,'portraits'),{recursive:true});
await build({entryPoints:['preview/neural/entry.js'],bundle:true,format:'esm',target:'safari17',minify:true,define:{'import.meta.env.BASE_URL':'"./"'},outfile:join(output,'preview.js')});
await build({entryPoints:['src/ai/local-piper.worker.js'],bundle:true,format:'esm',target:'safari17',minify:true,outfile:join(output,'local-piper.worker.js')});
const shell=['index.html','preview.css','preview.js','local-piper.worker.js'];
await cp('preview/neural/index.html',join(output,'index.html'));
const css=await Promise.all(['preview/neural/preview.css','src/call-photos.css','preview/neural/photos-v3.css'].map(f=>readFile(f,'utf8')));
await writeFile(join(output,'preview.css'),css.join('\n'));
await cp('public/photos-v2',join(output,'photos-v2'),{recursive:true});
await cp('assets-src/neural-video/REAL-ESRGAN-LICENSE.txt',join(output,'REAL-ESRGAN-LICENSE.txt'));
shell.push(...['book','cup','dinner','guitar','window'].map(name=>'photos-v2/'+name+'.webp'));
await cp('public/voice',join(output,'voice'),{recursive:true,filter:f=>!f.endsWith('uk_UA-ukrainian_tts-medium.onnx')});
const tasks=[],packs=[];
const media=(...args)=>exec('ffmpeg',['-hide_banner','-loglevel','error','-y','-threads','2','-filter_threads','1',...args],{maxBuffer:1_000_000});
const ids=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const existingMedia=process.env.NEURAL_PREVIEW_REUSE_MEDIA;
if(existingMedia){
 await cp(join(existingMedia,'media-r4'),join(output,'media-r4'),{recursive:true});
 await cp(join(existingMedia,'portraits'),join(output,'portraits'),{recursive:true});
 shell.push(...ids.map(id=>'portraits/'+id+'.webp'));
}else{
for(const version of [1,2,4])for(const id of ids){
 const root=join('assets-src','neural-video','neural-packs','v'+version,id);
 const dir=join(output,'media-r4','neural-packs','v'+version,id);
 const manifest=JSON.parse(await readFile(join(root,'manifest.json')));
 await mkdir(dir,{recursive:true});
 const clips=[...Object.values(manifest.assets),...manifest.phrases];
 for(const p of clips)tasks.push(async()=>{
   const src=join(root,p.file), dst=join(dir,p.file);
   if(version===4){
     const authored=await readFile(src);
     if(authored.length!==p.bytes||digest(authored)!==p.sha256)throw Error('Invalid v4 source: '+id+'/'+p.file);
   }
   // Convert the untagged limited BT.601-derived source just like the
   // approved preview; retain the timing of the authored frames.
   const editList=version===4?['-ignore_editlist','1']:[];
   await media(...editList,'-i',src,'-map','0:v:0','-an',
     '-vf','colorspace=ispace=bt470bg:irange=tv:iprimaries=bt709:itrc=iec61966-2-1:all=bt709:range=tv:format=yuv420p,eq=contrast=1.05:saturation=1.07:brightness=-0.004,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
     '-c:v','libx264','-preset','veryfast','-crf','22','-threads','2','-pix_fmt','yuv420p',
     '-x264-params','colorprim=bt709:transfer=bt709:colormatrix=bt709',
     '-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
     '-movflags','+faststart',dst);
   if(p.text){
     // v4 is fragmented MP4; FFmpeg may drop the AAC samples unless we
     // ignore the edit list. The authored track itself begins at zero.
     // copyinkf also preserves non-key AAC packets in these fragments.
     // Older HD files use the matching (packet-identical) SD AAC track.
     const from=version===4?src:join('assets-src','neural-video','neural-packs','v1',id,p.file);
     const audio=dst.replace(/\.mp4$/,'.m4a');
     await media(...editList,'-i',from,'-map','0:a:0','-vn','-c:a','copy',...(version===4?['-copyinkf']:[]),'-movflags','+faststart',audio);
     if((await readFile(audio)).length<1024)throw Error('Missing AAC: '+id+'/'+p.file);
   }
   const bytes=await readFile(dst);
   p.bytes=bytes.length;p.sha256=digest(bytes);
   if(p.bytes>2*1024*1024)throw Error('Preview clip exceeds cap: '+p.file);
 });
 packs.push({manifest,clips,dir,id});
}
const workers=Number(process.env.NEURAL_BUILD_JOBS??4);
await Promise.all(Array.from({length:Math.max(1,Math.min(8,workers))},async()=>{while(tasks.length)await tasks.shift()();}));
for(const {manifest,clips,dir,id} of packs){
 const data=JSON.stringify(manifest,null,2)+'\n';
 const payload=clips.reduce((n,clip)=>n+clip.bytes,Buffer.byteLength(data));
 if(payload>(manifest.version===4?32_000_000:manifest.version===2?8_000_000:10*1024*1024))throw Error('Preview pack exceeds cap: '+id+' '+payload);
 await writeFile(join(dir,'manifest.json'),data);
 if(manifest.version===4){
   const poster='portraits/'+id+'.webp';
   await media('-i',join(dir,manifest.assets.listen.file),'-frames:v','1','-vf','scale=360:640','-c:v','libwebp','-quality','85',join(output,poster));
   shell.push(poster);
 }
}
}
const hash=createHash('sha256');
for(const name of shell)hash.update(await readFile(join(output,name)));
const sw=(await readFile('preview/neural/offline-template.js','utf8')).replace('__BUILD__',hash.digest('hex').slice(0,16)).replace('__SHELL__',JSON.stringify(shell));
await writeFile(join(output,'offline.js'),sw);
