import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
const files=[];
function walk(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){const p=join(dir,entry.name);if(entry.isDirectory())walk(p);else if(!['sw.js','_headers','_redirects'].includes(entry.name)&&!entry.name.endsWith('.map'))files.push(p);}}
walk('dist');files.sort();if(!files.includes(join('dist','index.html')))throw Error('Missing production index.html');
const hash=createHash('sha256');for(const p of files)hash.update(p).update(readFileSync(p));const version='cheer-cloud-'+hash.digest('hex').slice(0,16);
const paths=files.map(p=>'/'+relative('dist',p).replaceAll('\\','/'));
const source=`const CACHE=${JSON.stringify(version)};\nconst FILES=${JSON.stringify(paths)};\nself.addEventListener('install',e=>e.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(FILES.map(p=>new Request(p,{cache:'reload'})));await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{await self.clients.claim();for(const key of await caches.keys())if(key.startsWith('cheer-cloud-')&&key!==CACHE)await caches.delete(key);})()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/'))return;if(e.request.mode==='navigate'){e.respondWith((async()=>{try{const r=await fetch(e.request,{signal:AbortSignal.timeout(2500)});if(r.ok)return r;}catch{}return (await caches.open(CACHE)).match('/index.html');})());return;}if(FILES.includes(u.pathname))e.respondWith((async()=>{const cache=await caches.open(CACHE);return (await cache.match(u.pathname))||fetch(e.request);})());});\n`;
writeFileSync('dist/sw.js',source);
// Only static assets use this file; API responses independently set no-store.
writeFileSync('dist/_headers','/sw.js\n  Cache-Control: no-cache\n/index.html\n  Cache-Control: no-cache\n/*\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n');
console.log('PWA cached assets:',paths.length,version);
