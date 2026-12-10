// When upgrading a device, never hide outstanding work by creating a new empty vault.
// Keep this check independent of the encrypted store; it must not initialize legacy storage.
export async function hasLegacyPending(owner:string):Promise<boolean> {
  return new Promise((resolve,reject)=>{
    let missing=false;
    const request=indexedDB.open('interfajas-local-v1');
    request.onupgradeneeded=()=>{
      missing=true;
      request.transaction?.abort();
    };
    request.onerror=()=>missing?resolve(false):reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains('pending')){
        db.close();resolve(false);return;
      }
      const tx=db.transaction('pending','readonly');
      const count=tx.objectStore('pending').index('owner').count(owner);
      tx.oncomplete=()=>{db.close();resolve(count.result>0);};
      tx.onabort=()=>{db.close();reject(tx.error??new Error('No se pudo verificar la cola anterior.'));};
    };
  });
}
