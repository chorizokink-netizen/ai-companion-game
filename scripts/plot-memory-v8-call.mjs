import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const [dir]=process.argv.slice(2);
const runs=(await Promise.all(['before','after'].map(async name=>{
 try{return JSON.parse(await readFile(join(dir,name+'.json'),'utf8'));}
 catch{return null;}
}))).filter(Boolean);
const escape=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const curves=runs.filter(r=>r.samples.length>1).map(r=>({...r,values:r.samples.map(s=>[s.t,(s.bytes-r.samples[0].bytes)/1e6])}));
const w=960,h=480,l=78,right=930,top=82,bot=382;
const ys=[0,30,...curves.flatMap(r=>r.values.map(p=>p[1]))];
const low=Math.floor(Math.min(...ys)/25)*25,high=Math.ceil(Math.max(...ys)/25)*25+1;
const tmax=Math.max(1200,...curves.flatMap(r=>r.values.map(p=>p[0])));
const x=t=>l+(right-l)*t/tmax,y=v=>bot-(bot-top)*(v-low)/(high-low);
const caption=(x,y,text,attrs='')=>`<text x="${x}" y="${y}" ${attrs}>${escape(text)}</text>`;
const text=[caption(l,31,'Neural V8 · 1080 × 1920 · '+(runs[0]?.device??'no browser result'),'font-size="22" font-weight="700"'),
 caption(l,56,'WebKit PSS relative to first visible listening frame · independent CI runner'),
 caption(l,430,'Elapsed seconds · dashed line = +30 decimal MB limit')];
const lines=[];
for(let i=0;i<=6;i++){
 const v=Math.round(i*1200/6),xx=x(v);
 lines.push(`<path d="M${xx} ${top}V${bot}" stroke="#2f4154"/>`);
 text.push(caption(xx,406,v,'text-anchor="middle"'));
}
for(let i=0;i<=5;i++){
 const v=low+(high-low)*i/5,yy=y(v);
 lines.push(`<path d="M${l} ${yy}H${right}" stroke="#2f4154"/>`);
 text.push(caption(l-10,yy+5,Math.round(v),'text-anchor="end"'));
}
lines.push(`<path d="M${l} ${y(30)}H${right}" stroke="#e9b879" stroke-dasharray="7 5"/>`);
for(const [i,r] of runs.entries()){
 const color=r.arm==='after'?'#69e7cd':'#88a8fa';
 const curve=curves.find(c=>c.arm===r.arm);
 if(curve){
  lines.push(`<polyline fill="none" stroke="${color}" stroke-width="2.5" points="${curve.values.map(([t,v])=>x(t).toFixed(1)+','+y(v).toFixed(1)).join(' ')}"/>`);
 }
 text.push(caption(l+i*430,454,`${r.arm}: ${r.memoryDeltaBytes===null?'no result':(r.memoryDeltaBytes/1e6).toFixed(1)+' MB'} · ${r.failure?'failed':r.acceptanceRun?'1,200 s':'diagnostic only'}`,`fill="${color}"`));
}
await writeFile(join(dir,'memory.svg'),`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="14" fill="#121d2c"/><g fill="#e1e9fa" font-family="system-ui,sans-serif" font-size="13">${lines.join('')}${text.join('')}</g></svg>\n`);
