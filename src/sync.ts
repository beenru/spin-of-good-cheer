import { useEffect, useRef, useState } from 'react';
import { empty, enqueue, uid, type LocalEvent, type Change, type EventInfo, type Raffle } from './core';

// A new origin and key intentionally start fresh; no localhost data is imported.
const STORAGE = 'spin-of-good-cheer-cloud-v1';
const LOCK = 'spin-of-good-cheer-cloud-host';
const errorText = (e:unknown) => e instanceof Error ? e.message : String(e);
export function newEvent(name:string,setupKey:string):LocalEvent {
  const event={code:uid(),secret:uid()+uid(),name};
  return enqueue({event,raffle:empty(),outbox:[]},'create',{name,setupKey});
}
export async function request(event:EventInfo,action:string,data?:unknown):Promise<any> {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try {
    const post=action==='create'||action==='change'||action==='heartbeat';
    const res=await fetch(`/api/events/${event.code}/${action}`,{method:post?'POST':'GET',headers:{Authorization:`Bearer ${event.secret}`,...(post?{'Content-Type':'application/json'}:{})},body:post?JSON.stringify(data??{}):undefined,cache:'no-store',signal:controller.signal});
    const raw=await res.json().catch(()=>null);
    if(!res.ok)throw Error(raw?.error||`Server HTTP ${res.status}`);
    if(!raw||typeof raw!=='object')throw Error('Invalid server response');
    return raw;
  } finally { clearTimeout(timer); }
}
export async function restore(code:string,secret:string):Promise<LocalEvent>{
  const event={code,secret,name:''};const d=await request(event,'restore');
  if(typeof d.name!=='string'||!d.raffle||!Array.isArray(d.raffle.employees)||!Array.isArray(d.raffle.winners)||!d.raffle.settings)throw Error('Invalid backup');
  return {event:{...event,name:d.name},raffle:d.raffle as Raffle,outbox:[]};
}
function load():LocalEvent|null {const raw=localStorage.getItem(STORAGE);if(!raw)return null;const l=JSON.parse(raw);if(!l?.event||!l?.raffle||!Array.isArray(l.outbox))throw Error('Invalid local raffle backup. Do not clear storage; contact support.');return l;}
export function useHost(){
  const [initial]=useState(()=>{try{return {local:load(),error:''}}catch(e){return {local:null,error:errorText(e)}}});
  const [local,setLocal]=useState<LocalEvent|null>(initial.local);
  const ref=useRef(local);
  const [blocked,setBlocked]=useState(true);
  const lockRef=useRef(false);
  const [lockError,setLockError]=useState('Acquiring host lock…');
  const [storageError,setStorageError]=useState(initial.error);
  const [syncError,setSyncError]=useState('');
  const [status,setStatus]=useState<'Synced'|'Syncing…'|'Offline'>('Offline');
  const running=useRef(false),nextTry=useRef(0),delay=useRef(1000),lastBeat=useRef(0),force=useRef<()=>void>(()=>{});
  function persist(next:LocalEvent){try{localStorage.setItem(STORAGE,JSON.stringify(next));ref.current=next;setLocal(next);setStorageError('');return true;}catch(e){setStorageError('Could not save locally. Keep this tab open and free browser storage. '+errorText(e));return false;}}
  useEffect(()=>{
    let cancelled=false;let release:()=>void=()=>{};let retryTimer:number|undefined;
    if(!window.isSecureContext||!navigator.locks){setLockError('Host requires Chrome or Edge on HTTPS (or localhost) with Web Locks enabled.');return;}
    // Retry contention without taking over another host or bypassing Web Locks.
    function acquire(){
      if(cancelled)return;
      navigator.locks.request(LOCK,{ifAvailable:true},async lock=>{
        if(cancelled)return;
        if(!lock){
          setLockError('Another host tab holds the lock. Close the other host tab; this page retries automatically.');
          retryTimer=window.setTimeout(acquire,1000);
          return;
        }
        try { const latest=load();ref.current=latest;setLocal(latest); } catch(e) {setStorageError(errorText(e));setLockError('Host storage could not be loaded.');return;}
        lockRef.current=true;setBlocked(false);setLockError('');
        await new Promise<void>(resolve=>{release=resolve;});
        lockRef.current=false;
      }).catch(e=>{if(!cancelled)setLockError('Could not acquire host lock: '+errorText(e));});
    }
    acquire();
    return()=>{cancelled=true;if(retryTimer!==undefined)clearTimeout(retryTimer);lockRef.current=false;release();};
  },[]);
  function change(kind:Change['kind'],data:unknown){
    if(!lockRef.current||!ref.current||initial.error)return false;
    // Reject oversize/invalid payloads before they can block later ordered operations.
    if(kind==='entries' && (!Array.isArray(data)||data.length>10000||data.some(e=>typeof e.name!=='string'||e.name.length>300||typeof e.office!=='string'||e.office.length>200))){setStorageError('Entry limit: 10,000 people; names up to 300 characters and offices up to 200.');return false;}
    if(kind==='settings') {const s=data as Raffle['settings'];if(s.category.length>300||s.excluded.length>10000||s.round>1000000){setStorageError('Prize names are limited to 300 characters.');return false;}}
    const next=enqueue(ref.current,kind,data);
    if(new TextEncoder().encode(JSON.stringify(next.outbox.at(-1))).byteLength>1500000){setStorageError('This change exceeds the 1.5 MB cloud operation limit. Reduce the size of the import.');return false;}
    if(!persist(next))return false;
    nextTry.current=0;setStatus(navigator.onLine?'Syncing…':'Offline');force.current();return true;
  }
  function select(next:LocalEvent){
    if(!lockRef.current||initial.error||ref.current?.outbox.length)return false;
    if(!persist(next))return false;
    nextTry.current=0;lastBeat.current=0;delay.current=1000;setSyncError('');setStatus(navigator.onLine?'Syncing…':'Offline');force.current();return true;
  }
  useEffect(()=>{
    if(blocked)return;let disposed=false;
    async function tick(){
      if(disposed||!lockRef.current||running.current||!ref.current)return;
      if(!navigator.onLine){setStatus('Offline');return;}
      if(Date.now()<nextTry.current)return;
      if(!ref.current.outbox.length&&Date.now()-lastBeat.current<15000)return;
      running.current=true;const code=ref.current.event.code;
      const current=()=>!disposed&&lockRef.current&&ref.current?.event.code===code;
      try{
        if(ref.current.outbox.length)setStatus('Syncing…');
        while(current()&&ref.current!.outbox.length){
          const l=ref.current!;const op=l.outbox[0];
          const response=await request(l.event,op.kind==='create'?'create':'change',op.kind==='create'?op.data:op);
          if(response.ok!==true)throw Error('Server did not acknowledge the operation');
          if(!current())return;
          // Acknowledge the same head operation only; new writes may have arrived during the request.
          const latest=ref.current!;if(latest.outbox[0]?.id!==op.id)throw Error('Local queue changed unexpectedly');
          if(!persist({...latest,outbox:latest.outbox.slice(1)}))throw Error('Could not persist acknowledgment');
        }
        if(!current())return;
        if(Date.now()-lastBeat.current>=15000){const beat=await request(ref.current!.event,'heartbeat');if(beat.ok!==true)throw Error('Heartbeat not acknowledged');if(!current())return;lastBeat.current=Date.now();}
        setStatus(ref.current!.outbox.length?'Syncing…':'Synced');setSyncError('');delay.current=1000;nextTry.current=0;
      }catch(e){if(current()){setStatus('Offline');setSyncError(errorText(e));nextTry.current=Date.now()+delay.current;delay.current=Math.min(30000,delay.current*2);}}
      finally{running.current=false;}
    }
    function wake(){nextTry.current=0;lastBeat.current=0;void tick();}
    function offline(){setStatus('Offline');}
    force.current=()=>{void tick();};
    const interval=setInterval(()=>void tick(),1000);
    window.addEventListener('online',wake);window.addEventListener('offline',offline);
    void tick();
    return()=>{disposed=true;force.current=()=>{};clearInterval(interval);window.removeEventListener('online',wake);window.removeEventListener('offline',offline);};
  },[blocked]);
  function fixSetupKey(setupKey:string){
    const l=ref.current;if(!lockRef.current||!l||!setupKey)return false;
    if(l.outbox[0]?.kind!=='create')return false;
    const first=l.outbox[0];if(!persist({...l,outbox:[{...first,data:{name:l.event.name,setupKey}},...l.outbox.slice(1)]}))return false;
    nextTry.current=0;force.current();return true;
  }
  return {local,blocked,status,fixSetupKey,error:storageError||lockError||syncError,canSwitch:!blocked&&!initial.error&&!local?.outbox.length,change,select,retry:()=>{nextTry.current=0;lastBeat.current=0;force.current();}};
}
