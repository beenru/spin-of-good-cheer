import React, {useEffect,useRef,useState,useMemo} from 'react';
import QRCode from 'qrcode';
import {csvText,fold,type Winner} from './core';

export function useCloudTally(code:string){
  const [data, setData] = useState<{
      name: string;
      winners: Winner[];
      updated: number;
    } | null>(null),
    [connected, setConnected] = useState(false),
    [hostOnline, setHostOnline] = useState(false),
    [last, setLast] = useState(0),
    [hostLast, setHostLast] = useState(0),
    [now, setNow] = useState(Date.now()),
    [highlight, setHighlight] = useState(new Set<string>());
  const seen = useRef<Set<string> | null>(null);
  const refreshRef = useRef<()=>void>(()=>{});
  useEffect(() => {
    let socket: WebSocket | undefined;
    let stopped = false, polling = false, dirty = false;
    let revision: number | undefined;
    let retry = 0, flash = 0, retryDelay = 1000;
    let lastPoll = 0;
    let controller: AbortController | undefined;
    seen.current = null;
    setHighlight(new Set());
    setData(null); setConnected(false); setHostOnline(false); setLast(0); setHostLast(0);
    async function poll() {
      if (stopped) return;
      if (!navigator.onLine) {setConnected(false);return;}
      if (polling) { dirty = true; return; }
      polling = true; dirty = false;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 8000);
      try {
        const suffix = revision === undefined ? "" : `?rev=${revision}`;
        const res = await fetch(`/api/events/${code}/live${suffix}`, { cache: "no-store", signal: controller.signal });
        if (!res.ok) throw Error(`Live tally HTTP ${res.status}`);
        const d = await res.json();
        if (stopped) return;
        if (typeof d.revision !== "number" || typeof d.name !== "string") throw Error("Invalid tally response");
        if (Array.isArray(d.winners)) {
          const ids = new Set<string>(d.winners.map((w: Winner) => w.winnerId));
          if (seen.current) {
            const added = new Set([...ids].filter(id => !seen.current!.has(id)));
            if (added.size) { setHighlight(added); clearTimeout(flash); flash = window.setTimeout(() => setHighlight(new Set()), 2600); }
          }
          seen.current = ids;
          setData({name:d.name, winners:d.winners, updated:d.updated});
          revision = d.revision;
        } else if (revision !== d.revision || seen.current === null) {
          revision = undefined; throw Error("Missing tally snapshot");
        }
        setHostOnline(Boolean(d.hostOnline));
        setHostLast(d.hostLastSeen ? Date.now() - Math.max(0, d.ageMs || 0) : 0);
        setConnected(true); setLast(Date.now());
      } catch { if (!stopped) setConnected(false); }
      finally { clearTimeout(timeout); polling = false; lastPoll = Date.now(); if (dirty && !stopped) void poll(); }
    }
    function connect() {
      if (stopped || !("WebSocket" in window)) return;
      try {
        const scheme = location.protocol === "https:" ? "wss:" : "ws:";
        socket = new WebSocket(`${scheme}//${location.host}/api/events/${code}/socket`);
        socket.onopen = () => { retryDelay = 1000; void poll(); };
        socket.onmessage = () => { if (!document.hidden) void poll(); else dirty = true; };
        socket.onerror = () => socket?.close();
        socket.onclose = () => {
          if (stopped) return;
          retry = window.setTimeout(connect, retryDelay);
          retryDelay = Math.min(30000, retryDelay * 2);
        };
      } catch { retry = window.setTimeout(connect, 30000); }
    }
    function visible() { if (!document.hidden) void poll(); }
    function offline(){setConnected(false);}
    refreshRef.current=()=>{void poll();};
    window.addEventListener("offline",offline);
    void poll(); connect();
    // The fallback fetch is cheap when the revision hasn't changed: no winner rows are read.
    const fallback = setInterval(() => {
      const period = document.hidden ? 60000 : socket?.readyState === 1 ? 25000 : 8000;
      if (Date.now() - lastPoll >= period) void poll();
    }, 1000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", visible);
    return () => {
      stopped = true; refreshRef.current=()=>{}; window.removeEventListener("offline",offline); controller?.abort(); socket?.close(); clearTimeout(retry); clearTimeout(flash);
      clearInterval(fallback); clearInterval(tick);
      document.removeEventListener("visibilitychange", visible); window.removeEventListener("online", visible);
    };
  }, [code]);
  const fresh=connected&&!!data&&now-last<40000;
  return {data,connected,hostOnline,last,hostLast,now,highlight,fresh,refresh:()=>refreshRef.current()};
}

class ApiError extends Error { constructor(message:string,public status:number){super(message);} }
async function api(code:string,action:string,token:string,data?:unknown){
 const res=await fetch(`/api/events/${code}/${action}`,{method:data===undefined?'GET':'POST',headers:{Authorization:`Bearer ${token}`,...(data===undefined?{}:{'Content-Type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data),cache:'no-store',signal:AbortSignal.timeout(10000)});
 const d=await res.json().catch(()=>null);
 if(!res.ok)throw new ApiError(d?.error||`HTTP ${res.status}`,res.status);
 if(!d||typeof d!=='object')throw Error('Invalid server response');return d;
}
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
const tokenOK=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);

// A fragment is not sent to Cloudflare in HTTP requests. Remove it after storing in this tab.
// Shared organizer invitation is a capability, not an identity or host credential.
export function useOrganizer(code:string,last:number){
 const storage=`cheer-organizer-${code}`;
 const [initial]=useState(()=>{const fragment=new URLSearchParams(location.hash.slice(1)).get('organizer');if(tokenOK(fragment))return {token:fragment,name:''};try{const s=JSON.parse(sessionStorage.getItem(storage)||'null');if(tokenOK(s?.token))return {token:s.token,name:typeof s.name==='string'?s.name:''};}catch{}return {token:'',name:''};});
 const [token,setToken]=useState(initial.token),[name,setName]=useState(initial.name),[authorized,setAuthorized]=useState(false),[status,setStatus]=useState('Checking invitation…');
 useEffect(()=>{function consume(){const t=new URLSearchParams(location.hash.slice(1)).get('organizer');if(tokenOK(t)){setAuthorized(false);setToken(t);setName('');history.replaceState(null,'',location.pathname+location.search);}};if(location.hash.startsWith('#organizer='))history.replaceState(null,'',location.pathname+location.search);window.addEventListener('hashchange',consume);return()=>window.removeEventListener('hashchange',consume);},[]);
 useEffect(()=>{try{if(token)sessionStorage.setItem(storage,JSON.stringify({token,name}));else sessionStorage.removeItem(storage);}catch{}},[token,name,storage]);
 useEffect(()=>{let stopped=false;if(!token){setAuthorized(false);return;}api(code,'organizer',token).then(d=>{if(!stopped){setAuthorized(d.role==='organizer');setStatus(d.role==='organizer'?'Organizer access verified':'This link is not an organizer invitation');}}).catch(e=>{if(!stopped){setAuthorized(false);setStatus(message(e));}});return()=>{stopped=true;};},[code,token,last]);
 return {token,name,setName,authorized,status,leave:()=>{setAuthorized(false);setToken('');setName('');}};
}
export function OrganizerInvite({code,secret}:{code:string;secret:string}){
 const [active,setActive]=useState<boolean|null>(null),[token,setToken]=useState(''),[qr,setQr]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState<'rotate'|'revoke'|null>(null),[copied,setCopied]=useState(false);
 const link=token?`${location.origin}/live/${code}#organizer=${token}`:'';
 useEffect(()=>{let stopped=false;api(code,'invite',secret).then(d=>{if(!stopped)setActive(!!d.active);}).catch(e=>{if(!stopped)setError(message(e));});return()=>{stopped=true;};},[code,secret]);
 useEffect(()=>{let stopped=false;setQr('');if(link)QRCode.toDataURL(link,{width:240,margin:2}).then(q=>{if(!stopped)setQr(q);}).catch(()=>{});return()=>{stopped=true;};},[link]);
 async function change(action:'rotate'|'revoke'){setBusy(true);setError('');setCopied(false);setToken('');try{const d=await api(code,'invite',secret,{action});setActive(!!d.active);setToken(tokenOK(d.token)?d.token:'');}catch(e){setError(`${message(e)}. Check access status before trying again.`);setActive(null);}finally{setBusy(false);setConfirm(null);}}
 return <section className="organizer-invite"><h3>Organizer invitation (private)</h3><p>Only share with prize-distribution staff. This grants claim and undo access, not raffle editing. One shared invitation per event; rotating it revokes all previous invitations.</p>
 <p className="muted">{active===null?'Access status unknown':active?'An invitation is active':'No active invitation'}</p>
 {link&&<>{qr&&<img className="qr" src={qr} alt="Private organizer QR code"/>}<input readOnly value={link} onFocus={e=>e.target.select()}/><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(link);setCopied(true);}catch{setError('Select and copy the invitation manually.');}}}>{copied?'Copied!':'Copy organizer invitation'}</button><p className="muted">Copy or save this invitation before closing. Only its hash is stored on the server, so it cannot be recovered later.</p></>}
 {confirm?<div className="notice"><p>{confirm==='revoke'?'Revoke all organizer claim access? Existing claims stay recorded.':'Generate a new invitation? Any previous invitation stops working immediately.'}</p><div className="actions"><button disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button><button className="primary" disabled={busy} onClick={()=>void change(confirm)}>{busy?'Working…':'Confirm'}</button></div></div>:<div className="actions"><button className="primary" disabled={busy} onClick={()=>active===false?void change('rotate'):setConfirm('rotate')}>{active===false?'Create organizer invitation':'Rotate organizer invitation'}</button><button disabled={busy||active===false} onClick={()=>setConfirm('revoke')}>Revoke access</button></div>}
 {error&&<p role="alert">{error}</p>}</section>;
}

type Credential={code:string;token:string;name:string};
type Props={winners:Winner[];available:boolean;fresh:boolean;credential?:Credential;refresh:()=>void;pending?:Set<string>;remove?:(w:Winner)=>void;highlight?:Set<string>;newest?:boolean;compact?:boolean};
export function ClaimTally({winners,available,fresh,credential,refresh,pending,remove,highlight,newest=false,compact=false}:Props){
 const [query,setQuery]=useState(''),[round,setRound]=useState(''),[prize,setPrize]=useState(''),[office,setOffice]=useState(''),[filter,setFilter]=useState('all');
 const [collapsed,setCollapsed]=useState<Record<number,boolean>>({}),[pages,setPages]=useState<Record<number,number>>({}),[filtersOpen,setFiltersOpen]=useState(()=>window.innerWidth>600);
 useEffect(()=>{setCollapsed({});setPages({});},[query,round,prize,office,filter]);
 const [confirm,setConfirm]=useState<Winner|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const busyRef=useRef(false),dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(confirm&&!dialog.current?.open)dialog.current?.showModal();},[confirm]);
 const rounds=useMemo(()=>[...new Set(winners.map(w=>w.round))].sort((a,b)=>newest?b-a:a-b),[winners,newest]);
 const prizes=[...new Set(winners.map(w=>w.category))].sort(),offices=[...new Set(winners.map(w=>w.office))].sort();
 const validRound=!compact&&round&&rounds.includes(Number(round))?round:'',validPrize=prizes.includes(prize)?prize:'',validOffice=!compact&&offices.includes(office)?office:'';
 const claimed=winners.filter(w=>!!w.claimedAt).length,known=winners.filter(w=>w.claimVersion!==undefined).length;
 const filtered=winners.filter(w=>(!validRound||w.round===Number(validRound))&&(!validPrize||w.category===validPrize)&&(!validOffice||w.office===validOffice)&&fold(w.name+' '+w.office).includes(fold(query))&&(filter==='all'||(filter==='claimed'&&!!w.claimedAt)||(filter==='unclaimed'&&w.claimVersion!==undefined&&!w.claimedAt)||(filter==='unknown'&&w.claimVersion===undefined)));
 const officeCounts=new Map<string,number>();if(!compact)winners.forEach(w=>officeCounts.set(w.office,(officeCounts.get(w.office)||0)+1));
 const searching=!!(query||validRound||validPrize||validOffice||filter!=='all');
 function exportAll(){const u=URL.createObjectURL(new Blob([csvText(winners)],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='raffle-winners.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
 async function commit(w:Winner){if(!credential||!fresh||w.claimVersion===undefined||busyRef.current)return;busyRef.current=true;setBusy(true);setNotice('Recording change — wait for server confirmation.');try{const d=await api(credential.code,'claim',credential.token,{winnerId:w.winnerId,claimed:!w.claimedAt,version:w.claimVersion,name:credential.name});if(d.ok!==true)throw Error('Claim not acknowledged');setNotice(w.claimedAt?`${w.name}: claim undone.`:`${w.name}: claim confirmed by server. You may release the prize.`);}catch(e){setNotice(`${message(e)}. Do not release another prize until you verify the latest claim status.`);}finally{setConfirm(null);refresh();busyRef.current=false;setBusy(false);}}
 return <div className="claim-tally">
  <div className="section-head"><h2>Prize distribution</h2><button disabled={!available} onClick={exportAll}>Export CSV</button></div>
  {!fresh&&<p className="notice">{available?'Claim information may be stale. Reconnect before changing or distributing prizes.':'Waiting for a synced tally. Claim information unavailable.'}</p>}
  <div className="claim-summary">{[['Total winners',available?winners.length:'—'],['Claimed',available?claimed:'—'],['Unclaimed',available?known-claimed:'—']].map(([label,count])=><div key={label}><span className="eyebrow">{label}</span><strong>{count}</strong></div>)}</div>
  <p className="muted">{known?Math.round(claimed/known*100):0}% of synced winners claimed{winners.length>known?` · ${winners.length-known} awaiting claim information`:''}</p>
  <progress className="claim-progress" value={claimed} max={Math.max(known,1)} aria-label="Prize distribution progress"/>
  {!compact&&<div className="office-counts">{[...officeCounts].sort(([a],[b])=>a.localeCompare(b)).map(([o,n])=><span className="tag" key={o}>{o} · {n}</span>)}</div>}
  <div className="claim-filters"><label>Search name or office<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search…"/></label><button type="button" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(v=>!v)}>{filtersOpen?"Hide filters":"Filters"}{searching?" · active":""}</button>{filtersOpen&&<><div className="claim-filter-grid" style={compact?{gridTemplateColumns:"repeat(2,minmax(0,1fr))"}:undefined}>
   {!compact&&<label>Round<select value={validRound} onChange={e=>setRound(e.target.value)}><option value="">All rounds</option>{[...rounds].sort((a,b)=>b-a).map(r=><option key={r} value={r}>Round {r}</option>)}</select></label>}
   <label>Prize<select value={validPrize} onChange={e=>setPrize(e.target.value)}><option value="">All prizes</option>{prizes.map(p=><option key={p} value={p}>{p}</option>)}</select></label>
   {!compact&&<label>Office<select value={validOffice} onChange={e=>setOffice(e.target.value)}><option value="">All offices</option>{offices.map(o=><option key={o}>{o}</option>)}</select></label>}
   <label>Claim status<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All</option><option value="unclaimed">Unclaimed</option><option value="claimed">Claimed</option><option value="unknown">Waiting / unknown</option></select></label></div>
   <div className="actions"><button onClick={()=>{setQuery('');setRound('');setPrize('');setOffice('');setFilter('all');setCollapsed({});setPages({});}}>Reset filters</button><button onClick={()=>setCollapsed(Object.fromEntries(rounds.map(r=>[r,false])))}>Expand all</button><button onClick={()=>setCollapsed(Object.fromEntries(rounds.map(r=>[r,true])))}>Collapse all</button></div></>}<span className="muted">Showing {filtered.length} of {winners.length} winners · CSV exports all winners</span>
  </div>
  {notice&&<div className="claim-feedback notice" role="status"><span>{notice}</span>{!busy&&<button onClick={()=>setNotice('')} aria-label="Dismiss status">✕</button>}</div>}
  {!filtered.length&&<div className="empty">{winners.length?'No matching winners.':available?'No winners yet.':'Waiting for results.'}</div>}
  <div className="groups">{rounds.filter(r=>filtered.some(w=>w.round===r)).map(r=>{const all=winners.filter(w=>w.round===r),list=filtered.filter(w=>w.round===r),count=all.filter(w=>w.claimedAt).length,hide=collapsed[r]??(!searching&&r!==Math.max(...rounds)),limit=pages[r]??50;
    return <section className="round-card" key={r}><button type="button" className="claim-round-toggle" aria-expanded={!hide} onClick={()=>setCollapsed(old=>({...old,[r]:!hide}))}><span>Round {r} · {[...new Set(all.map(w=>w.category))].join(' / ')}</span><span>{count}/{all.length} claimed {hide?'▾':'▴'}</span></button>{!hide&&<div className="category">{[...new Set(list.slice(0,limit).map(w=>w.category))].map(c=><div key={c}><h4>{c}</h4>{list.slice(0,limit).filter(w=>w.category===c).map(w=><div key={w.winnerId} className={'claim-winner '+(highlight?.has(w.winnerId)?'new-winner':'')}><span className="rank">{all.indexOf(w)+1}</span><div className="claim-person"><strong>{w.name}</strong><div className="muted">{w.office}</div>{w.claimedAt&&<small>{w.claimedBy||'Organizer'} · {new Date(w.claimedAt).toLocaleString()}</small>}</div><div className="claim-actions"><span className={'tag '+(w.claimedAt?'claim-ok':'')}>{w.claimVersion===undefined?'Waiting / unknown':w.claimedAt?'✓ Claimed':'Unclaimed'}</span>{pending&&<span className="tag">{pending.has(w.winnerId)?"Waiting to sync":w.claimVersion!==undefined?"Synced":"Sync status unknown"}</span>}{credential&&<button className={w.claimedAt?'quiet':'primary'} disabled={!fresh||busy||w.claimVersion===undefined||pending?.has(w.winnerId)} onClick={()=>{if(w.claimedAt)setConfirm(w);else void commit(w);}}>{w.claimedAt?'Undo claim':'Mark claimed'}</button>}{remove&&<button className="quiet" disabled={busy} aria-label={`Remove ${w.name}`} onClick={()=>remove(w)}>Remove</button>}</div></div>)}</div>)}{limit<list.length&&<button onClick={()=>setPages(old=>({...old,[r]:limit+50}))}>Show 50 more ({list.length-limit} remaining)</button>}</div>}</section>;
  })}</div>
  {confirm&&<dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)setConfirm(null);}}><h2>Undo claim?</h2><p>Mark {confirm.name}'s prize ({confirm.category}, round {confirm.round}) as unclaimed again? Verify the prize has not been released.</p><div className="actions"><button disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button><button className="danger" disabled={busy||!fresh||!credential} onClick={()=>void commit(confirm)}>Confirm undo</button></div></dialog>}
 </div>;
}
export function HostClaims({code,secret,locked,winners,pending,remove}:{code:string;secret:string;locked:boolean;winners:Winner[];pending:Set<string>;remove:(w:Winner)=>void}){
 const tally=useCloudTally(code);
 // Overlay cloud claim metadata onto local winners only. Never replace the host's raffle or outbox with a cloud snapshot.
 const remote=new Map((tally.data?.winners||[]).map(w=>[w.winnerId,w]));
 const merged=winners.map(w=>{const a=remote.get(w.winnerId);return {...w,claimedAt:a?.claimedAt,claimedBy:a?.claimedBy,claimVersion:a?.claimVersion};});
 return <ClaimTally compact winners={merged} available={true} fresh={tally.fresh} credential={locked?undefined:{code,token:secret,name:'Host'}} refresh={tally.refresh} pending={pending} remove={locked?undefined:remove}/>;
}
