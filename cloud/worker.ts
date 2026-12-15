import { defaults, uid, type Employee, type Winner, type Settings } from '../src/core.ts';

// Structural runtime types keep the Worker independent of Node and its SQLite driver.
interface Statement { bind(...args: (string|number|null)[]): Statement; first<T>(): Promise<T|null>; all<T>(): Promise<{results:T[]}>; run(): Promise<unknown>; }
interface D1 { prepare(sql:string):Statement; batch<T=unknown>(s:Statement[]):Promise<{results:T[]}[]>; }
interface Stub { fetch(input:Request|string, init?:RequestInit):Promise<Response>; }
interface Namespace { idFromName(name:string):unknown; get(id:unknown):Stub; }
interface State { acceptWebSocket(socket:WebSocket):void; getWebSockets():WebSocket[]; }
interface Env { DB:D1; LIVE:Namespace; ASSETS:Stub; SETUP_KEY?:string; }
interface Context { waitUntil(p:Promise<unknown>):void; }
declare const WebSocketPair: { new(): {0:WebSocket;1:WebSocket} };
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
class Problem extends Error { status:number; constructor(status:number,message:string){super(message);this.status=status;} }
const fail=(status:number,message:string):never=>{throw new Problem(status,message);};
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const validSecret=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const string=(v:unknown,max:number,empty=false):v is string=>typeof v==='string'&&v.length<=max&&(empty||v.trim().length>0);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function employee(v:unknown):v is Employee {return object(v)&&validId(v.id)&&string(v.name,300)&&string(v.office,200);}
function winner(v:unknown):v is Winner {return object(v)&&validId(v.winnerId)&&integer(v.round,1,1000000)&&string(v.category,300)&&string(v.wonAt,40)&&Number.isFinite(Date.parse(v.wonAt))&&employee(v);}
function roundConfig(v:unknown){return object(v)&&integer(v.round,1,1000000)&&integer(v.target,1,1500)&&(v.batchSize===undefined||integer(v.batchSize,1,1500))&&string(v.category,300,true)&&(v.office===null||string(v.office,200))&&typeof v.skip==='boolean';}
function settings(v:unknown):v is Settings {return object(v)&&roundConfig(v)&&Array.isArray(v.excluded)&&v.excluded.length<=10000&&v.excluded.every(x=>string(x,200))&&(v.normalRound===undefined||(roundConfig(v.normalRound)&&object(v.normalRound)&&Number(v.normalRound.round)<Number(v.round)&&v.office===null&&v.skip===false&&typeof v.category==='string'&&v.category.length<=289));}
async function hash(s:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');}
function equal(a:string,b:string){let n=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)n|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return n===0;}
async function body(req:Request):Promise<Record<string,unknown>>{if(!req.headers.get('content-type')?.startsWith('application/json'))fail(415,'JSON required');const reader=req.body?.getReader();if(!reader)throw new Problem(400,'Missing JSON');const chunks:Uint8Array[]=[];let total=0;while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>1_500_000){await reader.cancel();fail(413,'Request too large');}chunks.push(value);}const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}let v:unknown;try{v=JSON.parse(new TextDecoder().decode(bytes));}catch{fail(400,'Invalid JSON');}if(!object(v))throw new Problem(400,'Invalid object');return v;}
interface EventRow {code:string;name:string;secret_hash:string;employees:string;settings:string;updated:number;host_seen:number;revision:number;}
const metaSQL='SELECT name,updated,host_seen,revision FROM events WHERE code=?';
const winnersSQL='SELECT employee_id AS id,winner_id AS winnerId,name,office,round,category,won_at AS wonAt,claimed_at AS claimedAt,claimed_by AS claimedBy,claim_version AS claimVersion FROM winners WHERE event_code=? ORDER BY op_order,item_order';
const stmt=(env:Env,sql:string,...args:(string|number|null)[])=>env.DB.prepare(sql).bind(...args);
async function auth(req:Request,env:Env,code:string){const secret=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'';if(!validSecret(secret))fail(401,'Host secret required');const row=await stmt(env,'SELECT secret_hash FROM events WHERE code=?',code).first<{secret_hash:string}>();if(!row||!equal(row.secret_hash,await hash(secret)))fail(401,'Wrong host credentials or unknown event');return secret;}
function presence(row:Pick<EventRow,'host_seen'>){const ageMs=row.host_seen?Math.max(0,Date.now()-row.host_seen):0;return {hostOnline:row.host_seen>0&&ageMs<45000,hostLastSeen:row.host_seen,ageMs};}
async function notify(env:Env,code:string){try{await env.LIVE.get(env.LIVE.idFromName(code)).fetch('https://internal/notify',{method:'POST'});}catch(e){console.error('Live notification failed; fallback polling remains active',e);}}
async function create(req:Request,env:Env,code:string){const v=await body(req);const secret=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'';if(!validSecret(secret)||!string(v.name,200)||!string(v.setupKey,512))throw new Problem(400,'Invalid event details');const h=await hash(secret);const existing=await stmt(env,'SELECT secret_hash FROM events WHERE code=?',code).first<{secret_hash:string}>();if(existing){if(!equal(existing.secret_hash,h))fail(409,'Event code already in use');return json({ok:true});}if(!env.SETUP_KEY||!equal(await hash(env.SETUP_KEY),await hash(v.setupKey)))fail(403,'Incorrect deployment setup key');const now=Date.now();await stmt(env,'INSERT INTO events(code,secret_hash,name,settings,updated,host_seen) VALUES(?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING',code,h,v.name,JSON.stringify(defaults()),now,now).run();const created=await stmt(env,'SELECT secret_hash FROM events WHERE code=?',code).first<{secret_hash:string}>();if(!created||!equal(created.secret_hash,h))fail(409,'Event code already in use');return json({ok:true});}
async function change(req:Request,env:Env,code:string,ctx:Context){await auth(req,env,code);const op=await body(req);if(!validId(op.id))throw new Problem(400,'Invalid operation id');const id=op.id;const data=op.data;const now=Date.now();const guard='NOT EXISTS (SELECT 1 FROM operations WHERE event_code=? AND op_id=?)';const ops:Statement[]=[];const mutation=(sql:string,...args:(string|number|null)[])=>ops.push(stmt(env,sql,...args,code,id));let tally=false;
 switch(op.kind){
 case 'entries':if(!Array.isArray(data)||data.length>10000||!data.every(employee))throw new Problem(400,'Invalid employee list');mutation(`UPDATE events SET employees=? WHERE code=? AND ${guard}`,JSON.stringify(data),code);break;
 case 'settings':if(!settings(data))throw new Problem(400,'Invalid round settings');mutation(`UPDATE events SET settings=? WHERE code=? AND ${guard}`,JSON.stringify(data),code);break;
 case 'winner':case 'winners':{const list=op.kind==='winner'?[data]:data;if(!Array.isArray(list)||list.length<1||list.length>1500||!list.every(winner))throw new Problem(400,'Invalid winners');tally=true;
 // One SQL statement for up to 1,500 winners; no per-winner API/SQL calls.
 mutation(`INSERT INTO winners(event_code,winner_id,employee_id,name,office,round,category,won_at,op_order,item_order)
 SELECT ?,json_extract(j.value,'$.winnerId'),json_extract(j.value,'$.id'),json_extract(j.value,'$.name'),json_extract(j.value,'$.office'),json_extract(j.value,'$.round'),json_extract(j.value,'$.category'),json_extract(j.value,'$.wonAt'),(SELECT revision+1 FROM events WHERE code=?),CAST(j.key AS INTEGER)
 FROM json_each(?) j WHERE ${guard} ON CONFLICT(event_code,winner_id) DO NOTHING`,code,code,JSON.stringify(list));break;}
 case 'remove':if(!validId(data))throw new Problem(400,'Invalid winner id');tally=true;mutation(`DELETE FROM winners WHERE event_code=? AND winner_id=? AND ${guard}`,code,data);break;
 case 'clear':tally=true;mutation(`DELETE FROM winners WHERE event_code=? AND ${guard}`,code);mutation(`UPDATE events SET settings=CASE WHEN json_type(settings,'$.normalRound')='object' THEN json_patch(json_set(json_remove(settings,'$.normalRound'),'$.round',1,'$.category',json_extract(settings,'$.normalRound.category'),'$.target',json_extract(settings,'$.normalRound.target'),'$.office',json_extract(settings,'$.normalRound.office'),'$.skip',json(CASE WHEN json_extract(settings,'$.normalRound.skip') THEN 'true' ELSE 'false' END)),json_object('batchSize',json_extract(settings,'$.normalRound.batchSize'))) ELSE json_set(settings,'$.round',1) END WHERE code=? AND ${guard}`,code);break;
 default:fail(400,'Unknown operation');
 }
 if(tally)mutation(`UPDATE events SET revision=revision+1,updated=? WHERE code=? AND ${guard}`,now,code);
 // D1 batch is transactional: marker is committed with all mutations, never before them.
 ops.push(stmt(env,'INSERT INTO operations(event_code,op_id) VALUES(?,?) ON CONFLICT DO NOTHING',code,id));
 await env.DB.batch(ops);if(tally)ctx.waitUntil(notify(env,code));return json({ok:true});
}
async function live(env:Env,code:string,url:URL){const row=await stmt(env,metaSQL,code).first<EventRow>();if(!row)throw new Problem(404,'Event not found');if(url.searchParams.get('rev')===String(row.revision))return json({name:row.name,updated:row.updated,revision:row.revision,...presence(row)});
 // Read metadata and tally in the same transaction to avoid pairing a new revision with an old list.
 const [m,w]=await env.DB.batch<EventRow|Winner>([stmt(env,metaSQL,code),stmt(env,winnersSQL,code)]);const snap=m.results[0] as EventRow;if(!snap)throw new Problem(404,'Event not found');return json({name:snap.name,updated:snap.updated,revision:snap.revision,winners:w.results,...presence(snap)});}
// Organizer capabilities are event-scoped, hashed at rest, and never authorize host operations.
async function claimRole(req:Request,env:Env,code:string){
 const token=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
 if(!validSecret(token))throw new Problem(401,'Organizer invitation or host secret required');
 const h=await hash(token);
 const row=await stmt(env,'SELECT secret_hash,organizer_hash FROM events WHERE code=?',code).first<{secret_hash:string;organizer_hash:string|null}>();
 if(!row)throw new Problem(401,'Unknown event');
 if(equal(row.secret_hash,h))return {role:'host' as const,h};
 if(row.organizer_hash&&equal(row.organizer_hash,h))return {role:'organizer' as const,h};
 throw new Problem(401,'Organizer access expired or revoked. Ask the host for a new invitation.');
}
async function invite(req:Request,env:Env,code:string,ctx:Context){
 await auth(req,env,code);
 if(req.method==='GET'){const row=await stmt(env,'SELECT organizer_hash FROM events WHERE code=?',code).first<{organizer_hash:string|null}>();return json({active:!!row?.organizer_hash});}
 const v=await body(req);if(v.action!=='rotate'&&v.action!=='revoke')throw new Problem(400,'Unknown invitation action');
 const token=v.action==='rotate'?uid()+uid():null;
 await stmt(env,'UPDATE events SET organizer_hash=? WHERE code=?',token?await hash(token):null,code).run();
 ctx.waitUntil(notify(env,code));return json({active:!!token,token});
}
async function claim(req:Request,env:Env,code:string,ctx:Context){
 const who=await claimRole(req,env,code),v=await body(req);
 if(!validId(v.winnerId)||typeof v.claimed!=='boolean'||!integer(v.version,0,Number.MAX_SAFE_INTEGER-1))throw new Problem(400,'Invalid claim request');
 if(who.role==='organizer'&&!string(v.name,100))throw new Problem(400,'Enter your organizer name');
 const actor=who.role==='host'?'Host':String(v.name).trim().replace(/\s+/g,' ');
 const stamp=new Date().toISOString(),op=uid(),now=Date.now();
 // Compare-and-set in a transaction. A stale claim or undo cannot overwrite a newer one.
 // Recheck the credential in SQL so a revocation racing the request is also enforced.
 const authColumn=who.role==='host'?'secret_hash':'organizer_hash';
 const [,,result]=await env.DB.batch<{claim_op:string;claim_version:number}>([
  stmt(env,`UPDATE winners SET claimed_at=?,claimed_by=?,claim_version=claim_version+1,claim_op=? WHERE event_code=? AND winner_id=? AND claim_version=? AND ${v.claimed?'claimed_at IS NULL':'claimed_at IS NOT NULL'} AND EXISTS(SELECT 1 FROM events WHERE code=? AND ${authColumn}=?)`,v.claimed?stamp:null,v.claimed?actor:null,op,code,v.winnerId,v.version,code,who.h),
  stmt(env,'UPDATE events SET revision=revision+1,updated=? WHERE code=? AND EXISTS(SELECT 1 FROM winners WHERE event_code=? AND winner_id=? AND claim_op=?)',now,code,code,v.winnerId,op),
  stmt(env,'SELECT claim_op,claim_version FROM winners WHERE event_code=? AND winner_id=?',code,v.winnerId)
 ]);
 const row=result.results[0];
 if(!row)throw new Problem(404,'Winner no longer exists. Refresh the tally.');
 if(row.claim_op!==op)throw new Problem(409,'Claim status changed or access was revoked. Check the latest tally before handing out a prize.');
 ctx.waitUntil(notify(env,code));return json({ok:true,claimed:v.claimed,claimedAt:v.claimed?stamp:null,claimedBy:v.claimed?actor:null,claimVersion:row.claim_version});
}
export class LiveHub {
 private state:State;
 constructor(state:State){this.state=state;}
 async fetch(req:Request){const path=new URL(req.url).pathname;if(path==='/notify'&&req.method==='POST'){for(const ws of this.state.getWebSockets()){try{ws.send('changed');}catch{try{ws.close(1011,'Reconnect');}catch{}}}return new Response('ok');}if(path==='/socket'&&req.headers.get('Upgrade')?.toLowerCase()==='websocket'){const pair=new WebSocketPair();this.state.acceptWebSocket(pair[1]);return new Response(null,{status:101,webSocket:pair[0]} as ResponseInit);}return new Response('Not found',{status:404});}
 webSocketMessage(ws:WebSocket){ws.close(1008,'Read-only stream');}
 webSocketClose(ws:WebSocket,code:number){try{ws.close(code,'Closed');}catch{}}
 webSocketError(ws:WebSocket){try{ws.close(1011,'Reconnect');}catch{}}
}
export default {async fetch(req:Request,env:Env,ctx:Context):Promise<Response>{try{const url=new URL(req.url);if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(req);const match=url.pathname.match(/^\/api\/events\/([a-f0-9]{32})\/(create|change|restore|heartbeat|share|live|socket|invite|organizer|claim)$/);if(!match)return json({error:'Not found'},404);const [,code,action]=match;const method=req.method;
 if(method==='POST'){const origin=req.headers.get('Origin');if(origin&&origin!==url.origin)fail(403,'Cross-origin writes forbidden');}
 if(action==='create'&&method==='POST')return await create(req,env,code);
 if(action==='change'&&method==='POST')return await change(req,env,code,ctx);
 if(action==='invite'&&(method==='GET'||method==='POST'))return await invite(req,env,code,ctx);
 if(action==='organizer'&&method==='GET'){const role=await claimRole(req,env,code);return json({role:role.role});}
 if(action==='claim'&&method==='POST')return await claim(req,env,code,ctx);
 if(action==='live'&&method==='GET')return await live(env,code,url);
 if(action==='socket'&&method==='GET'){if(req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return json({error:'WebSocket required'},426);const origin=req.headers.get('Origin');if(origin&&origin!==url.origin)fail(403,'Cross-origin sockets forbidden');if(!await stmt(env,'SELECT code FROM events WHERE code=?',code).first())fail(404,'Event not found');return env.LIVE.get(env.LIVE.idFromName(code)).fetch(new Request('https://internal/socket',{headers:req.headers}));}
 if(action==='restore'&&method==='GET'){await auth(req,env,code);const [e,w]=await env.DB.batch<EventRow|Winner>([stmt(env,'SELECT name,employees,settings FROM events WHERE code=?',code),stmt(env,winnersSQL,code)]);const row=e.results[0] as EventRow;return json({name:row.name,raffle:{employees:JSON.parse(row.employees),settings:JSON.parse(row.settings),winners:w.results}});}
 if(action==='heartbeat'&&method==='POST'){await auth(req,env,code);await stmt(env,'UPDATE events SET host_seen=? WHERE code=?',Date.now(),code).run();return json({ok:true});}
 if(action==='share'&&method==='GET'){await auth(req,env,code);return json({origins:[url.origin]});}
 return json({error:'Method not allowed'},405);
 }catch(e){if(e instanceof Problem)return json({error:e.message},e.status);console.error('Worker request failed',e);return json({error:'Server error; retry later'},500);}}};
