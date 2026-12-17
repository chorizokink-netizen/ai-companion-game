// The first clip is useful speech, not a filler. Keep a short question intact,
// prefer a clause boundary and cap longer sentences for the first audio buffer.
const words=text=>text.match(/\S+/gu)??[];
export function piperChunks(text){
  const parts=(text.match(/[^.!?]+[.!?]*/gu)??[]).map(s=>s.trim()).filter(Boolean);
  return parts.flatMap((sentence,index)=>{
    const tokens=words(sentence), chunks=[];
    if(index===0&&tokens.length>8){
      const punctuation=tokens.findIndex((w,i)=>i>=2&&i<8&&/[,;:—]$/u.test(w));
      chunks.push(tokens.splice(0,punctuation<0?6:punctuation+1).join(' '));
    }
    while(tokens.length>18){
      const punctuation=tokens.findIndex((w,i)=>i>=9&&i<18&&/[,;:—]$/u.test(w));
      chunks.push(tokens.splice(0,punctuation<0?16:punctuation+1).join(' '));
    }
    if(tokens.length)chunks.push(tokens.join(' '));
    return chunks;
  });
}
export const commonPiperPhrases={
  'aha':'Ага.',
  'understand':'Розумію.',
  'bye':'До зустрічі!',
  'hello':'Привіт!',
  'mira-farewell':'Було тепло з тобою поговорити.',
  'marko-farewell':'Ще почуємось, бережи себе.',
};
export function commonPiperKind(text){
  if(text.endsWith('?'))return undefined;
  const plain=text.toLocaleLowerCase('uk').replace(/[.!?]+$/u,'');
  return Object.keys(commonPiperPhrases).find(key=>commonPiperPhrases[key].toLocaleLowerCase('uk').replace(/[.!?]+$/u,'')===plain);
}
