import { base64url, sealOperation, type Envelope } from './offline-crypto';
import { browserInstallation, changeVaultRecords, readVaultRecord, VaultWriteConflict, type Address } from './vault-store';
import type { Pending } from './offline-db';
import { VaultLocked, vaultSessionStillOpen, type VaultSession } from './vault-session';

const algorithm = { name:'ECDSA', namedCurve:'P-256' };
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const recipientAddress: Address = {store:'device', record:'queue-recipient'};
type Recipient = {id:string; publicKey:string};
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

async function importRecipient(recipient: Recipient) {
  if (!/^[A-Za-z0-9_-]{1,48}$/.test(recipient.id) ||
      !/^-----BEGIN PUBLIC KEY-----[\r\n]+[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----[\r\n]*$/.test(recipient.publicKey) ||
      recipient.publicKey.length>1024) throw new Error('Clave de sincronización inválida.');
  const pem = recipient.publicKey.replace(/-----[^-]+-----|\s/g,'');
  const raw = Uint8Array.from(atob(pem),c=>c.charCodeAt(0));
  const key = await crypto.subtle.importKey('spki',raw,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
  if (![2048,3072,4096].includes((key.algorithm as RsaHashedKeyAlgorithm).modulusLength)) {
    throw new Error('Clave de sincronización inválida.');
  }
  return key;
}

export async function saveQueueRecipient(vault: VaultSession, recipient: Recipient) {
  await importRecipient(recipient);
  for (let attempt=0;attempt<8;attempt++) {
    const current = await readVaultRecord<Recipient>(vault.key,vault.identity,recipientAddress);
    if (!vaultSessionStillOpen(vault)) throw new VaultLocked();
    if (current?.value.id===recipient.id) {
      if (current.value.publicKey===recipient.publicKey) return;
      throw new Error('La clave del servidor cambió sin renovar su identificador.');
    }
    try {
      await changeVaultRecords(vault.key,vault.identity,[
        {address:recipientAddress,expected:current?.version??null,value:recipient},
      ],[],()=>vaultSessionStillOpen(vault));
      return;
    } catch (error) {
      if (!(error instanceof VaultWriteConflict)||attempt===7) throw error;
    }
  }
}

export function delegableOperation(row: Pending) {
  if ((row.method??'POST')!=='POST' || !/^[0-9a-f]{32}$/.test(String(row.body['operacion']))) return;
  const isSale=/^\/ventas-productos\/clientes\/[1-9]\d{0,9}$/.test(row.path);
  const isPayment=/^\/pedidos-productos\/clientes\/[1-9]\d{0,9}\/[1-9]\d{0,14}\/movimientos$/.test(row.path) && row.body['accion']==='abono';
  if (!isSale&&!isPayment) return;
  const lines=row.body['lineas'];
  if (encode(row.body).byteLength>46*1024) return;
  if (isSale && Array.isArray(lines) && lines.some(l=>typeof l?.medida==='string'&&l.medida.startsWith('local-'))) return;
  const operation=String(row.body['operacion']);
  if (row.key!==row.owner+':'+operation) throw new Error('Identidad de operación inválida.');
  return {operation, payload:{path:row.path, method:'POST', body:row.body}};
}

export async function queueSealer(vault: VaultSession) {
  const recipient = await readVaultRecord<Recipient>(vault.key,vault.identity,recipientAddress);
  if (!recipient) return;
  const signing = await readVaultRecord<StoredSigner>(vault.key,vault.identity,signerAddress);
  if (!signing || !vaultSessionStillOpen(vault)) throw new VaultLocked();
  const destination = await importRecipient(recipient.value);
  const key = await crypto.subtle.importKey('jwk',signing.value.privateJwk,algorithm,false,['sign']);
  return async (operation:string,payload:unknown) => {
    if (!vaultSessionStillOpen(vault)) throw new VaultLocked();
    // Stay below the server JSON body limit after base64 overhead and envelope metadata.
    if (encode(payload).byteLength>48*1024) return;
    return sealOperation({owner:vault.identity.owner,device:signing.value.device,operation,keyId:recipient.value.id},
      payload,destination,key);
  };
}

export async function registeredBrowser(vault:VaultSession) {
  const stored=await readVaultRecord<StoredSigner>(vault.key,vault.identity,signerAddress);
  if(!vaultSessionStillOpen(vault)||!stored)throw new VaultLocked();
  return stored.value.device;
}
