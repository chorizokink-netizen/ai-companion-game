import React from 'react'
import {Check,PawPrint} from 'lucide-react'
import {catCoats,petActions} from '../pet.js'
export default function PetPanel({coat,mode,status,onCoat,onAction,onRetry,t}){
  return <div className="design-controls pet-controls">
    <fieldset className="design-field">
      <legend>{t('Забарвлення кота')}</legend>
      <div className="room-style-options">
      {catCoats.map(({id,name,swatches})=><button type="button" className={coat===id?'on':''} key={id}
        aria-label={t(name)} aria-pressed={coat===id} onClick={()=>onCoat(id)}>
        <span className="room-style-colors" aria-hidden="true">{swatches.map((color,i)=><i style={{background:color}} key={i}/>)}</span>
        <strong>{t(name)}</strong>
      </button>)}
      </div>
      {!coat&&<p className="pet-note">{t('Кіт завантажиться лише після вибору забарвлення.')}</p>}
      {coat&&<button type="button" className="plain restore-room" onClick={()=>onCoat(null)}>{t('Без кота')}</button>}
    </fieldset>
    {coat&&<fieldset className="design-field">
      <legend>{t('Побути з котом')}</legend>
      <div className="room-decor-options">{petActions.map(action=><button key={action.id} type="button"
        aria-pressed={mode===action.id} className={mode===action.id?'on':''} onClick={()=>onAction(action.id)}>
        <PawPrint size={16} aria-hidden="true"/><span>{t(action.name)}</span>{mode===action.id&&<Check size={14} aria-hidden="true"/>}
      </button>)}</div>
    </fieldset>}
    {(status==='loading'||status==='error')&&<div className="design-status" role="status">{status==='error'?
      <>{t('Не вдалося завантажити кота.')} <button type="button" className="plain" onClick={onRetry}>{t('Повторити')}</button></>:
      t('Завантажуємо кота…')}</div>}
  </div>
}
