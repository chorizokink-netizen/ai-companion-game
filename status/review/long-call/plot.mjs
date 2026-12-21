import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';

const [file13,fileSE,output='memory-20min.svg']=process.argv.slice(2);
assert(file13&&fileSE,'Usage: node plot.mjs <iPhone 13 receipt> <iPhone SE receipt> [output.svg]');
const receipts=await Promise.all([file13,fileSE].map(async p=>JSON.parse(await readFile(p,'utf8'))));
const profiles=['iPhone 13','iPhone SE'],colors=['#2563eb','#0f766e'];
const median=values=>{
 const ordered=values.slice().sort((a,b)=>a-b),mid=Math.floor(ordered.length/2);
 return ordered.length%2?ordered[mid]:(ordered[mid-1]+ordered[mid])/2;
};
const series=receipts.map((r,j)=>{
 assert(r.profile===profiles[j]&&r.seconds===1200&&r.connectedMs>=1_200_000&&r.start>0&&r.last>0);
 const points=[[0,0]];
 for(let minute=1;minute<20;minute++){
  const bucket=r.mem.filter(s=>s.slot==='periodic'&&s.pssB>0&&Math.abs(s.atMs/60000-minute)<=.5);
  assert(bucket.length>0,`${r.profile}: no sample near minute ${minute}`);
  points.push([minute,(median(bucket.map(s=>s.pssB))-r.start)/1e6]);
 }
 points.push([20,(r.last-r.start)/1e6]);
 return points;
});
const values=series.flat().map(p=>p[1]);
const lo=Math.min(-10,Math.floor(Math.min(...values)/10)*10),hi=Math.max(40,Math.ceil(Math.max(...values)/10)*10);
const x=m=>80+38*m,y=v=>103+(hi-v)*324/(hi-lo);
const signed=v=>(v<0?'−':'+')+Math.abs(v).toFixed(2).replace('.',',');
const text=(x,y,s,extra='')=>`<text x="${x}" y="${y}" ${extra}>${s}</text>`;
const line=(x1,y1,x2,y2,stroke)=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}"/>`;
const svg=['<svg xmlns="http://www.w3.org/2000/svg" width="920" height="550" viewBox="0 0 920 550" role="img" aria-labelledby="title desc">',
 '<title id="title">Пам’ять за 20 хвилин відеодзвінка</title><desc id="desc">Зміна сумарного PSS у двох емуляціях WebKit від початку дзвінка, у десяткових МБ.</desc>',
 '<rect width="920" height="550" rx="20" fill="#f8fafc"/><g fill="#0f172a" font-family="system-ui,sans-serif">',
 text(52,52,'Пам’ять за 20 хвилин відеодзвінка','font-size="28" font-weight="700"'),
 text(52,78,'Зміна PSS від початку, МБ · емуляції WebKit, холодний старт 4G','font-size="14" fill="#475569"')];
for(let v=lo;v<=hi;v+=10){
 if(v!==0&&v!==30&&(hi-lo)>130&&v%(Math.ceil((hi-lo)/130)*10)!==0)continue;
 svg.push(line(x(0),y(v),x(20),y(v),v===30?'#b45309':v===0?'#64748b':'#cbd5e1'),text(68,y(v)+5,String(v),'text-anchor="end" font-size="13"'));
}
svg.push(text(844,y(30)-6,'ціль +30','font-size="12" fill="#92400e"'));
for(let m=0;m<=20;m+=5)svg.push(text(x(m),457,`${m} хв`,'text-anchor="middle" font-size="13"'));
series.forEach((s,j)=>{
 const color=colors[j];
 svg.push(`<polyline points="${s.map(([m,v])=>`${x(m)},${y(v)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`);
 svg.push(`<circle cx="${x(20)}" cy="${y(s.at(-1)[1])}" r="5" fill="${color}"/>`);
 svg.push(text(64+418*j,496,`${profiles[j]}: ${signed(s.at(-1)[1])} МБ · ${receipts[j].crashes} збоїв`,`fill="${color}" font-size="18" font-weight="600"`));
});
svg.push(text(64,527,'Точки 1–19: медіана за хвилину. 0 і 20: прямі заміри. Не фізичні телефони.','font-size="13" fill="#475569"'),'</g></svg>');
await writeFile(output,svg.join('\n')+'\n');
