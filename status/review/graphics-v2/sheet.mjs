import {readFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import sharp from 'sharp';

const [input,target='status/review/graphics-v2/rocketbox-before-after.webp',profile='se']=process.argv.slice(2);
if(!input)throw Error('Usage: node sheet.mjs <review output> [target] [se|13]');
const labels=[['mira','Міра'],['marko','Марко']],times=[['day','День'],['evening','Вечір']];
const width=238,height=422,gutter=12,left=23,top=112,rowGap=44;
const W=2*left+4*width+3*gutter,H=top+2*height+rowGap+28;
const layers=[];
const svg=(body,w=W,h=H)=>Buffer.from(`<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg"><g font-family="DejaVu Sans, sans-serif">${body}</g></svg>`);
const cap=(str,x,y,size,fill='#eee9e2',weight=400)=>`<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}">${str}</text>`;
let graphics=cap('Тихо вдома · Rocketbox V2',left,43,29,'#fff6e8',700)
 +cap(`Міра й Марко · WebKit, емуляція iPhone ${profile==='se'?'SE':'13'} · однакова рамка дзвінка`,left,71,15,'#beb6a9');
for(const [row,[cast,name]] of labels.entries()){
 for(const [col,phase] of times.entries()){
  for(const [i,build] of ['before','after'].entries()){
   const x=left+(2*col+i)*(width+gutter),y=top+row*(height+rowGap);
   const img=await readFile(resolve(input,`${profile}-${cast}-${phase[0]}-${build}.png`));
   layers.push({input:await sharp(img).resize(width,height,{fit:'cover',position:'centre'}).toBuffer(),left:x,top:y});
   graphics+=cap(`${name} · ${phase[1]} · ${i?'Після':'До'}`,x,y-9,15,i?'#ffd496':'#ddd8ce',i?700:400);
  }
 }
}
layers.push({input:svg(graphics),left:0,top:0});
await mkdir(dirname(target),{recursive:true});
await sharp({create:{width:W,height:H,channels:3,background:'#191b1d'}}).composite(layers).webp({quality:90}).toFile(target);
