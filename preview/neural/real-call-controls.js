const labels={
  uk:{incoming:'Вхідний відеодзвінок',answer:'Відповісти',reject:'Відхилити',mute:'Вимкнути звук',unmute:'Увімкнути звук',end:'Завершити дзвінок',ended:'Дзвінок завершено',again:'Обрати співрозмовника'},
  pl:{incoming:'Przychodzące połączenie wideo',answer:'Odbierz',reject:'Odrzuć',mute:'Wycisz dźwięk',unmute:'Włącz dźwięk',end:'Zakończ połączenie',ended:'Połączenie zakończone',again:'Wybierz rozmówcę'},
  en:{incoming:'Incoming video call',answer:'Answer',reject:'Decline',mute:'Mute sound',unmute:'Unmute sound',end:'End call',ended:'Call ended',again:'Choose companion'}
};
const micCopy={
  uk:{title:'Не вдалося ввімкнути мікрофон',denied:'Дозволь доступ до мікрофона в налаштуваннях сайту й спробуй знову.',unsupported:'Цей браузер не підтримує голосове розпізнавання; відкрий дзвінок в іншому браузері.',unavailable:'Не вдалося запустити голосове розпізнавання. Спробуй знову.',retry:'Спробувати знову'},
  pl:{title:'Nie udało się włączyć mikrofonu',denied:'Zezwól na dostęp do mikrofonu w ustawieniach witryny i spróbuj ponownie.',unsupported:'Ta przeglądarka nie obsługuje rozpoznawania mowy. Otwórz połączenie w innej przeglądarce.',unavailable:'Nie udało się uruchomić rozpoznawania mowy. Spróbuj ponownie.',retry:'Spróbuj ponownie'},
  en:{title:'Could not start the microphone',denied:'Allow microphone access in the site settings and try again.',unsupported:'This browser does not support speech recognition. Open the call in another browser.',unavailable:'Speech recognition could not start. Try again.',retry:'Try again'}
};
export function installMicRecovery({lang, retry, end, doc=document}){
  const words=micCopy[lang]??micCopy.uk;
  const panel=doc.createElement('dialog');
  panel.id='mic-recovery';panel.setAttribute('aria-labelledby','mic-recovery-title');
  const title=doc.createElement('h2');title.id='mic-recovery-title';title.textContent=words.title;
  const message=doc.createElement('p');message.setAttribute('role','status');
  const row=doc.createElement('div');row.className='row';
  const retryButton=doc.createElement('button');retryButton.type='button';retryButton.textContent=words.retry;retryButton.onclick=retry;
  const hangup=doc.createElement('button');hangup.type='button';hangup.textContent=(labels[lang]??labels.uk).end;hangup.onclick=end;
  row.append(retryButton,hangup);panel.append(title,message,row);doc.body.append(panel);
  panel.addEventListener('cancel',event=>{event.preventDefault();end();});
  return state=>{
    if(state==='starting'){retryButton.disabled=true;return;}
    retryButton.disabled=false;
    if(state==='off'||state==='listening'){if(panel.open)panel.close();return;}
    if(!['denied','unsupported','unavailable'].includes(state))return;
    message.textContent=words[state];retryButton.hidden=state==='unsupported';
    if(!panel.open)panel.showModal();
  };
}
const paths={
  end:'<path d="M3 16v-3a2 2 0 0 1 1-1.7 16 16 0 0 1 16 0 2 2 0 0 1 1 1.7v3h-5v-2.5a11 11 0 0 0-8 0V16z"/>',
  answer:'<path d="M22 16.9v3a2 2 0 0 1-2.2 2A18 18 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 2.7a2 2 0 0 1-.5 2.1L8 9.6a15 15 0 0 0 6.4 6.4l1.1-1.1a2 2 0 0 1 2.1-.5l2.7.5a2 2 0 0 1 1.7 2z"/>',
  mute:'<path d="M11 5 6 9H3v6h3l5 4z"/><path class="real-audio-waves" d="M15 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/><path class="real-audio-cross" d="m16 9 5 6m0-6-5 6"/>',
};
export function installRealCallControls(lang, doc=document){
  const words=labels[lang]??labels.uk;
  const get=id=>doc.getElementById(id);
  doc.documentElement.lang=lang;
  doc.documentElement.dataset.realCall='1';
  const actions=doc.createElement('div');
  actions.id='real-controls';actions.hidden=true;
  const icon=(id,kind,title)=>{
    const button=get(id);
    button.setAttribute('aria-label',title);
    button.innerHTML='<svg aria-hidden="true" focusable="false" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">'+paths[kind]+'</svg>';
    return button;
  };
  actions.append(icon('mute','mute',words.mute),icon('end','end',words.end));
  get('call').append(actions);
  icon('answer','answer',words.answer);icon('reject','end',words.reject);
  get('ring').querySelector('p').textContent=words.incoming;
  get('ended').querySelector('p').textContent=words.ended;
  return words;
}
