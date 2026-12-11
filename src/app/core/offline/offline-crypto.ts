// Primitives only. The caller must store the sealed values, never the CryptoKeys.
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const decode = (value: ArrayBuffer): unknown =>
  JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(value));

export type VaultIdentity = { owner: string; device: string };
export type Sealed = { v: 1; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };
export type WrappedVault = { v: 1; salt: Uint8Array<ArrayBuffer>; material: Sealed };

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const vaultAad = (identity: VaultIdentity, purpose: string, record: string) =>
  encode(['interfajas-vault', 1, identity.owner, identity.device, purpose, record]);

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (!password || salt.byteLength !== 16) throw new Error('Copia local inválida.');
  const bytes = new TextEncoder().encode(password);
  try {
    const base = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
  } finally {
    bytes.fill(0);
  }
}

async function seal(key: CryptoKey, aad: BufferSource, clear: BufferSource): Promise<Sealed> {
  const iv = random(12);
  return { v: 1, iv, data: await crypto.subtle.encrypt({
    name: 'AES-GCM', iv, additionalData: aad, tagLength: 128,
  }, key, clear) };
}

async function unseal(key: CryptoKey, aad: BufferSource, sealed: Sealed) {
  if (sealed.v !== 1 || sealed.iv.byteLength !== 12 || sealed.data.byteLength < 16) {
    throw new Error('Copia local inválida.');
  }
  return crypto.subtle.decrypt({
    name: 'AES-GCM', iv: sealed.iv, additionalData: aad, tagLength: 128,
  }, key, sealed.data);
}

function importVault(bytes: Uint8Array<ArrayBuffer>) {
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function newVault(identity: VaultIdentity, password: string) {
  const salt = random(16);
  const key = await passwordKey(password, salt);
  const raw = random(32);
  try {
    const material = await seal(key, vaultAad(identity, 'key', 'vault'), raw);
    const wrapped: WrappedVault = { v: 1, salt, material };
    return { key: await importVault(raw), wrapped };
  } finally {
    raw.fill(0);
  }
}

export async function unlockVault(identity: VaultIdentity, password: string, wrapped: WrappedVault) {
  if (wrapped.v !== 1) throw new Error('Versión de copia no compatible.');
  const key = await passwordKey(password, wrapped.salt);
  const raw = new Uint8Array(await unseal(key, vaultAad(identity, 'key', 'vault'), wrapped.material));
  try {
    if (raw.byteLength !== 32) throw new Error('Copia local inválida.');
    return await importVault(raw);
  } finally {
    raw.fill(0);
  }
}

export const sealRecord = (key: CryptoKey, identity: VaultIdentity, store: string, record: string, value: unknown) =>
  seal(key, vaultAad(identity, 'record:' + store, record), encode(value));

export const openRecord = async (key: CryptoKey, identity: VaultIdentity, store: string, record: string, sealed: Sealed) =>
  decode(await unseal(key, vaultAad(identity, 'record:' + store, record), sealed));

export type EnvelopeMeta = VaultIdentity & { operation: string; keyId: string };
export type Envelope = EnvelopeMeta & { v: 1; wrapped: string; iv: string; data: string; signature: string };
const header = (meta: EnvelopeMeta) =>
  ['interfajas-queue', 1, meta.owner, meta.device, meta.operation, meta.keyId];

export function base64url(raw: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export async function sealOperation(meta: EnvelopeMeta, value: unknown, recipient: CryptoKey, signer: CryptoKey): Promise<Envelope> {
  // A separate random key per operation allows submission without unlocking the private vault.
  const plaintext = encode(value);
  if (plaintext.byteLength > 128 * 1024) throw new Error('El cambio excede el tamaño permitido.');
  const raw = random(32);
  try {
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
    const encrypted = await seal(key, encode(header(meta)), plaintext);
    const wrapped = base64url(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, recipient, raw));
    const iv = base64url(encrypted.iv), data = base64url(encrypted.data);
    const signature = base64url(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' },
      signer, encode([...header(meta), wrapped, iv, data])));
    return { ...meta, v: 1, wrapped, iv, data, signature };
  } finally {
    raw.fill(0);
    plaintext.fill(0);
  }
}
