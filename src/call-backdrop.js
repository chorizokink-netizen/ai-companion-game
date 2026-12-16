const day={
  lighting:{lightAmbientColor:0xf2f7ff,lightAmbientIntensity:1.48,
    lightDirectColor:0xf6faff,lightDirectIntensity:1.83,lightDirectPhi:.87,lightDirectTheta:-.31},
  rim:{color:0xb8d4ff,intensity:.40,direction:[-.76,.37,-.54]},
  fallback:'#565b5d',
};
const evening={
  lighting:{lightAmbientColor:0xfff7f0,lightAmbientIntensity:1.52,
    lightDirectColor:0xfff6ed,lightDirectIntensity:1.78,lightDirectPhi:.85,lightDirectTheta:-.27},
  rim:{color:0xffbf89,intensity:.70,direction:[-.76,.36,-.55]},
  fallback:'#594b42',
};

/** Resolve once per call; never switch light or backdrop while talking. */
export function callBackdrop(gender,hour){
 const cast=gender==='male'?'marko':'mira';
 const variant=hour>=7&&hour<18?'day':'evening';
 const stem='backgrounds/'+cast+'-'+variant;
 const preset=variant==='day'?day:evening;
 // Mira's daylight is bounced from the left; Marko's actual window
 // sits on screen right. In evening both practical lamps are on the left.
 if(cast==='marko'&&variant==='day')return {cast,variant,regular:stem+'.webp',large:stem+'@3x.webp',
   ...preset,lighting:{...preset.lighting,lightDirectTheta:.28},
   rim:{...preset.rim,direction:[.76,.37,-.54]}};
 return {cast,variant,regular:stem+'.webp',large:stem+'@3x.webp',...preset};
}
