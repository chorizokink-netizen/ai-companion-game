import React,{useEffect,useRef,useState} from 'react';
import {BookOpen} from 'lucide-react';
import {journalDate} from './journal.js';
import './journal.css';

export default function ActivityJournal({entries,activities,onClear,t,lang}) {
  const [confirm,setConfirm]=useState(false),[cleared,setCleared]=useState(false);
  const title=useRef(null), clear=useRef(null), confirmGroup=useRef(null);
  useEffect(()=>{
    if(confirm)confirmGroup.current?.focus({preventScroll:true});
  },[confirm]);
  function cancel(){
    setConfirm(false);
    clear.current?.focus({preventScroll:true});
  }
  function reset(){
    onClear();
    setConfirm(false);
    setCleared(true);
    title.current?.focus({preventScroll:true});
  }
  return <section className="activity-journal" aria-labelledby="journal-title">
    <h3 id="journal-title" tabIndex={-1} ref={title}><BookOpen size={19} aria-hidden="true"/>{t('Що ми робили разом')}</h3>
    <p className="settings-note">{t('Лише на цьому пристрої: дата та назва завершеного заняття.')}</p>
    {entries.length===0
      ? <p className="settings-note" role="status">{t(cleared?'Щоденник очищено.':'Завершених занять ще немає.')}</p>
      : <ol className="journal-list">{entries.map(({activity,at})=>{
        const item=activities.find(x=>x.id===activity);
        if(!item)return null;
        return <li key={activity+':'+at}>
          <strong>{item.title}</strong>
          <time dateTime={new Date(at).toISOString()}>{journalDate(at,lang)}</time>
        </li>;
      })}</ol>}
    {entries.length>0&&<button ref={clear} type="button" className="plain" aria-expanded={confirm} aria-controls={confirm?'journal-clear':undefined} onClick={()=>{setCleared(false);setConfirm(!confirm)}}>{t('Очистити щоденник')}</button>}
    {confirm&&entries.length>0&&<div id="journal-clear" className="journal-clear" role="group" aria-labelledby="journal-clear-title" tabIndex={-1} ref={confirmGroup}>
      <p className="settings-note" id="journal-clear-title">{t('Видалити всі записи щоденника? Пам’ять і чат не зміняться.')}</p>
      <button type="button" className="plain" onClick={cancel}>{t('Скасувати')}</button>
      <button type="button" className="plain" onClick={reset}>{t('Так, очистити')}</button>
    </div>}
  </section>;
}
