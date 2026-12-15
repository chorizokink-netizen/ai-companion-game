import React,{useEffect,useRef,useState} from 'react';
import {nativePlugin} from './platform.js';
import {DEFAULT_REMINDER_MINUTE,minuteFromTime,timeFromMinute} from './reminder.js';
import './reminder.css';

export default function ReminderSettings({t = value=>value}){
  const plugin=nativePlugin('DailyReminder');
  const app=nativePlugin('App');
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false);
  const [enabled,setEnabled]=useState(false),[time,setTime]=useState(timeFromMinute(DEFAULT_REMINDER_MINUTE));
  const [notice,setNotice]=useState('');
  const dirty=useRef(false),active=useRef(false),saving=useRef(false);

  useEffect(()=>{
    if(!plugin)return;
    let handle,aborted=false;
    active.current=true;
    async function refresh(){
      try{
        const state=await plugin.getState();
        if(aborted||dirty.current||saving.current)return;
        setEnabled(state.enabled&&state.allowed);
        setTime(timeFromMinute(state.minute));
        if(state.enabled&&!state.allowed)setNotice('Сповіщення вимкнені в налаштуваннях Android.');
        setReady(true);
      }catch{if(!aborted)setNotice('Не вдалося прочитати налаштування нагадувань.')}
    }
    void refresh();
    if(app?.addListener){
      Promise.resolve(app.addListener('appStateChange',event=>{if(event.isActive)void refresh()}))
        .then(h=>{if(aborted)return h.remove();handle=h}).catch(()=>{});
    }
    return ()=>{aborted=true;active.current=false;handle?.remove()?.catch(()=>{})};
  },[plugin,app]);

  if(!plugin)return null;
  async function save(){
    const minute=minuteFromTime(time);
    if(minute===null||saving.current)return;
    saving.current=true;
    setBusy(true);setNotice('');
    try{
      const state=await plugin.configure({enabled,minute});
      if(!active.current)return;
      dirty.current=false;
      setTime(timeFromMinute(state.minute));setEnabled(state.enabled&&state.allowed);
      setNotice(enabled&&!state.allowed?'Дозволь сповіщення для гри в налаштуваннях Android і спробуй ще раз.'
        :state.enabled?'Нагадування ввімкнено.':'Нагадування вимкнено.');
    }catch{if(active.current)setNotice('Не вдалося зберегти нагадування. Спробуй ще раз.')}
    finally{saving.current=false;if(active.current)setBusy(false)}
  }
  return <section className="reminder-settings" aria-labelledby="daily-reminder-heading">
    <h3 id="daily-reminder-heading">{t('Щоденне нагадування')}</h3>
    <label className="checkbox"><input type="checkbox" checked={enabled} disabled={!ready||busy}
      onChange={event=>{dirty.current=true;setEnabled(event.target.checked);setNotice('')}}/> {t('Нагадувати раз на день')}</label>
    <label className="reminder-time">{t('Місцевий час')}<input type="time" aria-label={t('Час нагадування')}
      value={time} disabled={!ready||busy||!enabled}
      onChange={event=>{dirty.current=true;setTime(event.target.value);setNotice('')}}/></label>
    <p className="settings-note">{t('Нагадування з’явиться приблизно в цей час. Android може затримати його, щоб заощадити заряд.')}</p>
    <button type="button" className="plain reminder-save" disabled={!ready||busy||minuteFromTime(time)===null}
      onClick={save}>{t('Зберегти нагадування')}</button>
    {notice&&<p className="settings-note" role="status">{t(notice)}</p>}
  </section>;
}
