// Conservative prosody for the two local Ukrainian Piper speakers.
const profiles={
  neutral:{speed:.95,noise:1,variation:1,gain:1,pitch:1,gap:180},
  warm:{speed:.94,noise:.94,variation:1.04,gain:.96,pitch:1.013,gap:190},
  happy:{speed:1.035,noise:1.08,variation:1.1,gain:1,pitch:1.023,gap:150},
  sad:{speed:.87,noise:.84,variation:.85,gain:.78,pitch:.982,gap:245},
  question:{speed:.96,noise:1,variation:1.06,gain:.97,pitch:1.006,gap:205},
};
export const piperStyleForMood=mood=>({happy:'happy',sad:'sad',thinking:'question',surprised:'warm'})[mood];
export const readPiperStyle=style=>Object.hasOwn(profiles,style)?style:undefined;
export function piperStyle(name){return Object.hasOwn(profiles,name)?profiles[name]:profiles.neutral}

const sad=/(?:^|[^\p{L}])(?:сумн\p{L}*|болюч\p{L}*|болить|тяжко|важко|непросто|самотн\p{L}*|втрат\p{L}*|горю\p{L}*|співчуваю|шкода|страшно|засмуч\p{L}*|втом\p{L}*|горе)(?!\p{L})/u;
const happy=/(?:^|[^\p{L}])(?:вітаю|молодець|ура|радію|радісн\p{L}*|щаслив\p{L}*|пишаюся|чудов\p{L}*|неймовірн\p{L}*|супер|класно|вдалося|вийшло)(?!\p{L})/u;
const warm=/(?:^|[^\p{L}])(?:привіт|доброго ранку|добрий вечір|приємно познайомитися|приємно чути|рада тебе чути|радий тебе чути|не спиться)(?!\p{L})/u;

export function choosePiperStyle(text){
  const line=String(text).toLocaleLowerCase('uk').replace(/\u0301/gu,'').trim();
  if(sad.test(line))return 'sad';
  if(warm.test(line))return 'warm';
  if(happy.test(line))return 'happy';
  return line.endsWith('?')?'question':'neutral';
}

export function piperSegmentStyle(sentence,replyStyle){
  const own=choosePiperStyle(sentence);
  if(replyStyle==='sad'&&['neutral','question'].includes(own))return 'sad';
  if(replyStyle==='happy'&&own==='neutral')return 'happy';
  return own;
}

// Remove only near-silent leading model output. Keep at least 40 ms of
// surrounding audio before three meaningful-level windows, and preserve a
// separate quieter consonant if it precedes them. Pass this same PCM to the face.
export function trimPiperLead(audio,hz){
  const windowSize=Math.round(hz*.01);
  let peak=0;
  for(const sample of audio)if(Number.isFinite(sample))peak=Math.max(peak,Math.abs(sample));
  if(peak<.004)return audio;
  const fine=.0012*peak, strong=.005*peak, scan=Math.min(audio.length,Math.round(hz*4));
  let quietStart=-1,loudStart=-1,run=0,lightRun=0;
  for(let i=0;i+windowSize<=scan;i+=windowSize){
    let energy=0;
    for(let j=i;j<i+windowSize;j++)energy+=audio[j]*audio[j];
    const rms=Math.sqrt(energy/windowSize);
    lightRun=rms>=fine?lightRun+1:0;
    if(quietStart<0&&lightRun===2)quietStart=i-windowSize;
    run=rms>=strong?run+1:0;
    if(run===3){loudStart=i-2*windowSize;break}
  }
  if(loudStart<0)return audio;
  const start=Math.max(0,Math.min(loudStart,quietStart<0?loudStart:quietStart)-4*windowSize);
  return start>=2*windowSize?audio.subarray(start):audio;
}
