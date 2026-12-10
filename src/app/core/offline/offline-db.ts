export type Pending = {
  key: string; owner: string; path: string; title: string; created: string;
  body: Record<string, unknown>; issue?: string; label?: string;
};
type Snapshot = { key: string; owner: string; at: number; body: unknown };
let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return db ??= new Promise<IDBDatabase>((resolve,reject) => {
    const req=indexedDB.open('interfajas-local-v1',1);
    req.onupgradeneeded=()=>{
      for(const name of ['pending','snapshots']) {
        req.result.createObjectStore(name,{keyPath:'key'}).createIndex('owner','owner');
      }
    };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  }).catch(e=>{db=undefined;throw e;});
}
async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore, set: (v:T)=>void, tx: IDBTransaction)=>void): Promise<T> {
  const conn=await open();
  return new Promise((resolve,reject)=>{
    const tx=conn.transaction(store,mode,mode==='readwrite'?{durability:'strict'}:undefined);
    let value:T;
    tx.oncomplete=()=>resolve(value);
    tx.onabort=()=>reject(tx.error ?? new Error('No se pudo guardar en este equipo.'));
    try {fn(tx.objectStore(store),v=>value=v,tx);} catch(e){tx.abort();reject(e);}
  });
}
export const allPending = (owner:string) => run<Pending[]>('pending','readonly',(s,set)=>{
  const r=s.index('owner').getAll(owner); r.onsuccess=()=>set(r.result.sort((a,b)=>a.created.localeCompare(b.created)));
});
export const queueOperation = (row:Pending) => run<Pending>('pending','readwrite',(s,set,tx)=>{
  const prior=s.get(row.key);
  prior.onsuccess=()=>{
    if (prior.result) {
      if (prior.result.path!==row.path || JSON.stringify(prior.result.body)!==JSON.stringify(row.body)) {tx.abort();return;}
      set(prior.result); return;
    }
    const count=s.index('owner').count(row.owner);
    count.onsuccess=()=>{if(count.result>=250){tx.abort();return;}s.add(row);set(row);};
  };
});
export const markIssue = (key:string,issue:string) => run<void>('pending','readwrite',s=>{
  const q=s.get(key);q.onsuccess=()=>{if(q.result)s.put({...q.result,issue});};
});
export const completeOperation = (key:string) => run<void>('pending','readwrite',s=>{s.delete(key);});
export const cacheSnapshot=(row:Snapshot)=>run<void>('snapshots','readwrite',s=>{
  const q=s.index('owner').getAll(row.owner); q.onsuccess=()=>{
    const rows=(q.result as Snapshot[]).filter(x=>x.key!==row.key).sort((a,b)=>b.at-a.at);
    for(const x of rows.slice(79))s.delete(x.key);
    s.put(row);
  };
});
export const getSnapshot=(key:string)=>run<Snapshot|undefined>('snapshots','readonly',(s,set)=>{
  const q=s.get(key);q.onsuccess=()=>set(q.result);
});
export const clearSnapshots=(owner:string)=>run<void>('snapshots','readwrite',s=>{
  const c=s.index('owner').openKeyCursor(owner);
  c.onsuccess=()=>{const row=c.result;if(row){s.delete(row.primaryKey);row.continue();}};
});
export const getSnapshots=(owner:string)=>run<Snapshot[]>('snapshots','readonly',(s,set)=>{
  const q=s.index('owner').getAll(owner);q.onsuccess=()=>set(q.result);
});
