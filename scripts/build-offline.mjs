// Cache only the public static output from this exact Angular build. Never cache API or SSR responses.
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root=new URL('../dist/fronted-interfajas/browser/',import.meta.url);
const names=await readdir(root);
const html=names.includes('index.csr.html')?'index.csr.html':'index.html';
const interesting=/\.(?:js|css|webmanifest|png|ico|woff2?|ttf|svg|jpg|webp)$/i;
async function assets(dir=''){
 const items=await readdir(new URL(dir,root),{withFileTypes:true});
 const paths=await Promise.all(items.map(e=>e.isDirectory()?assets(dir+e.name+'/'):
   e.name!=='offline-worker.js'&&interesting.test(e.name)?[dir+e.name]:[]));
 return paths.flat();
}
const files=[html,...await assets()];
const hash=createHash('sha256');
for(const path of files.sort())hash.update(await readFile(new URL(path,root)));
const key='interfajas-shell-'+hash.digest('hex').slice(0,16);
await writeFile(new URL('offline-worker.js',root),String.raw`
const KEY=${JSON.stringify(key)},SHELL=${JSON.stringify('/'+html)},FILES=${JSON.stringify(files.map(x=>'/'+x))};
const PUBLIC=new Set(FILES);
self.addEventListener('install', event=>event.waitUntil((async()=>{
  const cache=await caches.open(KEY);
  await cache.addAll(FILES.map(path=>new Request(path,{cache:'reload'})));
  await self.skipWaiting();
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
    const local=async()=>await (await caches.open(KEY)).match(SHELL) || Response.error();
    event.respondWith(fetch(req).then(r=>[502,503,504].includes(r.status)?local():r).catch(local));
  }else if(PUBLIC.has(url.pathname)||/^\/[^/]+-[A-Za-z0-9]{8}\.(?:js|css)$/.test(url.pathname)){
    event.respondWith((async()=>{
      const current=await (await caches.open(KEY)).match(url.pathname);
      if(current)return current;
      const old=(await caches.keys()).filter(n=>n.startsWith('interfajas-shell-')&&n!==KEY);
      for(const n of old.reverse()){const match=await (await caches.open(n)).match(url.pathname);if(match)return match;}
      return fetch(req);
    })());
  }
});
`);
