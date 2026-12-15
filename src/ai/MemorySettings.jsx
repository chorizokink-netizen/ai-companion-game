import React from 'react';
import {Trash2} from 'lucide-react';
import {memoryRows} from './memory.js';
import './memory.css';

export default function MemorySettings({memory,remoteFacts,remoteStatus,onRemove,onClear,busy}){
  const rows=memoryRows(memory,remoteFacts);
  return <section className="memory-settings" aria-label="Факти пам’яті">
    <h3>Що пам’ятає компаньйон</h3>
    {remoteStatus&&<p className="settings-note" role="status">{remoteStatus}</p>}
    {!rows.length&&!remoteStatus&&<p className="settings-note">Збережених фактів ще немає.</p>}
    {!!rows.length&&<ul>{rows.map(fact=><li key={fact.scope+':'+fact.id}>
      <div><span>{fact.text}</span><small>{fact.scope==='remote'&&fact.source!=='local'?'На сервері':'Локально · демо'}</small></div>
      <button type="button" className="ic ghost" onClick={()=>onRemove(fact.scope,fact.id,fact.kind)} disabled={busy} aria-label={'Видалити факт: '+fact.text}><Trash2 size={16}/></button>
    </li>)}</ul>}
    <button type="button" className="plain" onClick={onClear} disabled={busy}>Очистити пам’ять та історію</button>
  </section>;
}
