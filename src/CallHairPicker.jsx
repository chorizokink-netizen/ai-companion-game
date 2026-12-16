import React from 'react';
import {callHairstyles} from './call-hair-catalog.js';

const copy={
 uk:['Зачіска','Стандартна','Завантажуємо зачіску…','Не вдалося завантажити зачіску. Залишилася попередня.'],
 pl:['Fryzura','Domyślna','Ładowanie fryzury…','Nie udało się wczytać fryzury. Poprzednia pozostała.'],
 en:['Hairstyle','Default','Loading hairstyle…','Could not load the hairstyle. The previous one is still on.'],
};
export const hairPickerCopy=language=>copy[language]??copy.uk;
export function CallHairPicker({gender,language,selection,status,onChange}){
 const options=callHairstyles[gender]??[];
 if(!options.length)return null;
 const [,defaultLabel,loading,failed]=hairPickerCopy(language);
 const selected=(status.status==='error'?status.id:selection?.id)??'default';
 const cast=gender==='male'?'marko':'mira';
 return <>
  {[null,...options].map(option=>{
   const id=option?.id??'default',label=option?.labels[language]??option?.labels.uk??defaultLabel;
   return <button type="button" className="call-wardrobe-option" key={id} aria-pressed={selected===id} data-call-hair-option={id} onClick={()=>onChange(option)}>
    <img src={`${import.meta.env.BASE_URL}avatars/wardrobe/${cast}-hair-${id}.webp`} alt=""/><span>{label}</span>
   </button>;
  })}
  {status.status!=='ready'&&<p role="status">{status.status==='loading'?loading:failed}</p>}
 </>;
}
