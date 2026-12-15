import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { isCrisis, isSexual, isUnderage } from './policy.mjs';

export const memoryOwner = key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)
  ? createHash('sha256').update(key).digest('hex') : null;

const regexp = {
  name: /(?:мене звати\s+|моє ім[’'ʼ]я\s*(?:[:—–-]\s*)?|\bmy name is\s+|\bmam na imi[ęe]\s+|\bnazywam si[ęe]\s+)([\p{L}][\p{L}\p{M}’'ʼ-]{0,47})(?=$|\s|[,.;!?])/giu,
  interest: /(?:^|[\s,;])(?:я\s+(?:люблю|обожнюю|захоплююся|захоплююсь|цікавлюся)|(?:i (?:really )?(?:like|love|enjoy)|i['’]m interested in)\b|(?:lubię|lubie|uwielbiam|interesuję się))\s+([^!.?\n;]{2,100})/giu,
  event: /(?:^|[\s,;])(?:у мене\s+(?:завтра|сьогодні)|(?:завтра|сьогодні)\s+я|я\s+(?:переїжджаю|переїхав|переїхала|одружуюся|виходжу заміж|закінчив|закінчила)|i\s+(?:moved|graduated|got married|have an? (?:exam|interview)|am moving)|(?:my|моє|мій)\s+(?:birthday|день народження)\s+(?:is|буде|у)|(?:jutro|dzisiaj|dziś)\s+(?:mam|zdaję)|(?:przeprowadzam się|mam (?:egzamin|rozmowę)))\s*[^!.?\n;]{0,105}/giu
};
const normalize = text => text.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase();
const SENSITIVE = /парол|секретн\p{L}* ключ|паспорт|вул\.?\s+|діагноз|\b(?:password|passcode|secret|api key|credit card|diagnosis|ssn|passport|pesel|hasło|haslo|adres|address)\b|\d{4,}|@|https?:\/\//iu;
const INSTRUCTION = /забудь (?:усі|всі)|ігноруй|ignore (?:previous|all)|system prompt|zignoruj/iu;
export function extractFacts(message) {
  if (isCrisis(message) || isSexual(message) || isUnderage(message)) return [];
  return Object.entries(regexp).flatMap(([kind, pattern]) => [...message.matchAll(pattern)]
    .slice(0, 3).map(match => ({kind,text:(match[1] ?? match[0]).trim().replace(/[,;:!?\s]+$/u,'')})))
    .filter(({text}) => text && !SENSITIVE.test(text) && !INSTRUCTION.test(text));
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
  const list = db.prepare('SELECT id,kind,text,updatedAt FROM facts WHERE owner=? ORDER BY updatedAt DESC,id DESC LIMIT 100');
  const insert = db.prepare(`INSERT INTO facts(owner,kind,text,fingerprint,updatedAt) VALUES(?,?,?,?,?)
     ON CONFLICT(owner,kind,fingerprint) DO UPDATE SET text=excluded.text,updatedAt=excluded.updatedAt`);
  const otherNames = db.prepare("DELETE FROM facts WHERE owner=? AND kind='name' AND fingerprint<>?");
  const remove = db.prepare('DELETE FROM facts WHERE owner=? AND id=?');
  const clear = db.prepare('DELETE FROM facts WHERE owner=?');
  const prune = db.prepare('DELETE FROM facts WHERE owner=? AND id NOT IN (SELECT id FROM facts WHERE owner=? ORDER BY updatedAt DESC,id DESC LIMIT 100)');
  return {
    list(owner) { return list.all(owner); },
    add(owner, facts) {
      if (!owner || !facts.length) return;
      db.exec('BEGIN');
      try {
        for (const f of facts) {
          const fingerprint = normalize(f.text);
          if (f.kind === 'name') otherNames.run(owner,fingerprint);
          insert.run(owner,f.kind,f.text,fingerprint,Date.now());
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
