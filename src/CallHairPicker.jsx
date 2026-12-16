import React from 'react';
import {callHairstyles} from './call-hair-catalog.js';

const copy={
 uk:['Зачіска','Стандартна','Завантажуємо зачіску…','Не вдалося завантажити зачіску. Залишилася попередня.'],
 pl:['Fryzura','Domyślna','Ładowanie fryzury…','Nie udało się wczytać fryzury. Poprzednia pozostała.'],
 en:['Hairstyle','Default','Loading hairstyle…','Could not load the hairstyle. The previous one is still on.'],
};
export function CallHairPicker({gender,language,selection,status,onChange,onFocus,onBlur}){
 const options=callHairstyles[gender]??[];
 if(!options.length)return null;
 const [label,defaultLabel,loading,failed]=copy[language]??copy.uk;
 return <div className="call-hair-picker">
  <label><span>{label}</span>
   <select value={(status.status==='error'?status.id:selection?.id)??''} onFocus={onFocus} onBlur={onBlur}
    onChange={event=>onChange(options.find(option=>option.id===event.target.value)??null)}>
    <option value="">{defaultLabel}</option>
    {options.map(option=><option key={option.id} value={option.id}>{option.labels[language]??option.labels.uk}</option>)}
   </select>
  </label>
  {status.status!=='ready'&&<p role="status">{status.status==='loading'?loading:failed}</p>}
 </div>;
}
