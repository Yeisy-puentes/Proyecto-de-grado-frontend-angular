import { base64url, type Envelope } from './offline-crypto';
import { browserInstallation, changeVaultRecords, readVaultRecord, VaultWriteConflict, type Address } from './vault-store';
import { VaultLocked, vaultSessionStillOpen, type VaultSession } from './vault-session';

const algorithm = { name:'ECDSA', namedCurve:'P-256' };
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const signerAddress: Address = {store:'device', record:'account-signer'};
type StoredSigner = { device:string; publicPem:string; privateJwk:JsonWebKey };
export type DeviceChallenge = { device:string; uploader:string; owner:string; operation:string; nonce:string; issuedAt:number };

async function publicPem(key: CryptoKey) {
  const bytes = new Uint8Array(await crypto.subtle.exportKey('spki',key));
  const lines = btoa(String.fromCharCode(...bytes)).match(/.{1,64}/g)!;
  return '-----BEGIN PUBLIC KEY-----\n'+lines.join('\n')+'\n-----END PUBLIC KEY-----\n';
}

const signed = async (key: CryptoKey, value: unknown) => base64url(await crypto.subtle.sign(
  {name:'ECDSA',hash:'SHA-256'},key,encode(value),
));

async function accountSigner(vault: VaultSession, device: string): Promise<StoredSigner> {
  const select = async () => {
    const saved = await readVaultRecord<StoredSigner>(vault.key,vault.identity,signerAddress);
    if (!vaultSessionStillOpen(vault)) throw new VaultLocked();
    if (saved && saved.value.device !== device) throw new Error('La identidad de este navegador cambió.');
    return saved?.value;
  };
  const current = await select();
  if (current) return current;
  const keys = await crypto.subtle.generateKey(algorithm,true,['sign','verify']);
  const value = {device,publicPem:await publicPem(keys.publicKey),
    privateJwk:await crypto.subtle.exportKey('jwk',keys.privateKey)};
  if (!vaultSessionStillOpen(vault)) throw new VaultLocked();
  try {
    // Persist before contacting the server; a lost response must be retried with the same key.
    await changeVaultRecords(vault.key,vault.identity,[{address:signerAddress,expected:null,value}]);
    return value;
  } catch (error) {
    if (!(error instanceof VaultWriteConflict)) throw error;
    const winner = await select();
    if (!winner) throw error;
    return winner;
  }
}

export async function prepareDeviceRegistration(vault: VaultSession) {
  if (!vaultSessionStillOpen(vault)) throw new VaultLocked();
  const pair = await crypto.subtle.generateKey(algorithm,false,['sign','verify']);
  const browser = await browserInstallation({
    id:crypto.randomUUID().replaceAll('-',''),publicPem:await publicPem(pair.publicKey),key:pair.privateKey,
  });
  const account = await accountSigner(vault,browser.id);
  const issuedAt = Math.floor(Date.now()/1000);
  const proof = await signed(browser.key,enrollmentTranscript(
    browser.id,vault.identity.owner,issuedAt,browser.publicPem,account.publicPem,
  ));
  if (!vaultSessionStillOpen(vault)) throw new VaultLocked();
  return {device:browser.id, signing:account.publicPem, installation:browser.publicPem, issuedAt, proof};
}

export function enrollmentTranscript(device:string,owner:string,issuedAt:number,installation:string,signing:string) {
  return ['interfajas-device-enrollment',1,device,owner,issuedAt,installation,signing] as const;
}

export async function signDeviceChallenge(vault: VaultSession, challenge: DeviceChallenge, envelope: Envelope) {
  if (!vaultSessionStillOpen(vault)) throw new VaultLocked();
  const stored = await readVaultRecord<StoredSigner>(vault.key,vault.identity,signerAddress);
  if (!stored || challenge.uploader!==vault.identity.owner || challenge.device!==stored.value.device ||
      challenge.device!==envelope.device || challenge.owner!==envelope.owner || challenge.operation!==envelope.operation) {
    throw new Error('El desafío no corresponde a este equipo u operación.');
  }
  const key = await crypto.subtle.importKey('jwk',stored.value.privateJwk,algorithm,false,['sign']);
  const message = await challengeTranscript(challenge,envelope);
  if (!vaultSessionStillOpen(vault)) throw new VaultLocked();
  return signed(key,message);
}

export async function challengeTranscript(challenge: DeviceChallenge, envelope: Envelope) {
  const bytes = await crypto.subtle.digest('SHA-256',encode(
    [envelope.v,envelope.owner,envelope.device,envelope.operation,envelope.keyId,
      envelope.wrapped,envelope.iv,envelope.data,envelope.signature],
  ));
  const digest = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
  return ['interfajas-device-proof',1,challenge.nonce,challenge.issuedAt,challenge.device,
    challenge.uploader,challenge.owner,challenge.operation,digest] as const;
}
