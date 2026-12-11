import { openRecord, sealRecord, type Sealed, type VaultIdentity, type WrappedVault, type Envelope } from './offline-crypto';

type Store = 'copy' | 'snapshot' | 'pending' | 'reservation' | 'link' | 'device';
export type Address = { store: Store; record: string };
type Stored = { id: string; version: string; sealed: Sealed };
export type VaultRevision<T> = { version: string; value: T };
export type Mutation = { address: Address; expected: string | null; value: unknown } |
  { address: Address; expected: string; remove: true };

const DB_NAME = 'interfajas-local-vault-v1';
const STORE_NAME = 'sealed-records';
const DESCRIPTORS = 'vault-descriptors';
const INSTALLATIONS = 'trusted-installations';
const OUTBOX = 'sealed-outbox';
export type OutboxMutation = { id:string; envelope?:Envelope };
export type OutboxOrder = { owner:string; keys:string[] };
export type VaultDescriptor = { owner: string; device: string; wrapped: WrappedVault };

export class VaultWriteConflict extends Error {
  constructor() {
    super('La copia local cambió en otra pestaña. Vuelve a cargar los registros antes de guardar.');
  }
}

let opening: Promise<IDBDatabase> | undefined;
function connect(): Promise<IDBDatabase> {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 4);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME,{keyPath:'id'});
      if (!db.objectStoreNames.contains(OUTBOX)) db.createObjectStore(OUTBOX);
      if (!db.objectStoreNames.contains(INSTALLATIONS)) db.createObjectStore(INSTALLATIONS);
      if (!db.objectStoreNames.contains(DESCRIPTORS)) db.createObjectStore(DESCRIPTORS,{keyPath:'owner'});
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); opening = undefined; };
      resolve(db);
    };
  }).catch(error => { opening = undefined; throw error; });
}

// Keys used for queries are opaque hashes, never URLs or customer details in clear text.
async function storageId(identity: VaultIdentity, address: Address) {
  const bytes = new TextEncoder().encode(JSON.stringify([
    'interfajas-vault-address', 1, identity.owner, identity.device, address.store, address.record,
  ]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    b => b.toString(16).padStart(2,'0')).join('');
}

async function readStored(id: string): Promise<Stored|undefined> {
  const db = await connect();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME,'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    tx.oncomplete = () => resolve(req.result as Stored|undefined);
    tx.onabort = () => reject(tx.error ?? new Error('No se pudo leer la copia cifrada.'));
  });
}

// The authenticated revision is part of the AEAD binding, not a plaintext trust decision.
const recordBinding = (address: Address, version: string) => JSON.stringify([address.record,version]);

export async function readVaultRecord<T>(key: CryptoKey, identity: VaultIdentity, address: Address):
Promise<VaultRevision<T>|undefined> {
  const record = await readStored(await storageId(identity, address));
  if (!record) return;
  const clear = await openRecord(key,identity,address.store,recordBinding(address,record.version),record.sealed);
  return {version:record.version,value:clear as T};
}

/**
 * All encryption happens before the IndexedDB transaction starts. The caller computes
 * changes from earlier revisions and retries the business operation on a conflict.
 * A reservation edit and its pending operation can commit together or not at all.
 */
export async function changeVaultRecords(key: CryptoKey, identity: VaultIdentity, mutations: readonly Mutation[],
  outbox: readonly OutboxMutation[] = [], stillOpen: () => boolean = () => true, order?:OutboxOrder) {
  if (new Set(outbox.map(x=>x.id)).size!==outbox.length || outbox.length>250) throw new Error('Lote de reenvío inválido.');
  if (mutations.length === 0 || mutations.length > 64) throw new Error('Lote local inválido.');
  const candidates = await Promise.all(mutations.map(async mutation => {
    const id = await storageId(identity,mutation.address);
    if ('remove' in mutation) return {id,expected:mutation.expected};
    const version = crypto.randomUUID();
    const sealed = await sealRecord(key,identity,mutation.address.store,recordBinding(mutation.address,version),mutation.value);
    return {id,expected:mutation.expected,row:{id,version,sealed}};
  }));
  if (new Set(candidates.map(c => c.id)).size !== candidates.length) throw new Error('Registro local duplicado.');
  const db = await connect();
  await new Promise<void>((resolve,reject) => {
    if (!stillOpen()) return reject(new Error('La copia cifrada se bloqueó.'));
    const tx = db.transaction((outbox.length||order)?[STORE_NAME,OUTBOX]:STORE_NAME,'readwrite',{durability:'strict'});
    const store = tx.objectStore(STORE_NAME);
    let conflict = false;
    let checked = 0;
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(conflict ? new VaultWriteConflict() :
      tx.error ?? new Error('No se pudo guardar el lote cifrado.'));
    for (const candidate of candidates) {
      const request = store.get(candidate.id);
      request.onsuccess = () => {
        if (!stillOpen()) {tx.abort();return;}
        const existing = request.result as Stored|undefined;
        if ((existing?.version ?? null) !== candidate.expected) {
          conflict = true;
          tx.abort();
          return;
        }
        if (++checked !== candidates.length) return;
        for (const row of outbox) {
          const box = tx.objectStore(OUTBOX);
          if (row.envelope) box.put(row.envelope,row.id);
          else box.delete(row.id);
        }
        if (order) tx.objectStore(OUTBOX).put(order,'order:'+order.owner);
        for (const change of candidates) {
          if (change.row) store.put(change.row);
          else store.delete(change.id);
        }
      };
    }
  });
}

async function descriptorTransaction<T>(mode: IDBTransactionMode, request: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await connect();
  return new Promise<T>((resolve,reject) => {
    const tx = db.transaction(DESCRIPTORS, mode, mode==='readwrite' ? {durability:'strict'} : undefined);
    const r = request(tx.objectStore(DESCRIPTORS));
    tx.oncomplete = () => resolve(r.result);
    tx.onabort = () => reject(tx.error ?? new Error('No se pudo acceder a la configuración cifrada.'));
  });
}

export const readVaultDescriptor = (owner: string) =>
  descriptorTransaction<VaultDescriptor|undefined>('readonly', s => s.get(owner));

// add, never put: a racing enrollment must not overwrite the key protecting existing work.
export const addVaultDescriptor = (descriptor: VaultDescriptor) =>
  descriptorTransaction('readwrite', s => s.add(descriptor));

export type BrowserInstallation = { id: string; publicPem: string; key: CryptoKey };
export async function browserInstallation(candidate: BrowserInstallation): Promise<BrowserInstallation> {
  const db = await connect();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(INSTALLATIONS, 'readwrite', {durability:'strict'});
    const store = tx.objectStore(INSTALLATIONS);
    const current = store.get('current');
    let selected: BrowserInstallation;
    current.onsuccess = () => {
      selected = current.result ?? candidate;
      if (!current.result) store.add(candidate,'current');
    };
    tx.oncomplete = () => resolve(selected);
    tx.onabort = () => reject(tx.error ?? new Error('No se pudo guardar la identidad del equipo.'));
  });
}

export async function readDelegatedHeads(device:string, sender:string):Promise<Envelope[]> {
  const db=await connect();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(OUTBOX,'readonly'), store=tx.objectStore(OUTBOX);
    const scan=store.openCursor(IDBKeyRange.bound('order:', 'order:\uffff'));
    const heads:Envelope[]=[];
    scan.onsuccess=()=>{
      const cursor=scan.result;
      if(!cursor)return;
      const order=cursor.value as OutboxOrder;
      if(order.owner!==sender){
        const search=(index:number)=>{
          const id=order.keys[index];
          if(!id)return;
          const envelope=store.get(id);
          envelope.onsuccess=()=>{
            const row=envelope.result as Envelope|{confirmed:true}|undefined;
            if(!row)return; // Do not skip a pending row just because it lacks an envelope.
            if('confirmed' in row)search(index+1);
            else if(row.device===device&&row.owner===order.owner)heads.push(row);
          };
        };
        search(0);
      }
      cursor.continue();
    };
    tx.oncomplete=()=>resolve(heads);
    tx.onabort=()=>reject(tx.error);
  });
}

export async function acknowledgeDelegated(envelope:Envelope) {
  const db=await connect();
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(OUTBOX,'readwrite',{durability:'strict'}), store=tx.objectStore(OUTBOX);
    const id=envelope.owner+':'+envelope.operation, check=store.get(id);
    check.onsuccess=()=>{if(check.result?.signature===envelope.signature)store.put({confirmed:true},id);};
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
  });
}
