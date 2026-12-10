// Cache only the public static output from this exact Angular build. Never cache API or SSR responses.
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root=new URL('../dist/fronted-interfajas/browser/',import.meta.url);
const names=await readdir(root);
const html=names.includes('index.csr.html')?'index.csr.html':'index.html';
const files=[html,...names.filter(n=>/\.(js|css|webmanifest|png|ico|woff2)$/.test(n)&&n!=='offline-worker.js'),
  ...await readdir(new URL('media/',root)).then(ns=>ns.filter(n=>/\.(woff2?|ttf|png|svg)$/.test(n)).map(n=>'media/'+n)).catch(()=>[])];
const hash=createHash('sha256');
for(const path of files.sort())hash.update(await readFile(new URL(path,root)));
const key='interfajas-shell-'+hash.digest('hex').slice(0,16);
await writeFile(new URL('offline-worker.js',root),`
const KEY=${JSON.stringify(key)},SHELL=${JSON.stringify('/'+html)},FILES=${JSON.stringify(files.map(x=>'/'+x))};
const PUBLIC=new Set(FILES);
self.addEventListener('install', event=>event.waitUntil((async()=>{
  const cache=await caches.open(KEY);
  await cache.addAll(FILES.map(path=>new Request(path,{cache:'reload'})));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const old=(await caches.keys()).filter(n=>n.startsWith('interfajas-shell-')&&n!==KEY);
  await Promise.all(old.slice(0,-1).map(n=>caches.delete(n)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin||url.pathname==='/api'||url.pathname.startsWith('/api/'))return;
  if(req.mode==='navigate'){
    event.respondWith(fetch(req).catch(async()=>await (await caches.open(KEY)).match(SHELL) || Response.error()));
  }else if(PUBLIC.has(url.pathname)){
    event.respondWith((async()=>await (await caches.open(KEY)).match(url.pathname) || fetch(req))());
  }
});
`);
