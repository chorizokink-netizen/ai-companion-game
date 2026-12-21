import {execFile} from 'node:child_process';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import sharp from 'sharp';
import {graphicsBaselineBytes,graphicsBudget,graphicsHairRegion} from './stage-video-graphics-v1.mjs';

const exec=promisify(execFile);
const [web='dist/video-mode',before=join(web,'media-r5','neural-packs','v4'),out='status/review/graphics-v1']=process.argv.slice(2);
await mkdir(out,{recursive:true});
const variants=(await readdir(web)).filter(p=>/^media-mobile-(540|720)-[a-f0-9]{16}$/.test(p));
if(variants.length!==2)throw Error('Both graded tiers must be present in review');
const release=Object.fromEntries(variants.map(p=>[p.match(/mobile-(540|720)/)[1],p]));
const profiles={};
for(const [width,path] of Object.entries(release)){
 profiles[width]={path,portraits:{}};
 for(const [id,baseline] of Object.entries(graphicsBaselineBytes)){
  const dir=join(web,path,'neural-packs','v4',id);
  const bytes=await readFile(join(dir,'manifest.json'));
  const manifest=JSON.parse(bytes),rows=[...Object.values(manifest.assets),...manifest.phrases];
  if(manifest.phrases.some(x=>!x.audio))throw Error('Unsigned recorded audio '+id);
  const total=bytes.length+rows.reduce((n,x)=>n+x.bytes+(x.audio?.bytes??0),0);
  if(total>graphicsBudget(id))throw Error('Pack over budget: '+id);
  profiles[width].portraits[id]={bytes:total,baselineMobileBytes:baseline,
   deltaPct:Math.round((total/baseline-1)*10000)/100,videoClips:rows.length,aacSidecars:manifest.phrases.length};
 }
}
const faces=['mira-1','marko-1'];
const frame=async file=>(await exec('ffmpeg',['-hide_banner','-loglevel','error','-ss','1','-i',file,
 '-frames:v','1','-threads','1','-f','image2pipe','-c:v','png','-'],{encoding:'buffer',maxBuffer:6_000_000})).stdout;
const notes={sample:'Source and corrected outputs at 1.000 s, 720×1280 listening loops; studio luma from decoded RGB where specified.',profiles,faces:{}};
const labels=[],tiles=[];
function text(x,y,value,size=20,color='#dce7f1'){
 labels.push(`<text x="${x}" y="${y}" fill="${color}" font-family="DejaVu Sans" font-size="${size}">${value}</text>`);
}
const w=1200,h=995;
for(const [i,id] of faces.entries()){
 const descriptor=JSON.parse(await readFile(join(before,id,'manifest.json'),'utf8'));
 const base=await frame(join(before,id,descriptor.assets.listen.file));
 const improved=await frame(join(web,release[720],'neural-packs','v4',id,descriptor.assets.listen.file));
 const shape={width:720,height:1280};
 const samples={forehead:{left:280,top:220,width:145,height:85},shirt:{left:187,top:740,width:340,height:204}};
 async function metric(image){
  const stats={};
  for(const [key,rect] of Object.entries(samples)){
   const raw=await sharp(image).extract(rect).removeAlpha().raw().toBuffer();
   const y=[];
   for(let p=0;p<raw.length;p+=3)y.push(Math.round(.2126*raw[p]+.7152*raw[p+1]+.0722*raw[p+2]));
   y.sort((a,b)=>a-b);
   stats[key]={p05:y[Math.floor(.05*y.length)],p50:y[Math.floor(.50*y.length)],p95:y[Math.floor(.95*y.length)],
    bright220Pct:Math.round(10000*y.filter(z=>z>=220).length/y.length)/100};
  }
  const grey=await sharp(image).greyscale().extractChannel(0).raw().toBuffer();
  const blurred=await sharp(image).greyscale().blur(2.2).extractChannel(0).raw().toBuffer();
  const mask=graphicsHairRegion(id,shape.width,shape.height).subarray(-grey.length);
  const fringe=[];
  for(let p=0;p<grey.length;p++)if(mask[p]>150&&blurred[p]>24&&blurred[p]<148&&grey[p]-blurred[p]>6)
   fringe.push(grey[p]-blurred[p]);
  stats.hairBand={positiveEdgeSamples:fringe.length,positiveEdgeMean:Math.round(100*fringe.reduce((a,b)=>a+b,0)/Math.max(1,fringe.length))/100};
  return stats;
 }
 notes.faces[id]={before:await metric(base),after:await metric(improved)};
 const left=34+i*590, top=133;
 text(left,102,id==='mira-1'?'Міра':'Марко',32,'#fff');
 for(const [j,shot] of [base,improved].entries()){
  const x=left+j*277;
  text(x,top,j?'Після':'До',19,j?'#8cdfad':'#cbd6e0');
  tiles.push({input:await sharp(shot).resize(252,448).toBuffer(),left:x,top:top+14});
  const rect={left:id==='mira-1'?124:186,top:id==='mira-1'?126:148,width:255,height:118};
  tiles.push({input:await sharp(shot).extract(rect).resize(252,116).toBuffer(),left:x,top:655});
  const levels=notes.faces[id][j?'after':'before'];
  text(x,619,'Шкіра p95: '+levels.forehead.p95+' · одяг p95: '+levels.shirt.p95,16);
  text(x,795,'Світлі крайові пікселі: '+levels.hairBand.positiveEdgeSamples,15);
 }
}
text(34,54,'Тихо вдома · відео до / після',36,'#fff');
text(34,841,'Парні кадри 1,000 с · 720×1280 · волосся: однаковий кроп і масштаб',20);
text(34,884,'iPhone 13 / 13 mini та новіші: 720×1280 · iPhone SE: 540×960',20);
text(34,927,'У кожному профілі 59 відео + 53 незмінені AAC на портрет.',18);
text(34,960,'p95 — рівень яскравості, нижче якого лежить 95% пікселів вибірки.',16,'#a8b8c5');
const base=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#13202b"/>${labels.join('')}</svg>`);
await sharp(base).composite(tiles).webp({quality:90}).toFile(join(out,'video-before-after.webp'));
await writeFile(join(out,'video-media-metrics.json'),JSON.stringify(notes,null,2)+'\n');
console.log(JSON.stringify(notes));
