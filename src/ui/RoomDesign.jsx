import React from 'react'
import {BookOpen,Check,Image,LampFloor,Leaf,PawPrint,Plus} from 'lucide-react'
import {decorChoices,roomStyles} from '../roomDesign.js'

const icons={plant:Leaf,lamp:LampFloor,bookshelf:BookOpen,art:Image,'cat-bed':PawPrint}

export default function RoomDesign({value,status,angle,onAngle,onStyle,onDecor,onRetry,t}){
  return <div className="design-controls">
    <div className="room-angle-options" role="group" aria-label={t('Огляд кімнати')}>
      {[['living','Вітальня'],['window','Зона біля вікна']].map(([id,name])=>
        <button key={id} type="button" className={angle===id?'on':''} aria-pressed={angle===id} onClick={()=>onAngle(id)}>{t(name)}</button>)}
    </div>
    <fieldset className="design-field">
      <legend>{t('Стиль кімнати')}</legend>
      <div className="room-style-options">
        {roomStyles.map(({id,name,detail,swatches})=><button type="button" className={value.style===id?'on':''} key={id}
          aria-label={t(name)} aria-pressed={value.style===id} onClick={()=>onStyle(id)}>
          <span className="room-style-colors" aria-hidden="true">{swatches.map(color=><i style={{background:color}} key={color}/>)}</span>
          <strong>{t(name)}</strong><small>{t(detail)}</small>
        </button>)}
      </div>
      {value.style&&<button type="button" className="plain restore-room" onClick={()=>onStyle(null)}>{t('Початковий вигляд')}</button>}
    </fieldset>
    <fieldset className="design-field">
      <legend>{t('Декор')}</legend>
      <div className="room-decor-options">{decorChoices.map(({id,name})=>{
        const Icon=icons[id],placed=value.decor.includes(id)
        return <button type="button" key={id} aria-pressed={placed} onClick={()=>onDecor(id)} className={placed?'on':''}>
          <Icon size={16} aria-hidden="true"/><span>{t(name)}</span>{placed?<Check size={14} aria-hidden="true"/>:<Plus size={14} aria-hidden="true"/>}
        </button>
      })}</div>
    </fieldset>
    {(status.pending||status.error)&&<div className="design-status" role="status">{status.error?
      <>{t('Не вдалося завантажити оформлення.')} <button type="button" className="plain" onClick={onRetry}>{t('Повторити')}</button></>:
      t('Завантажуємо оформлення…')}</div>}
  </div>
}
