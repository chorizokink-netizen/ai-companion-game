export const reactionKeys=Object.freeze(['quietLaugh','surprise','nodYes','shakeNo','lookAside','lateYawn','nightListen','nightSmile']);
const phrase=(text,re)=>re.test(String(text??'').normalize('NFKC').toLowerCase().replace(/[ʼ’]/gu,"'"));
export function chooseV5cReaction({input,result,night=false,last=null,elapsed=0,turn=0}={}){
  if(!input||!result||result.blocked||result.renderedPhoto||['greeting','goodbye','photo','sadness','loneliness','relationships'].includes(result.intent)||result.reaction?.mood==='sad')return null;
  let key=null;
  if(phrase(input,/(?:^|[^\p{L}])(?:ха(?:[ ,–-]*ха)+|смішно|насмішив|насмішила|лол|hahaha|lol)(?=$|[^\p{L}])/u))key=night?'nightSmile':'quietLaugh';
  else if(phrase(input,/(?:^|[^\p{L}])(?:ого|невже|неймовірно|неочікувано|несподівано|сюрприз|wow)(?=$|[^\p{L}])/u))key='surprise';
  else if(phrase(input,/^\s*(?:так[,!.?… ]*$|так[, ]+(?:точно|згоден|згодна|правильно)|ага[,!.?… ]*$|звісно|авжеж|саме так|згод(?:ен|на))(?=$|[^\p{L}])/u))key='nodYes';
  else if(phrase(input,/^\s*(?:ні[,!.?… ]*$|ні[, ]+(?:не так|навпаки|не згод(?:ен|на))|не згод(?:ен|на)|неправда)(?=$|[^\p{L}])/u))key='shakeNo';
  else if(night&&elapsed>=8*60_000&&turn>0&&turn%11===0&&result.reaction?.mood!=='happy')key='lateYawn';
  else if(night&&result.reaction?.mood==='happy')key='nightSmile';
  else if(elapsed>=48_000&&turn>0&&turn%7===0&&result.reaction?.mood!=='happy')key='lookAside';
  return key===last?null:key;
}
