import {factLemma,isCallValueSlot} from './call/facts.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { isCrisis, isSexual, isUnderage } from './policy.mjs';
import { extractProfile, isProfileKind, isSafeFact, profileKinds } from '../shared/profile-facts.mjs';

export const memoryOwner = key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)
  ? createHash('sha256').update(key).digest('hex') : null;

const regexp = {
  interest: /(?:^|[\s,;])(?:я\s+(?:люблю|обожнюю|захоплююся|захоплююсь|цікавлюся)|(?:i (?:really )?(?:like|love|enjoy)|i['’]m interested in)\b|(?:lubię|lubie|uwielbiam|interesuję się))\s+([^!.?\n;]{2,100})/giu,
  event: /(?:^|[\s,;])(?:у мене\s+(?:завтра|сьогодні)|(?:завтра|сьогодні)\s+я|я\s+(?:переїжджаю|переїхав|переїхала|одружуюся|виходжу заміж|закінчив|закінчила)|i\s+(?:moved|graduated|got married|have an? (?:exam|interview)|am moving)|(?:jutro|dzisiaj|dziś)\s+(?:mam|zdaję)|(?:przeprowadzam się|mam (?:egzamin|rozmowę)))\s*[^!.?\n;]{0,105}/giu
};
const normalize = text => text.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase();
export function extractFacts(message) {
  if (isCrisis(message) || isSexual(message) || isUnderage(message)) return [];
  const extracted = extractProfile(message);
  const extra = Object.entries(regexp).flatMap(([kind, pattern]) => [...message.matchAll(pattern)]
    .slice(0, 3).map(match => ({kind,text:(match[1] ?? match[0]).trim().replace(/[,;:!?\s]+$/u,'')})))
    .filter(({text}) => text && isSafeFact(text));
  return [...extracted,...extra];
}
const tokens = text => new Set(normalize(text).match(/[\p{L}\p{N}]{3,}/gu) ?? []);

export function createMemory(path = ':memory:') {
  if (path !== ':memory:') mkdirSync(dirname(path), {recursive:true, mode:0o700});
  const db = new DatabaseSync(path);
  // Overwrite deleted records in SQLite itself; never store transcripts or raw session keys.
  db.exec(`PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS facts (
      id INTEGER PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL,
      text TEXT NOT NULL, fingerprint TEXT NOT NULL, updatedAt INTEGER NOT NULL,
      UNIQUE(owner,kind,fingerprint)
    );
    CREATE INDEX IF NOT EXISTS facts_owner_recent ON facts(owner,updatedAt DESC,id DESC);`);
  // Existing rows retain their literal fact; their search lemmas are derived on read.
  const columns = db.prepare('PRAGMA table_info(facts)').all();
  if (!columns.some(x=>x.name==='lemma')) db.exec('ALTER TABLE facts ADD COLUMN lemma TEXT');
  if (!columns.some(x=>x.name==='original')) db.exec('ALTER TABLE facts ADD COLUMN original TEXT');
  // Migrate old per-value rows to one current slot, keeping the latest per owner.
  const profileSql = profileKinds.map(kind => "'" + kind + "'").join(',');
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='facts_current_profile'").get()) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
        DELETE FROM facts AS older WHERE kind IN (${profileSql}) AND EXISTS (
          SELECT 1 FROM facts AS newer WHERE newer.owner=older.owner AND newer.kind=older.kind
          AND (newer.updatedAt>older.updatedAt OR (newer.updatedAt=older.updatedAt AND newer.id>older.id))
        );
        UPDATE facts SET fingerprint='@current' WHERE kind IN (${profileSql}) AND fingerprint<>'@current';
        CREATE UNIQUE INDEX IF NOT EXISTS facts_current_profile ON facts(owner,kind) WHERE kind IN (${profileSql});`);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); db.close(); throw e; }
  }
  const list = db.prepare('SELECT id,kind,text,updatedAt,lemma,original FROM facts WHERE owner=? ORDER BY updatedAt DESC,id DESC LIMIT 100');
  const currentName = db.prepare("SELECT text FROM facts WHERE owner=? AND kind='name'");
  const insert = db.prepare(`INSERT INTO facts(owner,kind,text,fingerprint,updatedAt,lemma,original) VALUES(?,?,?,?,?,?,?)
     ON CONFLICT(owner,kind,fingerprint) DO UPDATE SET text=excluded.text,updatedAt=excluded.updatedAt,lemma=excluded.lemma,original=excluded.original WHERE excluded.updatedAt >= facts.updatedAt`);
  const remove = db.prepare('DELETE FROM facts WHERE owner=? AND id=?');
  const clear = db.prepare('DELETE FROM facts WHERE owner=?');
  const prune = db.prepare('DELETE FROM facts WHERE owner=? AND id NOT IN (SELECT id FROM facts WHERE owner=? ORDER BY updatedAt DESC,id DESC LIMIT 100)');
  return {
    list(owner) { return list.all(owner).map(({lemma,original,...f})=>f); },
    callFacts(owner) { return list.all(owner); },
    name(owner) { return owner ? currentName.get(owner)?.text : undefined; },
    add(owner, facts) {
      if (!owner || !facts.length) return;
      db.exec('BEGIN');
      try {
        for (const f of facts) {
          const fingerprint = (isProfileKind(f.kind) || isCallValueSlot(f.kind) || f.kind === 'mood') ? '@current' : normalize(f.text);
          insert.run(owner,f.kind,f.text,fingerprint,f.updatedAt ?? Date.now(),factLemma(f.text),f.original ?? f.text);
        }
        prune.run(owner,owner);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    relevant(owner, message, activity) {
      if (!owner) return [];
      const query = tokens(message + ' ' + activity);
      return list.all(owner).map(f => ({f,score:(f.kind === 'name' ? 3 : 0) +
        [...tokens(f.text)].filter(t => query.has(t)).length * 5}))
        .sort((a,b) => b.score-a.score).slice(0,8).map(x => x.f);
    },
    remove(owner, id) { return remove.run(owner,id).changes > 0; },
    clear(owner) { return clear.run(owner).changes; },
    close() { db.close(); }
  };
}
