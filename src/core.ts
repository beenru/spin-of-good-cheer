export type Employee={id:string;name:string;office:string};
export type Winner=Employee & {winnerId:string;round:number;category:string;wonAt:string;claimedAt?:string|null;claimedBy?:string|null;claimVersion?:number};
export type Settings={round:number;category:string;target:number;office:string|null;skip:boolean;excluded:string[]};
export type Raffle={employees:Employee[];winners:Winner[];settings:Settings};
export type EventInfo={code:string;secret:string;name:string};
export type Change={id:string;kind:'create'|'entries'|'settings'|'winner'|'winners'|'remove'|'clear';data:unknown};
export type LocalEvent={event:EventInfo;raffle:Raffle;outbox:Change[]};
export const defaults=():Settings=>({round:1,category:'',target:1,office:null,skip:true,excluded:[]});
export const empty=():Raffle=>({employees:[],winners:[],settings:defaults()});
export const clean=(s:string)=>s.trim().replace(/\s+/g,' ');
export const fold=(s:string)=>clean(s).toLowerCase();
export const key=(e:Pick<Employee,'name'|'office'>)=>JSON.stringify([fold(e.name),fold(e.office)]);
export const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
export function parseEntries(text:string, existing:Employee[]=[], csv=false){
 const offices=new Map(existing.map(e=>[fold(e.office),e.office])); const seen=new Set(existing.map(key)); const added:Employee[]=[]; const skipped:{line:number;reason:string}[]=[]; let duplicates=0;
 const rows=text.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/); if(rows.at(-1)==='')rows.pop();
 rows.forEach((row,i)=>{let fields:string[]; if(row.includes('|'))fields=row.split('|');else if(row.includes('\t'))fields=row.split('\t');else if(csv){fields=[];let f='',quoted=false;for(let j=0;j<row.length;j++){const c=row[j];if(c==='"'){if(quoted&&row[j+1]==='"'){f+='"';j++;}else quoted=!quoted;}else if(c===','&&!quoted){fields.push(f);f='';}else f+=c;}fields.push(f);}else fields=[row];
 const name=clean(fields[0]??'');if(!name){skipped.push({line:i+1,reason:'Missing name'});return;}let office=clean(fields.slice(1).join(csv?',':' '))||'General'; const canonical=offices.get(fold(office));if(canonical)office=canonical;else offices.set(fold(office),office);const e={id:uid(),name,office};if(seen.has(key(e))){duplicates++;return;}seen.add(key(e));added.push(e);});return {added,duplicates,skipped};
}
export function officesOf(entries:Employee[]){const m=new Map<string,number>();for(const e of entries)m.set(e.office,(m.get(e.office)??0)+1);return [...m].sort(([a],[b])=>a.localeCompare(b));}
export function drawPool(r:Raffle){const won=new Set(r.winners.map(key));return r.employees.filter(e=>(r.settings.office===null||fold(e.office)===fold(r.settings.office))&&(!r.settings.skip||!won.has(key(e))));}
// A person can win at most once in a single prize round, even when repeat wins across rounds are enabled.
export function roundDrawPool(r:Raffle){const won=new Set(r.winners.filter(w=>w.round===r.settings.round).map(key));return drawPool(r).filter(e=>!won.has(key(e)));}
export function prizeSettings(r:Raffle,category:string):Settings{const name=clean(category);if(!name||fold(name)===fold(r.settings.category))return r.settings;const used=r.winners.some(w=>w.round===r.settings.round);return {...r.settings,category:name,round:used?Math.max(r.settings.round,...r.winners.map(w=>w.round))+1:r.settings.round};}
// Start a separate completed-prize round without changing the prize or draw settings.
export function nextRoundSettings(r:Raffle):Settings {
 const s=r.settings;
 if(!clean(s.category)||r.winners.filter(w=>w.round===s.round).length<s.target)return s;
 const lastRound=r.winners.reduce((max,w)=>Math.max(max,w.round),s.round);
 return {...s,round:lastRound+1};
}
// Uniform sampling without replacement. The first index is the wheel's fair selection.
export function pickBatch(pool:Employee[],count:number,first:number,random:(n:number)=>number=fairInt):Employee[]{if(!Number.isInteger(count)||count<1||count>pool.length||!Number.isInteger(first)||first<0||first>=pool.length)throw Error('Not enough eligible names or invalid draw');const list=pool.slice();[list[0],list[first]]=[list[first],list[0]];for(let i=1;i<count;i++){const j=i+random(list.length-i);[list[i],list[j]]=[list[j],list[i]];}return list.slice(0,count);}
export const TAU=2*Math.PI; export const mod=(x:number,n=TAU)=>((x%n)+n)%n;
export function fairInt(n:number){if(!Number.isSafeInteger(n)||n<1||n>2**32)throw Error('Invalid range');const max=2**32-(2**32%n);let x:number;do{x=crypto.getRandomValues(new Uint32Array(1))[0];}while(x>=max);return x%n;}
// Canvas slice zero starts at twelve o'clock; positive rotation is clockwise.
export function pointerIndex(rotation:number,n:number){return Math.min(n-1,Math.floor(mod(-rotation)/TAU*n));}
export function landing(current:number,n:number,index:number,offset=.5,turns=7){const goal=mod(-(index+offset)*TAU/n);return current+turns*TAU+mod(goal-mod(current));}
export function apply(r:Raffle,change:Change):Raffle{switch(change.kind){case 'entries':return {...r,employees:change.data as Employee[]};case 'settings':return {...r,settings:change.data as Settings};case 'winner':case 'winners':{const incoming=change.kind==='winner'?[change.data as Winner]:change.data as Winner[];const seen=new Set(r.winners.map(w=>w.winnerId));const added=incoming.filter(w=>{if(seen.has(w.winnerId))return false;seen.add(w.winnerId);return true;});return added.length?{...r,winners:[...r.winners,...added]}:r;}case 'remove':return {...r,winners:r.winners.filter(w=>w.winnerId!==change.data)};case 'clear':return {...r,winners:[],settings:{...r.settings,round:1}};default:return r;}}
export function enqueue(local:LocalEvent,kind:Change['kind'],data:unknown):LocalEvent{const change={id:uid(),kind,data};return {...local,raffle:apply(local.raffle,change),outbox:[...local.outbox,change]};}
// Acknowledge only after a successful send. Callbacks read current state, so new writes during sync are retained.
export async function drain(get:()=>LocalEvent,send:(op:Change)=>Promise<void>,ack:(id:string)=>void){while(get().outbox.length){const op=get().outbox[0];await send(op);ack(op.id);}}
export function csvText(winners:Winner[]){const q=(v:unknown)=>{let s=String(v);if(/^[\s\uFEFF]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};return '\uFEFF'+[['Round','Category','Name','Office','Won at','Claim status','Claimed at','Claimed by'],...winners.map(w=>[w.round,w.category,w.name,w.office,w.wonAt,w.claimVersion===undefined?'Unknown / not synced':w.claimedAt?'Claimed':'Unclaimed',w.claimedAt??'',w.claimedBy??''])].map(r=>r.map(q).join(',')).join('\r\n');}
