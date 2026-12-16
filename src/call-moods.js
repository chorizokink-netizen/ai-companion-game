export const CALL_EXPRESSION_TARGETS=['callBrowKnit','callBrowLift','callHalfSmile','callSquint'];

const baselines={
 neutral:{callBrowKnit:.07,callBrowLift:.04,callHalfSmile:.06,callSquint:.08},
 happy:{mouthSmile:.14,callBrowKnit:0,callBrowLift:.12,callHalfSmile:.77,callSquint:.30},
 sad:{eyesLookDown:.12,browDownRight:.04,browInnerUp:.28,browOuterUpRight:.08,
     eyeSquintLeft:.22,eyeSquintRight:.20,mouthFrownLeft:.42,mouthFrownRight:.38,
     mouthLeft:.02,mouthPucker:.08,mouthRollLower:.08,mouthRollUpper:.06,
     mouthShrugLower:.12,mouthShrugUpper:.08,mouthStretchLeft:.05,
     callBrowKnit:.59,callBrowLift:.03,callHalfSmile:0,callSquint:.35},
 surprised:{eyesLookDown:0,eyeWideLeft:.32,eyeWideRight:.30,
     callBrowKnit:0,callBrowLift:.94,callHalfSmile:.05,callSquint:0},
};

const aliases={warm:'happy',concerned:'sad',thoughtful:'neutral'};
export function callMood(emotion) {
 const mood=Object.hasOwn(aliases,emotion)?aliases[emotion]:emotion;
 return Object.hasOwn(baselines,mood)?mood:'neutral';
}

export function responseEmotion({text='',crisis=false}) {
 if(crisis||/сумн|боляч|шкода|нелегко|важко|тривог|sad|sorry|przykro|smutn/iu.test(text))return 'concerned';
 if(/(?:^|[\s«„"(])(?:ого|невже|нічого собі|no way|serio|naprawdę)(?=$|[\s!?.,:»”")])|неочікуван|несподіван|surpris|zaskak|zaskocz/iu.test(text))return 'surprised';
 if(/раді|радий|чудов|вітаю|здорово|супер|congrat|great|świetn|gratul/iu.test(text))return 'happy';
 return 'warm';
}

// 1.8.x supplies neutral/happy/sad but no surprised mood. Register a local
// template without changing the engine or its normal blink/gaze/voice logic.
export function installCallMoods(head) {
 const original=head.animMoods;
 const local={...original};
 for(const [name,baseline] of Object.entries(baselines)){
   const template=original[name]??original.neutral;
   local[name]={...template,baseline:{...template.baseline,...baseline}};
 }
 head.animMoods=local;
}
