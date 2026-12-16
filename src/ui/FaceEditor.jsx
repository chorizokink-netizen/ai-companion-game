import React from 'react'
import {ArrowRight} from 'lucide-react'
import {apparentAge,facePresets,facialFields,matchingFacePreset,presetLabels} from '../avatarCustomization.js'

const labels={eyeShape:'Форма очей',nose:'Ніс',lips:'Губи',jaw:'Щелепа',brows:'Брови',age:'Вік'}
export default function FaceEditor({avatar,onFace,onBeard,next,t}){
  const values=avatar.face??{}
  const presets=facePresets(avatar.gender)
  const selected=matchingFacePreset(avatar.gender,values)
  return <div className="face-editor">
    <fieldset className="face-presets">
      <legend>{t('Готові обличчя')}</legend>
      <div role="group" aria-label={t('Готові обличчя')}>
        {presets.map((preset,i)=><button type="button" key={i} className={selected===i?'on':''}
          aria-label={t(presetLabels[i])+', '+t('{age} р.',{age:apparentAge(preset)})}
          aria-pressed={selected===i} onClick={()=>onFace({...preset})}>
          <span>{i+1}</span> {t(presetLabels[i])}
        </button>)}
      </div>
    </fieldset>
    {avatar.gender==='male'&&<fieldset className="face-presets beard-presets">
      <legend>{t('Волосся на обличчі')}</legend>
      <div role="group" aria-label={t('Волосся на обличчі')}>
        {[['stubble','Легка щетина'],['shaved','Чисто виголений']].map(([id,label])=><button type="button" key={id}
          aria-pressed={(avatar.beard??'stubble')===id} className={(avatar.beard??'stubble')===id?'on':''} onClick={()=>onBeard(id)}>{t(label)}</button>)}
      </div>
    </fieldset>}
    <div className="morph-controls">
      {facialFields.map(field=>{
        const isAge=field==='age'
        const value=isAge?apparentAge(values):Math.round((values[field]??0)*100)
        const display=isAge?t('{age} р.',{age:value}):((value>0?'+':'')+value)
        return <label className="avatar-slider" key={field}>
          <span>{t(labels[field])}</span><output>{display}</output>
          <input type="range" min={isAge?25:-100} max={isAge?45:100} step={1} value={value}
            aria-label={t(labels[field])} aria-valuetext={display}
            onChange={e=>onFace({...values,[field]:isAge?(Number(e.target.value)-35)/10:Number(e.target.value)/100})}/>
        </label>
      })}
    </div>
    <button className="primary" type="button" onClick={next}>{t('Обрати стиль')} <ArrowRight size={18}/></button>
  </div>
}
