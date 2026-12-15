import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../cloud/worker.ts';
import { empty, enqueue, drain, parseEntries, pickBatch, roundDrawPool, nextRoundSettings, prizeSettings, uid, landing, pointerIndex, csvText, startWildcardSettings, returnNormalSettings, winnerCategory, spinWinnerCount } from '../src/core.ts';

function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(readFileSync(new URL('../migrations/0001_initial.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0002_prize_claims.sql',import.meta.url),'utf8'));
 class Statement{constructor(sql,args=[]){this.sql=sql;this.args=args;}bind(...args){return new Statement(this.sql,args);}async first(){return db.prepare(this.sql).get(...this.args)||null;}async all(){return {results:db.prepare(this.sql).all(...this.args)};}async run(){return db.prepare(this.sql).run(...this.args);}execute(){const stmt=db.prepare(this.sql);return {results:/^\s*SELECT\b/i.test(this.sql)?stmt.all(...this.args):(stmt.run(...this.args),[])};}}
 let notifications=0;
 const env={DB:{prepare:sql=>new Statement(sql),async batch(s){db.exec('BEGIN');try{const results=s.map(x=>x.execute());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}},SETUP_KEY:'private-deployment-key',ASSETS:{fetch:()=>new Response('static')},LIVE:{idFromName:code=>code,get:()=>({fetch:async()=>{notifications++;return new Response('ok');}})}};
 const tasks=[];const ctx={waitUntil:p=>tasks.push(p)};
 const event={code:uid(),secret:uid()+uid(),name:'Christmas Party 2026'};
 async function call(action,method='GET',body,owner=event,auth=true){const headers={'Content-Type':'application/json',...(auth?{Authorization:`Bearer ${owner.secret}`}:{})};const res=await worker.fetch(new Request(`https://cheer.example/api/events/${owner.code}/${action}`,{method,headers,body:method==='POST'?JSON.stringify(body??{}):undefined}),env,ctx);return {status:res.status,body:await res.json()};}
 async function create(owner=event,key=env.SETUP_KEY){return call('create','POST',{name:owner.name,setupKey:key},owner);}
 async function send(kind,data,id=uid(),owner=event){const result=await call('change','POST',{id,kind,data},owner);assert.equal(result.status,200,JSON.stringify(result.body));return id;}
 return {db,env,event,call,create,send,tasks,notifications:()=>notifications};
}
const employees=()=>parseEntries(Array.from({length:1200},(_,i)=>`Employee ${i+1} | ${i%2?'Cebu':'Manila'}`).join('\n')).added;
const makeWinners=(pool,round,category)=>pool.map(e=>({...e,winnerId:uid(),round,category,wonAt:new Date().toISOString()}));

test('Entry parsing, fallback, duplicates and case-insensitive office grouping',()=>{const p=parseEntries('  Ana  Cruz | Manila\nAna Cruz | manila\n Ben \nCara\t\n | Cebu');assert.equal(p.added.length,3);assert.equal(p.duplicates,1);assert.equal(p.skipped[0].line,5);assert.equal(p.added[1].office,'General');assert.equal(p.added[2].office,'General');assert.equal(parseEntries('Dan | MANILA',p.added).added[0].office,'Manila');});
test('Wheel lands on every chosen index for 1–1,500 slices',()=>{for(let n=1;n<=1500;n++)for(let i=0;i<n;i++)for(const offset of [.15,.5,.85])assert.equal(pointerIndex(landing(13.7,n,i,offset),n),i);});
test('100 + 100 repeated prize, round pools and same prize reset',()=>{const r=empty();r.employees=employees();r.settings={...r.settings,category:'1000 cash',target:100};const first=pickBatch(roundDrawPool(r),100,0);r.winners=makeWinners(first,1,r.settings.category);r.settings=nextRoundSettings(r);assert.equal(r.settings.round,2);assert.equal(r.settings.category,'1000 cash');assert.equal(r.settings.target,100);const second=pickBatch(roundDrawPool(r),100,0);r.winners.push(...makeWinners(second,2,r.settings.category));assert.equal(new Set(r.winners.map(w=>w.id)).size,200);r.settings=nextRoundSettings(r);assert.equal(r.settings.round,3);assert.equal(nextRoundSettings(r),r.settings);assert.equal(prizeSettings(r,'Grand Prize').round,3);r.settings={...r.settings,office:'Cebu'};assert.ok(roundDrawPool(r).every(e=>e.office==='Cebu'));});
test('Cloud creation protected by setup key; restore and writes require host secret; events isolated',async()=>{const f=fixture();assert.equal((await f.create(f.event,'wrong')).status,403);assert.equal((await f.create()).status,200);assert.equal((await f.create()).status,200);assert.equal((await f.call('restore','GET',undefined,f.event,false)).status,401);assert.equal((await f.call('change','POST',{id:uid(),kind:'clear',data:null},f.event,false)).status,401);const other={code:uid(),secret:uid()+uid(),name:'Other year'};await f.create(other);await f.send('entries',employees());const pub=await f.call('live','GET',undefined,f.event,false);assert.equal(pub.status,200);assert.deepEqual(pub.body.winners,[]);assert.ok(!('employees' in pub.body));assert.ok(!('secret' in pub.body));assert.equal((await f.call('restore','GET',undefined,other)).body.raffle.employees.length,0);assert.equal((await f.call('restore')).body.raffle.employees.length,1200);});
test('Transactional 100 + 100 batch, revision checks, lost acknowledgment retry, remove, clear and restore',async()=>{const f=fixture();await f.create();const list=employees();await f.send('entries',list);const s={...empty().settings,target:100,category:'1000 cash'};await f.send('settings',s);const first=makeWinners(list.slice(0,100),1,s.category);const id=await f.send('winners',first);await f.send('winners',first,id);await f.send('settings',{...s,round:2});const second=makeWinners(list.slice(100,200),2,s.category);await f.send('winners',second);let live=(await f.call('live','GET',undefined,f.event,false)).body;assert.equal(live.winners.length,200);assert.equal(live.revision,2);assert.deepEqual(live.winners.map(w=>w.round),[...Array(100).fill(1),...Array(100).fill(2)]);const unchanged=(await f.call('live?rev=2','GET',undefined,f.event,false)).body;assert.ok(!('winners' in unchanged));assert.equal(unchanged.revision,2);const backup=(await f.call('restore')).body.raffle;assert.equal(backup.settings.round,2);assert.equal(backup.employees.length,1200);assert.equal(backup.winners.length,200);const removeId=await f.send('remove',first[0].winnerId);await f.send('remove',first[0].winnerId,removeId);await f.send('winners',first,id);live=(await f.call('live','GET',undefined,f.event,false)).body;assert.equal(live.winners.length,199);assert.equal(live.revision,3);const clear=await f.send('clear',null);await f.send('clear',null,clear);assert.equal((await f.call('live')).body.winners.length,0);assert.equal((await f.call('restore')).body.raffle.settings.round,1);await Promise.all(f.tasks);assert.ok(f.notifications()>0);});
test('Full 1,500-winner batch is one insert and can retry',async()=>{const f=fixture();await f.create();const list=parseEntries(Array.from({length:1500},(_,i)=>`Person ${i}|General`).join('\n')).added;const winners=makeWinners(list,1,'Sponsor');const id=await f.send('winners',winners);await f.send('winners',winners,id);assert.equal((await f.call('live')).body.winners.length,1500);assert.equal((await f.call('live')).body.revision,1);});
test('Offline outbox drains in order; lost response is idempotent against real Worker SQL',async()=>{const f=fixture();await f.create();let local={event:f.event,raffle:empty(),outbox:[]};const list=employees();const winners=makeWinners(list.slice(0,100),1,'Cash');local=enqueue(local,'entries',list);local=enqueue(local,'settings',{...empty().settings,target:100,category:'Cash'});local=enqueue(local,'winners',winners);const order=local.outbox.map(x=>x.id);const sent=[];const send=async op=>{sent.push(op.id);await f.send(op.kind,op.data,op.id);if(sent.length===3)throw Error('Connection lost after commit');};const ack=id=>{assert.equal(local.outbox[0].id,id);local={...local,outbox:local.outbox.slice(1)};};await assert.rejects(drain(()=>local,send,ack));assert.equal(local.outbox.length,1);await drain(()=>local,send,ack);assert.deepEqual(sent,[...order,order[2]]);assert.equal(local.outbox.length,0);assert.equal((await f.call('live')).body.winners.length,100);});

test('Organizer capability is isolated by event and cannot mutate raffle, restore, or invite',async()=>{
 const f=fixture();await f.create();const inv=await f.call('invite','POST',{action:'rotate'});assert.equal(inv.status,200);const organizer={...f.event,secret:inv.body.token};assert.match(organizer.secret,/^[a-f0-9]{64}$/);assert.notEqual(f.db.prepare('SELECT organizer_hash FROM events').get().organizer_hash,organizer.secret);
 assert.equal((await f.call('organizer','GET',undefined,organizer)).body.role,'organizer');
 for(const [action,method,body] of [['change','POST',{id:uid(),kind:'clear',data:null}],['restore','GET'],['invite','POST',{action:'rotate'}],['invite','GET'],['heartbeat','POST',{}]])assert.equal((await f.call(action,method,body,organizer)).status,401);
 const other={code:uid(),secret:uid()+uid(),name:'Other event'};await f.create(other);assert.equal((await f.call('organizer','GET',undefined,{...other,secret:organizer.secret})).status,401);
 assert.equal((await f.call('claim','POST',{winnerId:uid(),claimed:true,version:0,name:'Viewer'},f.event,false)).status,401);
 const rev=await f.call('invite','POST',{action:'rotate'});assert.notEqual(rev.body.token,organizer.secret);assert.equal((await f.call('organizer','GET',undefined,organizer)).status,401);
 const newOrg={...f.event,secret:rev.body.token};assert.equal((await f.call('organizer','GET',undefined,newOrg)).status,200);await f.call('invite','POST',{action:'revoke'});assert.equal((await f.call('organizer','GET',undefined,newOrg)).status,401);
});
test('Atomic claims, concurrent conflicting claim, stale undo, repeated prize rounds, revision and CSV',async()=>{
 const f=fixture();await f.create();const employees2=employees().slice(0,2);const w1=makeWinners(employees2.slice(0,1),1,'1000 cash')[0],w2=makeWinners(employees2.slice(0,1),2,'1000 cash')[0];await f.send('winners',[w1,w2]);const inv=await f.call('invite','POST',{action:'rotate'});const org={...f.event,secret:inv.body.token};
 const req={winnerId:w1.winnerId,claimed:true,version:0,name:'Staff A'};
 const responses=await Promise.all([f.call('claim','POST',req,org),f.call('claim','POST',{...req,name:'Staff B'},org)]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
 let live=(await f.call('live','GET',undefined,f.event,false)).body;assert.equal(live.revision,2);assert.equal(live.winners[0].claimVersion,1);assert.ok(live.winners[0].claimedAt);assert.ok(['Staff A','Staff B'].includes(live.winners[0].claimedBy));assert.equal(live.winners[1].claimVersion,0);assert.equal(live.winners[1].claimedAt,null);assert.ok(!('claim_op' in live.winners[0]));assert.ok(!('organizer_hash' in live));assert.match(csvText(live.winners),/Claim status/);assert.match(csvText(live.winners),/Claimed/);assert.equal((await f.call('restore')).body.raffle.winners[0].claimVersion,1);
 assert.equal((await f.call('claim','POST',{...req,claimed:false,version:0},org)).status,409);assert.equal((await f.call('claim','POST',{...req,claimed:false,version:1},org)).status,200);assert.equal((await f.call('claim','POST',req,org)).status,409);
 assert.equal((await f.call('claim','POST',{...req,version:2},f.event)).status,200);assert.equal((await f.call('live')).body.winners[0].claimedBy,'Host');
 await f.call('invite','POST',{action:'revoke'});assert.equal((await f.call('claim','POST',{...req,claimed:false,version:3},org)).status,401);assert.equal((await f.call('live')).body.winners[0].claimVersion,3);
 await f.send('remove',w1.winnerId);assert.equal((await f.call('claim','POST',{...req,version:3},f.event)).status,404);assert.equal((await f.call('live')).body.winners.length,1);await Promise.all(f.tasks);assert.ok(f.notifications()>0);
});
test('Migration preserves pre-existing winners and initializes them unclaimed',()=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../migrations/0001_initial.sql',import.meta.url),'utf8'));db.prepare('INSERT INTO events(code,secret_hash,name,settings,updated) VALUES(?,?,?,?,?)').run('old','hash','Old event','{}',123);db.prepare('INSERT INTO winners(event_code,winner_id,employee_id,name,office,round,category,won_at,op_order,item_order) VALUES(?,?,?,?,?,?,?,?,?,?)').run('old','winner','employee','Test employee','General',1,'Gift','2026-12-01T00:00:00.000Z',1,0);db.exec(readFileSync(new URL('../migrations/0002_prize_claims.sql',import.meta.url),'utf8'));const w=db.prepare('SELECT * FROM winners').get();assert.equal(w.name,'Test employee');assert.equal(w.claim_version,0);assert.equal(w.claimed_at,null);assert.equal(db.prepare('SELECT organizer_hash FROM events').get().organizer_hash,null);
});

test('Wildcard includes all offices and previous winners, without repeats within the round',()=>{
 const r=empty();r.employees=employees();r.settings={...r.settings,category:'Regular gift',target:100,office:'Cebu',skip:true,excluded:['manila']};
 r.winners=makeWinners(roundDrawPool(r).slice(0,40),1,r.settings.category);const normal={...r.settings};
 r.settings=startWildcardSettings(r);assert.equal(r.settings.round,2);assert.equal(r.settings.category,'');assert.equal(r.settings.office,null);assert.equal(r.settings.skip,false);assert.equal(roundDrawPool(r).length,1200);assert.ok(roundDrawPool(r).some(e=>e.id===r.winners[0].id));
 r.settings={...prizeSettings(r,'500 cash'),target:100};assert.equal(r.settings.round,2);assert.equal(winnerCategory(r.settings),'Wildcard · 500 cash');
 const picks=pickBatch(roundDrawPool(r),100,r.employees.findIndex(e=>e.id===r.winners[0].id));assert.equal(new Set(picks.map(e=>e.id)).size,100);assert.equal(picks[0].id,r.winners[0].id);
 r.winners.push(...makeWinners(picks.slice(0,97),2,winnerCategory(r.settings)));assert.equal(roundDrawPool(r).length,1103);assert.ok(roundDrawPool(r).every(e=>!picks.slice(0,97).some(p=>p.id===e.id)));
 const refill=pickBatch(roundDrawPool(r),3,0);r.winners.push(...makeWinners(refill,2,winnerCategory(r.settings)));assert.equal(r.winners.filter(w=>w.round===2).length,100);
 r.settings=returnNormalSettings(r);assert.deepEqual(r.settings,normal);assert.equal(r.winners.filter(w=>w.round===1).length,40);assert.ok(roundDrawPool(r).every(e=>e.office==='Cebu'&&!r.winners.some(w=>w.id===e.id)));
 r.winners.push(...makeWinners(roundDrawPool(r).slice(0,60),1,r.settings.category));r.settings=nextRoundSettings(r);assert.equal(r.settings.round,3);
});
test('Completed normal round resumes as new normal round, including repeated wildcard prizes and original skip setting',()=>{
 const r=empty();r.employees=employees();r.settings={...r.settings,category:'Regular',target:1,skip:false,office:'Cebu'};r.winners=makeWinners(roundDrawPool(r).slice(0,1),1,'Regular');
 r.settings=startWildcardSettings(r);r.settings=prizeSettings(r,'500 cash');assert.equal(r.settings.round,2);r.winners.push(...makeWinners(roundDrawPool(r).slice(0,1),2,winnerCategory(r.settings)));r.settings=nextRoundSettings(r);assert.equal(r.settings.round,3);assert.equal(winnerCategory(r.settings),'Wildcard · 500 cash');r.winners.push(...makeWinners(roundDrawPool(r).slice(0,1),3,winnerCategory(r.settings)));
 r.settings=returnNormalSettings(r);assert.equal(r.settings.round,4);assert.equal(r.settings.category,'');assert.equal(r.settings.skip,false);assert.equal(r.settings.office,'Cebu');assert.equal(r.settings.normalRound,undefined);assert.equal(roundDrawPool(r).length,600);
});
test('Wildcard offline settings and claims survive Worker replay, restore and clear',async()=>{
 const f=fixture();await f.create();let l={event:f.event,raffle:empty(),outbox:[]};const list=employees();const original={...l.raffle.settings,category:'Regular',target:100,office:null,skip:true};l=enqueue(l,'entries',list);l=enqueue(l,'settings',original);l=enqueue(l,'winners',makeWinners(list.slice(0,40),1,'Regular'));
 l=enqueue(l,'settings',startWildcardSettings(l.raffle));l=enqueue(l,'settings',{...prizeSettings(l.raffle,'500 cash'),target:100});const selected=pickBatch(roundDrawPool(l.raffle),100,0);l=enqueue(l,'winners',makeWinners(selected,2,winnerCategory(l.raffle.settings)));
 const snapshot=JSON.parse(JSON.stringify(l));assert.equal(snapshot.raffle.settings.normalRound.round,1);assert.equal(snapshot.raffle.winners.length,140);
 const ack=id=>{assert.equal(l.outbox[0].id,id);l={...l,outbox:l.outbox.slice(1)};};await drain(()=>l,op=>f.send(op.kind,op.data,op.id),ack);
 const backup=(await f.call('restore')).body.raffle;assert.deepEqual(backup.settings,l.raffle.settings);assert.equal(roundDrawPool(backup).length,1100);assert.equal(backup.winners.filter(w=>w.category==='Wildcard · 500 cash').length,100);
 const wild=backup.winners.find(w=>w.round===2);assert.equal((await f.call('claim','POST',{winnerId:wild.winnerId,claimed:true,version:0,name:'Host'})).status,200);
 l=enqueue(l,'settings',returnNormalSettings(l.raffle));await drain(()=>l,op=>f.send(op.kind,op.data,op.id),ack);assert.deepEqual((await f.call('restore')).body.raffle.settings,original);assert.equal((await f.call('live')).body.winners.find(w=>w.winnerId===wild.winnerId).claimVersion,1);
 l=enqueue(l,'settings',startWildcardSettings(l.raffle));l=enqueue(l,'clear',null);await drain(()=>l,op=>f.send(op.kind,op.data,op.id),ack);const cleared=(await f.call('restore')).body.raffle;assert.deepEqual(cleared.settings,l.raffle.settings);assert.equal(cleared.winners.length,0);assert.deepEqual(cleared.settings,original);
});


test('Batch sizes 10 and 25 reach a 100-winner quota without repeat winners',()=>{
 for(const batchSize of [10,25]){
  const r=empty();r.employees=employees();r.settings={...r.settings,category:'Cash',target:100,batchSize};
  const sizes=[];while(spinWinnerCount(r.settings,r.winners.length)>0){const n=spinWinnerCount(r.settings,r.winners.length);sizes.push(n);r.winners.push(...makeWinners(pickBatch(roundDrawPool(r),n,0),1,'Cash'));}
  assert.equal(sizes.length,100/batchSize);assert.equal(r.winners.length,100);assert.equal(new Set(r.winners.map(w=>w.id)).size,100);assert.equal(spinWinnerCount(r.settings,100),0);assert.equal(nextRoundSettings(r).batchSize,batchSize);
 }
});
test('Single and small prizes, final partial batch, all mode and absent winners',()=>{
 for(const [target,batchSize,confirmed,expected] of [[1,25,0,1],[3,25,0,3],[5,2,4,1],[100,25,96,4],[103,25,100,3],[100,undefined,7,93],[100,25,100,0],[100,25,105,0]])assert.equal(spinWinnerCount({...empty().settings,target,batchSize},confirmed),expected);
 const r=empty();r.employees=employees();r.settings={...r.settings,target:100,batchSize:25,category:'Cash'};const first=pickBatch(roundDrawPool(r),25,0);r.winners=makeWinners(first.slice(0,22),1,'Cash');assert.equal(spinWinnerCount(r.settings,22),25);assert.equal(roundDrawPool(r).length,1178);assert.ok(roundDrawPool(r).some(e=>e.id===first[24].id));
 for(let n=spinWinnerCount(r.settings,r.winners.length);n>0;n=spinWinnerCount(r.settings,r.winners.length))r.winners.push(...makeWinners(pickBatch(roundDrawPool(r),n,0),1,'Cash'));
 assert.equal(r.winners.length,100);assert.equal(new Set(r.winners.map(w=>w.id)).size,100);
});
test('Independent wildcard batch size and normal settings survive switch and clear',()=>{
 const r=empty();r.employees=employees();r.settings={...r.settings,target:100,batchSize:10,category:'Normal'};const normal={...r.settings};r.winners=makeWinners(r.employees.slice(0,10),1,'Normal');r.settings=startWildcardSettings(r);assert.equal(r.settings.batchSize,undefined);assert.equal(r.settings.normalRound.batchSize,10);r.settings={...r.settings,target:100,batchSize:25,category:'Sponsor'};assert.equal(spinWinnerCount(r.settings,0),25);r.winners.push(...makeWinners(pickBatch(roundDrawPool(r),25,0),2,winnerCategory(r.settings)));r.settings=returnNormalSettings(r);assert.deepEqual(r.settings,normal);assert.equal(spinWinnerCount(r.settings,10),10);
});
test('Worker validates and restores batch size, including optional legacy settings and wildcard clear',async()=>{
 const f=fixture();await f.create();const legacy={...empty().settings,target:100,category:'Cash'};await f.send('settings',legacy);assert.deepEqual((await f.call('restore')).body.raffle.settings,legacy);
 for(const value of [0,-1,1501,1.5,null,'25'])assert.equal((await f.call('change','POST',{id:uid(),kind:'settings',data:{...legacy,batchSize:value}})).status,400);
 for(const normal of [legacy,{...legacy,batchSize:10}]){
  await f.send('settings',normal);const r={...empty(),settings:normal};const wild={...startWildcardSettings(r),target:100,batchSize:25,category:'Sponsor'};
  await f.send('settings',wild);assert.deepEqual((await f.call('restore')).body.raffle.settings,wild);
  assert.equal((await f.call('change','POST',{id:uid(),kind:'settings',data:{...wild,normalRound:{...normal,batchSize:0}}})).status,400);
  await f.send('clear',null);assert.deepEqual((await f.call('restore')).body.raffle.settings,normal);
 }
});
