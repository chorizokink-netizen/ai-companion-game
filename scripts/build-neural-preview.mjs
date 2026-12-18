import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
const output=resolve(process.argv[2]??'dist/preview/neural');
await mkdir(join(output,'portraits'),{recursive:true});
await cp('public/neural-packs',join(output,'neural-packs'),{recursive:true});
await build({entryPoints:['preview/neural/entry.js'],bundle:true,format:'esm',target:'safari17',minify:true,define:{'import.meta.env.BASE_URL':'"./"'},outfile:join(output,'preview.js')});
const shell=['index.html','preview.css','preview.js'];
for(const name of shell.slice(0,2))await cp('preview/neural/'+name,join(output,name));
const media=(...args)=>execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],{stdio:['ignore','ignore','pipe']});
for(const id of ['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3']){
 const dir=join(output,'neural-packs','v1',id);
 const manifest=JSON.parse(await readFile(join(dir,'manifest.json')));
 const poster='portraits/'+id+'.webp';
 media('-i',join(dir,manifest.assets.listen.file),'-frames:v','1','-vf','scale=360:640','-c:v','libwebp','-quality','85',join(output,poster));
 shell.push(poster);
 for(const p of manifest.phrases){
   const file=join(dir,p.file);
   media('-i',file,'-vn','-map','0:a:0','-c:a','copy','-movflags','+faststart',file.replace(/\.mp4$/,'.m4a'));
 }
}
const hash=createHash('sha256');
for(const name of shell)hash.update(await readFile(join(output,name)));
const sw=(await readFile('preview/neural/offline-template.js','utf8')).replace('__BUILD__',hash.digest('hex').slice(0,16)).replace('__SHELL__',JSON.stringify(shell));
await writeFile(join(output,'offline.js'),sw);
