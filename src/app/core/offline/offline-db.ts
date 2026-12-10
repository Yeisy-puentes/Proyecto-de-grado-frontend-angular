export type Pending = {
  key: string; owner: string; path: string; title: string; created: string;
  body: Record<string, unknown>; method?: string; attempted?: boolean; issue?: string; label?: string; repairStatus?: string;
};
type Snapshot = { key: string; owner: string; at: number; body: unknown };
let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return db ??= new Promise<IDBDatabase>((resolve,reject) => {
    const req=indexedDB.open('interfajas-local-v1',2);
    req.onupgradeneeded=()=>{
      for(const name of ['pending','snapshots','clientLinks']) {
        if(req.result.objectStoreNames.contains(name))continue;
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
    const tx=conn.transaction(store==='clientLinks'&&mode==='readwrite'?[store,'pending']:store,mode,mode==='readwrite'?{durability:'strict'}:undefined);
    let value:T;
    tx.oncomplete=()=>resolve(value);
    tx.onabort=()=>reject(tx.error ?? new Error('No se pudo guardar en este equipo.'));
    try {fn(tx.objectStore(store),v=>value=v,tx);} catch(e){tx.abort();reject(e);}
  });
}
export const allPending = (owner:string) => run<Pending[]>('pending','readonly',(s,set)=>{
  const r=s.index('owner').getAll(owner); r.onsuccess=()=>set(r.result.sort((a,b)=>a.created.localeCompare(b.created)));
});
export class QueuedClientConflict extends Error {}
const clientIdentity=(body:Pending['body'])=>[String(body['cedula']??'').trim(),String(body['correo']??'').trim().toLowerCase()];
const clientFields=(body:Pending['body'])=>JSON.stringify(['nombre_completo','cedula','correo','telefono','direccion'].map(k=>body[k]??null));
export const queueOperation = (row:Pending) => run<Pending|{clientConflict:true}>('pending','readwrite',(s,set,tx)=>{
  const prior=s.get(row.key);
  prior.onsuccess=()=>{
    if (prior.result) {
      if (prior.result.path!==row.path || JSON.stringify(prior.result.body)!==JSON.stringify(row.body)) {tx.abort();return;}
      set(prior.result); return;
    }
    if(row.path==='/clientes'){
      const list=s.index('owner').getAll(row.owner);
      list.onsuccess=()=>{
        const rows=list.result as Pending[], [cedula,correo]=clientIdentity(row.body);
        const duplicate=rows.find(p=>p.path==='/clientes'&&((cedula&&clientIdentity(p.body)[0]===cedula)||(correo&&clientIdentity(p.body)[1]===correo)));
        if(duplicate){set(clientFields(duplicate.body)===clientFields(row.body)?duplicate:{clientConflict:true});return;}
        if(rows.length>=250){tx.abort();return;}
        s.add(row);set(row);
      };
      return;
    }
    const count=s.index('owner').count(row.owner);
    count.onsuccess=()=>{if(count.result>=250){tx.abort();return;}s.add(row);set(row);};
  };
}).then(result=>{
  if('clientConflict' in result)throw new QueuedClientConflict('Ya hay un cliente pendiente con esa cédula o correo. Revisa el registro antes de repetir.');
  return result;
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

type ClientLink = { key:string; owner:string; id:number };
export const syncedClientId = (owner:string,op:string) => run<number | undefined>('clientLinks','readonly',(s,set)=>{
  const q=s.get(owner+':'+op); q.onsuccess=()=>set((q.result as ClientLink | undefined)?.id);
});
export const completeClient = (row:Pending,id:number)=>run<void>('clientLinks','readwrite',(s,_set,tx)=>{
  s.put({key:row.key,owner:row.owner,id} satisfies ClientLink);
  tx.objectStore('pending').delete(row.key);
});
export const markClientUpload = (key:string)=>run<Pending | undefined>('pending','readwrite',(s,set)=>{
  const q=s.get(key); q.onsuccess=()=>{
    const row=q.result as Pending | undefined;
    if(!row||row.path!=='/clientes'||row.issue){set(undefined);return;}
    const attempted={...row,attempted:true};
    s.put(attempted);set(attempted);
  };
});
export const editUnsentClient = (owner:string,op:string,fields:Record<string,unknown>)=>run<Pending | string>('pending','readwrite',(s,set)=>{
  const q=s.get(owner+':'+op);
  q.onsuccess=()=>{
    const row=q.result as Pending | undefined;
    if(!row||row.path!=='/clientes'||row.attempted||row.issue){
      set('No se pudo editar: primero hay que confirmar el registro original.');return;
    }
    const updated={...row,body:{...row.body,...fields,operacion:op}};
    const scan=s.index('owner').getAll(owner);
    scan.onsuccess=()=>{
      const [doc,email]=clientIdentity(updated.body);
      const duplicate=(scan.result as Pending[]).some(p=>p.key!==row.key&&p.path==='/clientes'&&clientIdentity(p.body).some((v,i)=>v&&v===[doc,email][i]));
      if(duplicate){set('Ya existe otro cliente con esa cédula o correo.');return;}
      s.put(updated);set(updated);
    };
  };
});
export const clearClientLinks = (owner:string)=>run<void>('clientLinks','readwrite',s=>{
  const c=s.index('owner').openKeyCursor(owner);
  c.onsuccess=()=>{const row=c.result;if(row){s.delete(row.primaryKey);row.continue();}};
});
