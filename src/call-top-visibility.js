// Mira's existing GLB has tee and trousers in a single primitive. Their
// disconnected surfaces stay separate even though the UV seams duplicate
// indices. Cull only the upper connected components at draw time.
export function belowTee(position,index){
 const parent=Int32Array.from({length:position.count},(_,i)=>i);
 function root(i){
   while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
   return i;
 }
 function join(a,b){parent[root(a)]=root(b)}
 const vertices=new Map(), y=new Float32Array(position.count);
 let lo=Infinity,hi=-Infinity;
 for(let i=0;i<position.count;i++){
   const h=position.getY(i);
   y[i]=h;lo=Math.min(lo,h);hi=Math.max(hi,h);
   const p=[position.getX(i),h,position.getZ(i)].map(x=>Math.round(x*1e5)).join(',');
   if(vertices.has(p))join(i,vertices.get(p));else vertices.set(p,i);
 }
 for(let i=0;i<index.length;i+=3){join(index[i],index[i+1]);join(index[i],index[i+2])}
 const high=new Map();
 for(let i=0;i<y.length;i++){
   const r=root(i);
   high.set(r,Math.max(high.get(r)??-Infinity,y[i]));
 }
 const threshold=lo+(hi-lo)*.72;
 const keep=[];
 for(let i=0;i<index.length;i+=3)if(high.get(root(index[i]))<threshold)
   keep.push(index[i],index[i+1],index[i+2]);
 if(!keep.length||keep.length===index.length)throw Error('Mira top and trouser surfaces could not be separated');
 return new index.constructor(keep);
}
