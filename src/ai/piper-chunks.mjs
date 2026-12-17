// Start with an intelligible 4–6 word clause when the sentence is longer.
// Boundaries between sentences are different from streaming joins within them.
const words=text=>text.match(/\S+/gu)??[];
const dangling=/^(?:і|й|а|але|та|що|щоб|як|до|з|із|зі|у|в|на|для|про|під|не|за|без|чи|по)$/iu;
export function piperSegments(text){
  const sentences=(text.match(/[^.!?]+[.!?]*/gu)??[]).map(s=>s.trim()).filter(Boolean);
  return sentences.flatMap((sentence,index)=>{
    const tokens=words(sentence), clips=[];
    const emit=(count,end)=>clips.push({text:tokens.splice(0,count).join(' '),sentence,index,end});
    const longFirst=index===0&&(tokens.length>6||(tokens.length>4&&sentence.length>36));
    if(longFirst){
      const boundary=tokens.slice(3,Math.min(6,tokens.length-1)).findIndex(w=>/[,;:—]$/u.test(w));
      // If the last word would be a preposition/conjunction, cut before it.
      const good=[4,5,6].filter(n=>n<tokens.length&&!dangling.test(tokens[n-1]));
      const count=boundary>=0?boundary+4:good[0]??Math.min(5,tokens.length-1);
      emit(count,false);
    }
    while(tokens.length>18){
      const punctuation=tokens.findIndex((w,i)=>i>=9&&i<18&&/[,;:—]$/u.test(w));
      emit(punctuation<0?16:punctuation+1,false);
    }
    if(tokens.length)emit(tokens.length,true);
    return clips;
  });
}
export function piperChunks(text){return piperSegments(text).map(clip=>clip.text)}
export const commonPiperPhrases={
  'aha':'Ага.',
  'understand':'Розумію.',
  'bye':'До зустрічі!',
  'hello':'Привіт!',
  'photo':'Зараз покажу фото.',
  'mira-farewell':'Було тепло з тобою поговорити.',
  'marko-farewell':'Ще почуємось, бережи себе.',
};
export function commonPiperKind(text){
  if(text.endsWith('?'))return undefined;
  const plain=text.toLocaleLowerCase('uk').replace(/[.!?]+$/u,'');
  return Object.keys(commonPiperPhrases).find(key=>commonPiperPhrases[key].toLocaleLowerCase('uk').replace(/[.!?]+$/u,'')===plain);
}
