import { DatabaseSync } from 'node:sqlite';
import { digest,empty,transition } from './operations.js';
import { token,verify } from '../trail/guards.js';

function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key,sorted(value[key])]));
}
export function openStore(filename) {
  const db=new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS snapshots (sequence INTEGER PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS receipts (key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, body TEXT NOT NULL);
  `);
  db.prepare('INSERT OR IGNORE INTO snapshots VALUES (0,?)').run(JSON.stringify(empty()));
  const current=db.prepare('SELECT body FROM snapshots ORDER BY sequence DESC LIMIT 1');
  const version=db.prepare('SELECT body FROM snapshots WHERE sequence=?');
  const append=db.prepare('INSERT INTO snapshots VALUES (?,?)');
  const stored=db.prepare('SELECT * FROM receipts WHERE key=?');
  const save=db.prepare('INSERT INTO receipts VALUES (?,?,?)');
  const latest=() => JSON.parse(current.get().body);
  function at(sequence) {
    const row=version.get(sequence);
    verify(row,'version','没有该时点的有效记录',404);
    return JSON.parse(row.body);
  }
  function accept(key,raw) {
    token(key);
    const fingerprint=digest(JSON.stringify(sorted(raw)));
    db.exec('BEGIN IMMEDIATE');
    try {
      const found=stored.get(key);
      if (found) {
        verify(found.fingerprint === fingerprint,'replay','操作凭证已用于其他内容',409);
        db.exec('COMMIT');
        return { replay:true,receipt:JSON.parse(found.body) };
      }
      const { state,receipt }=transition(latest(),raw);
      append.run(state.sequence,JSON.stringify(state));
      save.run(key,fingerprint,JSON.stringify(receipt));
      db.exec('COMMIT');
      return { replay:false,receipt };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return { latest,at,accept,close:() => db.close() };
}
