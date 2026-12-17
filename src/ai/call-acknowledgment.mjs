export const callAcknowledgments=Object.freeze({
  mm:'Мм.',
  aha:'Ага.',
  understand:'Розумію.',
  interesting:'О, цікаво.',
  hear:'Я чую.',
  listening:'Слухаю.',
  yes:'Так.',
  okay:'Он як.',
});

// Count only eligible microphone turns; each five have two opportunities,
// with at least one unfilled turn between them. Recording selection cycles
// independently of the opportunity counter and excludes the last heard clip.
export function createCallAcknowledgmentPicker(random=Math.random){
  let turn=0,last;
  return (available,play)=>{
    if(![0,2].includes(turn++%5))return false;
    const choices=available.filter(id=>id!==last);
    if(!choices.length)return false;
    const id=choices[Math.floor(random()*choices.length)];
    if(!play(id))return false;
    last=id;
    return true;
  };
}
