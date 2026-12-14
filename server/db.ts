import {DatabaseSync} from 'node:sqlite';
import {apply,empty,type Change,type Raffle,type EventInfo,type Winner} from '../src/core.ts';
import {createHash,timingSafeEqual} from 'node:crypto';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export function openDb(path:string){const db=new DatabaseSync(path);db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS events(code TEXT PRIMARY KEY, secret TEXT NOT NULL, name TEXT NOT NULL, employees TEXT NOT NULL, settings TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS winners(event TEXT NOT NULL REFERENCES events(code), id TEXT NOT NULL, payload TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY(event,id));
CREATE INDEX IF NOT EXISTS winners_event_seq ON winners(event,seq);
CREATE TABLE IF NOT EXISTS ops(event TEXT NOT NULL REFERENCES events(code), id TEXT NOT NULL, PRIMARY KEY(event,id));`);
const row=(code:string)=>db.prepare('SELECT * FROM events WHERE code=?').get(code) as any;
const auth=(code:string,secret:string)=>{const e=row(code);return !!e&&timingSafeEqual(Buffer.from(e.secret,'hex'),Buffer.from(hash(secret),'hex'));};
const winners=(code:string):Winner[]=>db.prepare('SELECT payload FROM winners WHERE event=? ORDER BY seq').all(code).map(x=>JSON.parse(String(x.payload)));
const snapshot=(code:string)=>{const e=row(code);return e?{name:e.name,raffle:{employees:JSON.parse(e.employees),settings:JSON.parse(e.settings),winners:winners(code)} as Raffle}:null;};
const live=(code:string)=>{const e=db.prepare('SELECT name,updated FROM events WHERE code=?').get(code);return e?{name:e.name,updated:e.updated,winners:winners(code)}:null;};
function write(event:EventInfo,op:Change){const {code,secret}=event;db.exec('BEGIN IMMEDIATE');try{let e=row(code);if(!e){if(op.kind!=='create')throw Error('Event not found');const r=empty();db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?)').run(code,hash(secret),event.name,JSON.stringify(r.employees),JSON.stringify(r.settings),Date.now());}if(!auth(code,secret))throw Error('Unauthorized');if(db.prepare('SELECT 1 FROM ops WHERE event=? AND id=?').get(code,op.id)){db.exec('COMMIT');return false;}
 const r=snapshot(code)!.raffle;const next=apply(r,op);if(op.kind==='winner'||op.kind==='winners'){const incoming=op.kind==='winner'?[op.data as Winner]:op.data as Winner[];const insert=db.prepare('INSERT OR IGNORE INTO winners VALUES(?,?,?,?)');let seq=Number(db.prepare('SELECT COALESCE(MAX(seq),0)+1 AS n FROM winners WHERE event=?').get(code)!.n);for(const w of incoming)insert.run(code,w.winnerId,JSON.stringify(w),seq++);}else if(op.kind==='remove'){db.prepare('DELETE FROM winners WHERE event=? AND id=?').run(code,String(op.data));}else if(op.kind==='clear'){db.prepare('DELETE FROM winners WHERE event=?').run(code);}
 db.prepare('UPDATE events SET employees=?,settings=?,updated=? WHERE code=?').run(JSON.stringify(next.employees),JSON.stringify(next.settings),Date.now(),code);db.prepare('INSERT INTO ops VALUES(?,?)').run(code,op.id);db.exec('COMMIT');return true;}catch(e){db.exec('ROLLBACK');throw e;}}
 return {db,auth,snapshot,live,write};}
