import { changeVaultRecords, readVaultRecord, type Address, type Mutation, VaultWriteConflict } from './vault-store';
import { VaultLocked, vaultSessionStillOpen, type VaultSession } from './vault-session';

export type Snapshot = { key: string; owner: string; at: number; body: unknown };
type Entry = { key: string; at: number };
const MAX_SNAPSHOTS=80;
const indexAddress: Address = {store:'snapshot',record:'index'};
const address = (key:string):Address => ({store:'snapshot',record:'response:'+key});

export async function writeProtectedSnapshot(vault:VaultSession, row:Snapshot) {
  const {key,identity}=vault;
  if(row.owner!==identity.owner)throw new VaultLocked();
  for(let attempt=0;attempt<8;attempt++){
    if(!vaultSessionStillOpen(vault))throw new VaultLocked();
    const index=await readVaultRecord<Entry[]>(key,identity,indexAddress);
    const existing=await readVaultRecord<Snapshot>(key,identity,address(row.key));
    if(existing && existing.value.at>row.at)return;
    const ordered=[{key:row.key,at:row.at},...(index?.value??[]).filter(entry=>entry.key!==row.key)]
      .sort((a,b)=>b.at-a.at);
    const kept=ordered.slice(0,MAX_SNAPSHOTS);
    if(!kept.some(entry=>entry.key===row.key))return;
    const mutations:Mutation[]=[
      {address:indexAddress,expected:index?.version??null,value:kept},
      {address:address(row.key),expected:existing?.version??null,value:row},
    ];
    for(const entry of ordered.slice(MAX_SNAPSHOTS)){
      const removed=await readVaultRecord<Snapshot>(key,identity,address(entry.key));
      if(removed)mutations.push({address:address(entry.key),expected:removed.version,remove:true});
    }
    if(!vaultSessionStillOpen(vault))throw new VaultLocked();
    try{
      await changeVaultRecords(key,identity,mutations);
      return;
    }catch(error){
      if(!(error instanceof VaultWriteConflict)||attempt===7)throw error;
    }
  }
}

export async function loadProtectedSnapshot(vault:VaultSession, record:string) {
  const row=await readVaultRecord<Snapshot>(vault.key,vault.identity,address(record));
  if(!vaultSessionStillOpen(vault))throw new VaultLocked();
  return row?.value;
}

export async function loadProtectedSnapshots(vault:VaultSession) {
  const index=await readVaultRecord<Entry[]>(vault.key,vault.identity,indexAddress);
  if(!vaultSessionStillOpen(vault))throw new VaultLocked();
  const rows=await Promise.all((index?.value??[]).map(entry=>loadProtectedSnapshot(vault,entry.key)));
  return rows.filter((row):row is Snapshot=>!!row);
}
