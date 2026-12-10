import type { OperationalCopy } from './operational-copy';
import { sameManifest } from './operational-refresh';
import { protectedVault, VaultLocked, vaultSessionStillOpen, type VaultSession } from './vault-session';
import { changeVaultRecords, readVaultRecord, type Address } from './vault-store';

type Saved={owner:string;scope:string;copy:OperationalCopy};
type Verification={owner:string;scope:string;checkedAt:number;manifest:OperationalCopy['manifest']};
const verificationKey=(owner:string)=>owner+':checked';
const secureCopy: Address = {store:'copy',record:'operational'};
const secureCheck: Address = {store:'copy',record:'verification'};
async function saveProtected<T>(vault: VaultSession, address: Address, row: T & {checkedAt:number}) {
  const entry = await readVaultRecord<{checkedAt:number}>(vault.key,vault.identity,address);
  if(!vaultSessionStillOpen(vault))throw new VaultLocked();
  if(entry && entry.value.checkedAt>row.checkedAt)return;
  await changeVaultRecords(vault.key,vault.identity,[{
    address,expected:entry?.version??null,value:row,
  }]);
}
let channel:BroadcastChannel|undefined;
function shared(){
  if(!channel&&typeof BroadcastChannel!=='undefined'){
    channel=new BroadcastChannel('interfajas-copy-state');
    channel.onmessage=()=>memo=undefined;
  }
  return channel;
}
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
export async function saveOperational(owner:string,scope:string,copy:OperationalCopy,checkedAt:number){
  const row={owner,scope,copy:{...copy,verifiedAt:checkedAt}};
  const vault=await protectedVault(owner);
  if(vault) {
    await saveProtected(vault,secureCopy,{...row,checkedAt});
    return;
  }
  await transact('readwrite',s=>{
    s.delete(verificationKey(owner));
    return s.put(row);
  });
  memo=row;
  shared()?.postMessage('copy');
}
export async function markOperationalVerified(owner:string,scope:string,copy:OperationalCopy,checkedAt:number){
  const row={owner:verificationKey(owner),scope,checkedAt,manifest:copy.manifest} satisfies Verification;
  const vault=await protectedVault(owner);
  if(vault) {
    await saveProtected(vault,secureCheck,row);
    return;
  }
  await transact('readwrite',s=>s.put(row));
  memo={owner,scope,copy:{...copy,verifiedAt:checkedAt}};
  shared()?.postMessage('copy');
}
export async function loadOperational(owner:string,scope:string):Promise<OperationalCopy|undefined>{
  const vault=await protectedVault(owner);
  if(vault){
    const [saved,checked]=await Promise.all([
      readVaultRecord<Saved>(vault.key,vault.identity,secureCopy),
      readVaultRecord<Verification>(vault.key,vault.identity,secureCheck),
    ]);
    if(!vaultSessionStillOpen(vault))throw new VaultLocked();
    const row=saved?.value,check=checked?.value;
    if(row?.owner!==owner || row.scope!==scope || row.copy?.version!==2)return;
    return check?.scope===scope && sameManifest(row.copy.manifest,check.manifest) ?
      {...row.copy,verifiedAt:Math.max(row.copy.verifiedAt??0,check.checkedAt)} : row.copy;
  }
  shared();
  if(memo?.owner===owner&&memo.scope===scope)return memo.copy;
  const [row,check]=await Promise.all([
    transact<Saved|undefined>('readonly',s=>s.get(owner)),
    transact<Verification|undefined>('readonly',s=>s.get(verificationKey(owner)))
  ]);
  if(row?.scope!==scope||row.copy?.version!==2)return;
  const copy=check?.scope===scope&&sameManifest(row.copy.manifest,check.manifest)
    ?{...row.copy,verifiedAt:Math.max(row.copy.verifiedAt??0,check.checkedAt)}:row.copy;
  memo={owner,scope,copy};
  return copy;
}
export async function purgeOperational(owner:string):Promise<void>{
  if(memo?.owner===owner)memo=undefined;
  await transact('readwrite',s=>{s.delete(verificationKey(owner));return s.delete(owner);});
  shared()?.postMessage('copy');
}
