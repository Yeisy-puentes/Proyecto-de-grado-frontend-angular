import { newVault, unlockVault, type VaultIdentity } from './offline-crypto';
import { addVaultDescriptor, readVaultDescriptor } from './vault-store';
import { hasLegacyPending } from './legacy-enrollment';

export type VaultSession = { identity: VaultIdentity; key: CryptoKey };
let session: VaultSession | undefined;
let generation = 0;

export class VaultLocked extends Error {
  constructor() { super('Desbloquea la copia local con tu contraseña de Interfajas.'); }
}

export function lockVaultSession(): void {
  generation++;
  session = undefined;
}

export const currentVault = (owner: string) => session?.identity.owner===owner ? session:undefined;
export const vaultSessionStillOpen = (value: VaultSession) => session === value;

export async function protectedVault(owner: string): Promise<VaultSession|undefined> {
  if (typeof indexedDB === 'undefined') return;
  const active = currentVault(owner);
  if (active) return active;
  if (await readVaultDescriptor(owner)) {
    const reopened = currentVault(owner);
    if (reopened) return reopened;
    throw new VaultLocked();
  }
  return undefined;
}

// Call only after online password verification and enrollment on a trusted device.
// Existing descriptors are opened with the password, not replaced; reset needs a recovery path.
export async function openVaultSession(owner: string, password: string, enrolledDevice?: string) {
  lockVaultSession();
  const started = generation;
  if (!/^[1-9]\d{0,19}$/.test(owner)) throw new VaultLocked();
  const descriptor = await readVaultDescriptor(owner);
  if (generation!==started) throw new VaultLocked();
  if (descriptor) {
    if (enrolledDevice!==undefined && enrolledDevice!==descriptor.device) throw new VaultLocked();
    const identity = {owner,device:descriptor.device};
    const key = await unlockVault(identity,password,descriptor.wrapped);
    if (generation!==started) throw new VaultLocked();
    session = {identity,key};
    return;
  }
  if (!enrolledDevice || !/^[0-9a-f]{32}$/.test(enrolledDevice)) throw new VaultLocked();
  if(await hasLegacyPending(owner))throw new Error('Sincroniza los cambios de la versión anterior antes de habilitar el cifrado.');
  if (generation!==started) throw new VaultLocked();
  const identity = {owner,device:enrolledDevice};
  const {key,wrapped} = await newVault(identity,password);
  if (generation!==started) throw new VaultLocked();
  await addVaultDescriptor({...identity,wrapped});
  if (generation!==started) throw new VaultLocked();
  session = {identity,key};
}
