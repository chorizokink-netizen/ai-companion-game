const activities = new Set(['movie', 'cook', 'paint', 'game', 'tea']);
export const JOURNAL_LIMIT = 100;

export function journalEntries(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(entry =>
    activities.has(entry?.activity) && Number.isSafeInteger(entry?.at) &&
    entry.at >= 0 && entry.at <= 8_640_000_000_000_000
  ).map(({activity,at})=>({activity,at}))
    .sort((a,b)=>b.at-a.at).slice(0,JOURNAL_LIMIT);
}

export function recordActivity(entries, activity, at=Date.now()) {
  const clean=journalEntries(entries);
  if(clean.some(entry=>entry.at===at&&entry.activity===activity))return clean;
  return journalEntries([{activity,at},...clean]);
}

export function journalDate(at,lang,timeZone) {
  return new Intl.DateTimeFormat(lang,{dateStyle:'long',timeZone}).format(new Date(at));
}
