import type { OperationalCopy } from './operational-copy';

type Saved={owner:string;scope:string;copy:OperationalCopy};
let opening:Promise<IDBDatabase>|undefined;
let memo:Saved|undefined;
function open():Promise<IDBDatabase>{
  return opening??=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('interfajas-copia-operativa-v1',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('copies',{keyPath:'owner'});
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>{db.close();opening=undefined;memo=undefined;};
      resolve(db);
    };
  }).catch(e=>{opening=undefined;throw e;});
}
async function transact<T>(mode:IDBTransactionMode, fn:(s:IDBObjectStore)=>IDBRequest):Promise<T>{
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('copies',mode,mode==='readwrite'?{durability:'strict'}:undefined);
    tx.onabort=()=>reject(tx.error??new Error('No se pudo guardar la copia local.'));
    const request=fn(tx.objectStore('copies'));
    tx.oncomplete=()=>resolve(request.result as T);
  });
}
export function permissionFingerprint(user:{nombre_rol:string;permisos?:string[]|null}):string{
  return JSON.stringify([user.nombre_rol,[...(user.permisos??[])].sort()]);
}
export async function saveOperational(owner:string,scope:string,copy:OperationalCopy){
  const row={owner,scope,copy};
  await transact('readwrite',s=>s.put(row));
  memo=row;
}
export async function loadOperational(owner:string,scope:string):Promise<OperationalCopy|undefined>{
  const row=memo?.owner===owner?memo:await transact<Saved|undefined>('readonly',s=>s.get(owner));
  if(row?.scope!==scope||row.copy?.version!==2)return;
  memo=row;
  return row.copy;
}
export async function purgeOperational(owner:string):Promise<void>{
  if(memo?.owner===owner)memo=undefined;
  await transact('readwrite',s=>s.delete(owner));
}
