import type { Pending, TipoNumero, ReservaLocal } from './offline-db';
import { changeVaultRecords, readVaultRecord, VaultWriteConflict, type Address } from './vault-store';
import { VaultLocked, vaultSessionStillOpen, type VaultSession } from './vault-session';

const address:Address={store:'pending',record:'journal'};
export type Journal={pending:Pending[];reservations:Partial<Record<TipoNumero,ReservaLocal>>;links:Record<string,number>};
const empty=():Journal=>({pending:[],reservations:{},links:{}});
export async function readJournal(vault:VaultSession) {
  const current=await readVaultRecord<Journal>(vault.key,vault.identity,address);
  if(!vaultSessionStillOpen(vault))throw new VaultLocked();
  return current?.value??empty();
}

// Every write, including number consumption and its queue row, shares one committed revision.
// Retrying recomputes the mutation using the new revision; no IDB transaction waits for crypto.
export async function changeJournal<T>(vault:VaultSession, mutate:(value:Journal)=>{value:T;changed?:boolean}):Promise<T> {
  for(let attempt=0;attempt<8;attempt++){
    const stored=await readVaultRecord<Journal>(vault.key,vault.identity,address);
    if(!vaultSessionStillOpen(vault))throw new VaultLocked();
    const journal=stored?.value??empty();
    const {value,changed=true}=mutate(journal);
    if(!changed)return value;
    try {
      await changeVaultRecords(vault.key,vault.identity,[{address,expected:stored?.version??null,value:journal}]);
      return value;
    }catch(error) {
      if(!(error instanceof VaultWriteConflict)||attempt===7)throw error;
    }
  }
  throw new VaultWriteConflict();
}
