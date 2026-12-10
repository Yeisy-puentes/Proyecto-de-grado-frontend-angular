import { protectedVault, VaultLocked } from './vault-session';
import { readJournal, changeJournal } from './protected-journal';
import { loadProtectedSnapshot, loadProtectedSnapshots, writeProtectedSnapshot, type Snapshot } from './protected-snapshots';

export type Pending = {
  key: string; owner: string; path: string; title: string; created: string;
  body: Record<string, unknown>; method?: string; attempted?: boolean; issue?: string; label?: string; repairStatus?: string;
};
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
export const allPending = async(owner:string) => {
  const vault=await protectedVault(owner);
  if(vault)return (await readJournal(vault)).pending.sort((a,b)=>a.created.localeCompare(b.created));
  return run<Pending[]>('pending','readonly',(s,set)=>{
  const r=s.index('owner').getAll(owner); r.onsuccess=()=>set(r.result.sort((a,b)=>a.created.localeCompare(b.created)));
  });
};
export class QueuedClientConflict extends Error {}
const clientIdentity=(body:Pending['body'])=>[String(body['cedula']??'').trim(),String(body['correo']??'').trim().toLowerCase()];
const clientFields=(body:Pending['body'])=>JSON.stringify(['nombre_completo','cedula','correo','telefono','direccion'].map(k=>body[k]??null));
export type TipoNumero = 'arreglo'|'pedido';
export type NumeroReservado={numero:string;dispositivo:string;token:string};
type SolicitudNumeros={tipo:TipoNumero;dispositivo:string;operacion:string;cantidad:number};
export type ReservaLocal={key:string;owner:string;dispositivo:string;disponibles:NumeroReservado[];solicitud?:SolicitudNumeros};
const keyReserva=(owner:string,tipo:TipoNumero)=>owner+':numeros:'+tipo;
const nuevoId=()=>crypto.randomUUID().replaceAll('-','');
export const numerosDisponibles=async(owner:string,tipo:TipoNumero)=>{
  const vault=await protectedVault(owner);
  if(vault)return (await readJournal(vault)).reservations[tipo]?.disponibles.length??0;
  return run<number>('clientLinks','readonly',(s,set)=>{
    const q=s.get(keyReserva(owner,tipo));q.onsuccess=()=>set((q.result as ReservaLocal|undefined)?.disponibles.length??0);
  });
};
const valido=(n:NumeroReservado)=>typeof n?.numero==='string'&&/^[1-9]\d{0,19}$/.test(n.numero)&&/^[0-9a-f]{32}$/.test(n.token);
const esVenta=(path:string)=>/^\/ventas-productos\/clientes\/(?:[1-9]\d*|local-[0-9a-f]{32})$/.test(path);
export const tipoNumeracion=(path:string):TipoNumero|null=>path==='/arreglos'?'arreglo':esVenta(path)?'pedido':null;
export class SinNumerosReservados extends Error {}

export const solicitudNumeros=async(owner:string,tipo:TipoNumero,minimo:number,objetivo:number)=>{
  const vault=await protectedVault(owner);
  if(vault)return changeJournal<SolicitudNumeros|undefined>(vault,j=>{
    const current=j.reservations[tipo]??{key:keyReserva(owner,tipo),owner,dispositivo:vault.identity.device,disponibles:[]};
    if(current.solicitud)return {value:current.solicitud,changed:false};
    if(current.disponibles.length>=minimo)return {value:undefined,changed:false};
    const solicitud={tipo,dispositivo:current.dispositivo,operacion:nuevoId(),cantidad:Math.max(minimo,objetivo)-current.disponibles.length};
    j.reservations[tipo]={...current,solicitud};
    return {value:solicitud};
  });
  return run<SolicitudNumeros|undefined>('clientLinks','readwrite',(s,set)=>{
  const key=keyReserva(owner,tipo),q=s.get(key);
  q.onsuccess=()=>{
    const actual:ReservaLocal=q.result??{key,owner,dispositivo:nuevoId(),disponibles:[]};
    if(actual.solicitud){set(actual.solicitud);return;}
    if(actual.disponibles.length>=minimo){set(undefined);return;}
    const solicitud={tipo,dispositivo:actual.dispositivo,operacion:nuevoId(),cantidad:Math.max(minimo,objetivo)-actual.disponibles.length};
    s.put({...actual,solicitud});set(solicitud);
  };
  });
};
export const guardarNumeros=async(owner:string,pedido:SolicitudNumeros,reservas:NumeroReservado[])=>{
  const vault=await protectedVault(owner);
  if(!Array.isArray(reservas)||reservas.length!==pedido.cantidad||new Set(reservas.map(n=>n?.numero)).size!==reservas.length||
     reservas.some(n=>!valido(n)||n.dispositivo!==pedido.dispositivo))throw new Error('No se pudieron verificar los números reservados.');
  if(vault)return changeJournal(vault,j=>{
    const current=j.reservations[pedido.tipo];
    if(current?.solicitud?.operacion!==pedido.operacion)return {value:undefined,changed:false};
    j.reservations[pedido.tipo]={...current,solicitud:undefined,disponibles:[...current.disponibles,...reservas]};
    return {value:undefined};
  });
  return run<void>('clientLinks','readwrite',s=>{
    const q=s.get(keyReserva(owner,pedido.tipo));
    q.onsuccess=()=>{
      const actual=q.result as ReservaLocal|undefined;
      if(actual?.solicitud?.operacion!==pedido.operacion)return;
      s.put({...actual,solicitud:undefined,disponibles:[...actual.disponibles,...reservas]});
    };
  });
};
function original(body:Pending['body']){
  const {reserva_numero:_reserva,registrado_local:_fecha,...resto}=body;
  return JSON.stringify({...resto,...(Array.isArray(resto['lineas'])?{lineas:resto['lineas'].map(({reserva_numero:_r,...l})=>l)}:{})});
}
export const queueOperation=async(row:Pending,numerar=false)=>{
  const vault=await protectedVault(row.owner);
  const tipo=numerar?tipoNumeracion(row.path):null;
  if(vault)return changeJournal(vault,j=>{
    if(!row.key.startsWith(row.owner+':'))throw new VaultLocked();
    const prior=j.pending.find(p=>p.key===row.key);
    if(prior){
      if(prior.path!==row.path||original(prior.body)!==original(row.body))throw new Error('La operación ya existe con otros datos.');
      return {value:prior,changed:false};
    }
    if(row.path==='/clientes'){
      const [doc,correo]=clientIdentity(row.body);
      const duplicate=j.pending.find(p=>p.path==='/clientes'&&((doc&&clientIdentity(p.body)[0]===doc)||(correo&&clientIdentity(p.body)[1]===correo)));
      if(duplicate){
        if(clientFields(duplicate.body)!==clientFields(row.body))throw new QueuedClientConflict('Ya hay un cliente pendiente con esa cédula o correo. Revisa el registro antes de repetir.');
        return {value:duplicate,changed:false};
      }
    }
    if(j.pending.length>=250)throw new Error('La cola local está llena.');
    const lines=row.body['lineas'];
    const quantity=tipo==='arreglo'?1:Array.isArray(lines)?lines.length:0;
    let saved=row;
    if(tipo){
      const wallet=j.reservations[tipo];
      if(!wallet||quantity<1||quantity>30||wallet.disponibles.length<quantity)
        throw new SinNumerosReservados('No quedan números definitivos en este equipo. Conéctate para reponerlos antes de registrar.');
      const selected=wallet.disponibles.slice(0,quantity);
      const body=tipo==='arreglo'?{...row.body,reserva_numero:selected[0]}
        :{...row.body,lineas:(lines as Record<string,unknown>[]).map((line,i)=>({...line,reserva_numero:selected[i]}))};
      saved={...row,body};
      j.reservations[tipo]={...wallet,disponibles:wallet.disponibles.slice(quantity)};
    }
    j.pending.push(saved);
    return {value:saved};
  });
  return run<Pending|{clientConflict:true}|{sinNumeros:true}>(tipo?'clientLinks':'pending','readwrite',(store,set,tx)=>{
    const pending=tipo?tx.objectStore('pending'):store;
    const prior=pending.get(row.key);
    prior.onsuccess=()=>{
      if(prior.result){
        if(prior.result.path!==row.path||original(prior.result.body)!==original(row.body)){tx.abort();return;}
        set(prior.result);return;
      }
      if(row.path==='/clientes'){
        const list=pending.index('owner').getAll(row.owner);
        list.onsuccess=()=>{
          const rows=list.result as Pending[],[cedula,correo]=clientIdentity(row.body);
          const duplicate=rows.find(p=>p.path==='/clientes'&&((cedula&&clientIdentity(p.body)[0]===cedula)||(correo&&clientIdentity(p.body)[1]===correo)));
          if(duplicate){set(clientFields(duplicate.body)===clientFields(row.body)?duplicate:{clientConflict:true});return;}
          if(rows.length>=250){tx.abort();return;}
          pending.add(row);set(row);
        };
        return;
      }
      const count=pending.index('owner').count(row.owner);
      count.onsuccess=()=>{
        if(count.result>=250){tx.abort();return;}
        if(!tipo){pending.add(row);set(row);return;}
        const lineas=row.body['lineas'];
        const cantidad=tipo==='arreglo'?1:Array.isArray(lineas)?lineas.length:0;
        const q=store.get(keyReserva(row.owner,tipo));
        q.onsuccess=()=>{
          const wallet=q.result as ReservaLocal|undefined;
          if(!wallet||cantidad<1||cantidad>30||wallet.disponibles.length<cantidad){set({sinNumeros:true});return;}
          const elegidos=wallet.disponibles.slice(0,cantidad);
          const body=tipo==='arreglo'?{...row.body,reserva_numero:elegidos[0]}
            :{...row.body,lineas:(lineas as Record<string,unknown>[]).map((l,i)=>({...l,reserva_numero:elegidos[i]}))};
          const guardado={...row,body};
          store.put({...wallet,disponibles:wallet.disponibles.slice(cantidad)});
          pending.add(guardado);set(guardado);
        };
      };
    };
  }).then(result=>{
    if('clientConflict' in result)throw new QueuedClientConflict('Ya hay un cliente pendiente con esa cédula o correo. Revisa el registro antes de repetir.');
    if('sinNumeros' in result)throw new SinNumerosReservados('No quedan números definitivos en este equipo. Conéctate para reponerlos antes de registrar.');
    return result;
  });
};
export const markIssue=async(key:string,issue:string)=>{
  const vault=await protectedVault(key.split(':')[0]);
  if(vault)return changeJournal(vault,j=>{
    const row=j.pending.find(p=>p.key===key);
    if(!row)return {value:undefined,changed:false};
    row.issue=issue;
    return {value:undefined};
  });
  return run<void>('pending','readwrite',s=>{
  const q=s.get(key);q.onsuccess=()=>{if(q.result)s.put({...q.result,issue});};
});
};
export const completeOperation=async(key:string)=>{
  const vault=await protectedVault(key.split(':')[0]);
  if(vault)return changeJournal(vault,j=>{
    const i=j.pending.findIndex(p=>p.key===key);
    if(i<0)return {value:undefined,changed:false};
    j.pending.splice(i,1);
    return {value:undefined};
  });
  return run<void>('pending','readwrite',s=>{s.delete(key);});
};
export const cacheSnapshot=async(row:Snapshot)=>{
  const vault=await protectedVault(row.owner);
  if(vault)return writeProtectedSnapshot(vault,row);
  return run<void>('snapshots','readwrite',s=>{
    const q=s.index('owner').getAll(row.owner); q.onsuccess=()=>{
      const rows=(q.result as Snapshot[]).filter(x=>x.key!==row.key).sort((a,b)=>b.at-a.at);
      for(const x of rows.slice(79))s.delete(x.key);
      s.put(row);
    };
  });
};
export const getSnapshot=async(owner:string,key:string)=>{
  const vault=await protectedVault(owner);
  if(vault)return loadProtectedSnapshot(vault,key);
  return run<Snapshot|undefined>('snapshots','readonly',(s,set)=>{
    const q=s.get(key);q.onsuccess=()=>set(q.result?.owner===owner?q.result:undefined);
  });
};
export const clearSnapshots=(owner:string)=>run<void>('snapshots','readwrite',s=>{
  const c=s.index('owner').openKeyCursor(owner);
  c.onsuccess=()=>{const row=c.result;if(row){s.delete(row.primaryKey);row.continue();}};
});
export const getSnapshots=async(owner:string)=>{
  const vault=await protectedVault(owner);
  if(vault)return loadProtectedSnapshots(vault);
  return run<Snapshot[]>('snapshots','readonly',(s,set)=>{
    const q=s.index('owner').getAll(owner);q.onsuccess=()=>set(q.result);
  });
};

function finishProtected(vault:NonNullable<Awaited<ReturnType<typeof protectedVault>>>,row:Pending,id:number,key:string) {
  return changeJournal(vault,j=>{
    j.links[key]=id;
    j.pending=j.pending.filter(p=>p.key!==row.key);
    return {value:undefined};
  });
}

type ClientLink = { key:string; owner:string; id:number };
export const syncedClientId=async(owner:string,op:string)=>{
  const vault=await protectedVault(owner);
  if(vault)return (await readJournal(vault)).links[owner+':'+op];
  return run<number | undefined>('clientLinks','readonly',(s,set)=>{
  const q=s.get(owner+':'+op); q.onsuccess=()=>set((q.result as ClientLink | undefined)?.id);
});
};
export const completeClient=async(row:Pending,id:number)=>{
  const vault=await protectedVault(row.owner);
  if(vault)return finishProtected(vault,row,id,row.key);
  return run<void>('clientLinks','readwrite',(s,_set,tx)=>{
  s.put({key:row.key,owner:row.owner,id} satisfies ClientLink);
  tx.objectStore('pending').delete(row.key);
});
};
export const syncedRepairId=async(owner:string,op:string)=>{
  const vault=await protectedVault(owner);
  if(vault)return (await readJournal(vault)).links[owner+':arreglo:'+op];
  return run<number | undefined>('clientLinks','readonly',(s,set)=>{
  const q=s.get(owner+':arreglo:'+op);q.onsuccess=()=>set((q.result as ClientLink | undefined)?.id);
});
};
export const completeRepair=async(row:Pending,id:number)=>{
  const vault=await protectedVault(row.owner);
  if(vault)return finishProtected(vault,row,id,row.owner+':arreglo:'+row.body['operacion']);
  return run<void>('clientLinks','readwrite',(s,_set,tx)=>{
  s.put({key:row.owner+':arreglo:'+row.body['operacion'],owner:row.owner,id} satisfies ClientLink);
  tx.objectStore('pending').delete(row.key);
});
};
export const markClientUpload=async(key:string)=>{
  const vault=await protectedVault(key.split(':')[0]);
  if(vault)return changeJournal<Pending|undefined>(vault,j=>{
    const row=j.pending.find(p=>p.key===key);
    if(!row||row.path!=='/clientes'||row.issue)return {value:undefined,changed:false};
    if(row.attempted)return {value:row,changed:false};
    row.attempted=true;
    return {value:row};
  });
  return run<Pending | undefined>('pending','readwrite',(s,set)=>{
  const q=s.get(key); q.onsuccess=()=>{
    const row=q.result as Pending | undefined;
    if(!row||row.path!=='/clientes'||row.issue){set(undefined);return;}
    const attempted={...row,attempted:true};
    s.put(attempted);set(attempted);
  };
});
};
export const editUnsentClient=async(owner:string,op:string,fields:Record<string,unknown>)=>{
  const vault=await protectedVault(owner);
  if(vault)return changeJournal<Pending|string>(vault,j=>{
    const i=j.pending.findIndex(p=>p.key===owner+':'+op);
    const row=j.pending[i];
    if(!row||row.path!=='/clientes'||row.attempted||row.issue)
      return {value:'No se pudo editar: primero hay que confirmar el registro original.',changed:false};
    const updated={...row,body:{...row.body,...fields,operacion:op}};
    const [doc,email]=clientIdentity(updated.body);
    if(j.pending.some(p=>p.key!==row.key&&p.path==='/clientes'&&clientIdentity(p.body).some((v,index)=>v&&v===[doc,email][index])))
      return {value:'Ya existe otro cliente con esa cédula o correo.',changed:false};
    j.pending[i]=updated;
    return {value:updated};
  });
  return run<Pending | string>('pending','readwrite',(s,set)=>{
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
};
export const clearClientLinks = (owner:string)=>run<void>('clientLinks','readwrite',s=>{
  const c=s.index('owner').openKeyCursor(owner);
  c.onsuccess=()=>{const row=c.result;if(row){s.delete(row.primaryKey);row.continue();}};
});
