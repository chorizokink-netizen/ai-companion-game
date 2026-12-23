// The companion may generate a blunt microphone question even though it is
// not one of the recorded lines. Replace only this standalone question, never
// a user's transcript, an unrelated question, or the caption of recorded audio.
export const MIC_RETRY_UK = 'Мені тебе не чути, можеш сказати ще раз?';
export function warmMicClarification(text,language='uk'){
  if(language!=='uk'||typeof text!=='string')return text;
  return text.replace(/(^|[.!?…]\s+)(?:ти\s+)?(?:говориш|розмовляєш|кажеш)(?:\s*[,—–-]\s*|\s+)(?:чи|або)\s+ні(?:[?!]+|\.(?=\s|$)|(?=$))/giu,
    (_match,prefix)=>prefix+MIC_RETRY_UK);
}
