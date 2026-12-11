import type { Pending, TipoNumero, ReservaLocal } from './offline-db';
import { changeVaultRecords, readVaultRecord, VaultWriteConflict, type Address, type OutboxMutation } from './vault-store';
import { VaultLocked, vaultSessionStillOpen, type VaultSession } from './vault-session';

import { delegableOperation, queueSealer } from './device-credentials';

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
const candidates = (pending:Pending[]) => new Map(pending.flatMap(row=>{
  const op=delegableOperation(row);
  return op?[[row.key,{...op, canonical:JSON.stringify(op.payload)}] as const]:[];
}));

// Mirroring changes only, not existing rows: an old queue must not be resent
// under a new key without reconciling it with its original owner.
async function mirror(vault:VaultSession,before:ReturnType<typeof candidates>,after:ReturnType<typeof candidates>) {
  const result:OutboxMutation[]=[];
  for(const id of before.keys()) if(!after.has(id))result.push({id});
  const changed=[...after].filter(([id,record])=>before.get(id)?.canonical!==record.canonical);
  const seal=changed.length?await queueSealer(vault):undefined;
  for(const [id,row] of changed){
    const envelope=await seal?.(row.operation,row.payload);
    if(envelope || before.has(id))result.push({id,envelope});
  }
  return result;
}

export async function changeJournal<T>(vault:VaultSession, mutate:(value:Journal)=>{value:T;changed?:boolean}):Promise<T> {
  for(let attempt=0;attempt<8;attempt++){
    const stored=await readVaultRecord<Journal>(vault.key,vault.identity,address);
    if(!vaultSessionStillOpen(vault))throw new VaultLocked();
    const journal=stored?.value??empty();
    const before=candidates(journal.pending);
    const {value,changed=true}=mutate(journal);
    if(!changed)return value;
    try {
      const after=candidates(journal.pending);
      const box=await mirror(vault,before,after);
      const keys:string[]=[];
      // Only publish an independent prefix. Never skip a legacy or dependent operation.
      const byId=new Map(box.map(entry=>[entry.id,entry]));
      for(const row of [...journal.pending].sort((a,b)=>a.created.localeCompare(b.created))){
        if(row.issue||!after.has(row.key)||byId.has(row.key)&&!byId.get(row.key)?.envelope)break;
        keys.push(row.key);
      }
      await changeVaultRecords(vault.key,vault.identity,[{address,expected:stored?.version??null,value:journal}],
        box,()=>vaultSessionStillOpen(vault),{owner:vault.identity.owner,keys});
      return value;
    }catch(error) {
      if(!(error instanceof VaultWriteConflict)||attempt===7)throw error;
    }
  }
  throw new VaultWriteConflict();
}
