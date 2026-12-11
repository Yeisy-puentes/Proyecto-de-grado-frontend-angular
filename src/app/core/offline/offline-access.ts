import type { ApiUsuario } from '../models/api.model';
import { currentVault, lockVaultSession, openVaultSession, vaultSessionStillOpen } from './vault-session';
import { changeVaultRecords, readVaultRecord, type Address } from './vault-store';
import { offlineEnabled } from './offline-policy';

export const localAccessAge = 24 * 60 * 60 * 1000;
type Access = { user:ApiUsuario; confirmedAt:number };
const address:Address={store:'link',record:'session'};
const marker=(owner:string)=>'interfajas.cifrado.'+owner;
// This index only locates a vault. It does not grant access or store credentials.
async function loginIndex(correo:string) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(correo.trim().toLowerCase()));
  return 'interfajas.ingreso-local.'+Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
export function accountUsesVault(owner:string) {
  try{return localStorage.getItem(marker(owner))==='1';}catch{return false;}
}
export function validLocalTime(confirmedAt:number,now=Date.now(),age=localAccessAge) {
  return Number.isSafeInteger(confirmedAt)&&confirmedAt>0&&now>=confirmedAt&&now-confirmedAt<age;
}

export async function refreshOfflineGrant(user:ApiUsuario, now=Date.now(), force=false) {
  const owner=String(user.sub),vault=currentVault(owner);
  if(!vault)return;
  const old=await readVaultRecord<Access>(vault.key,vault.identity,address);
  const changed=!old||JSON.stringify(old.value.user)!==JSON.stringify(user);
  if(!force&&!changed&&now-old.value.confirmedAt<15*60_000)return;
  if(!vaultSessionStillOpen(vault))return;
  await changeVaultRecords(vault.key,vault.identity,[{address,expected:old?.version??null,value:{user,confirmedAt:now}}]);
}

export async function recordVerifiedOfflineLogin(user:ApiUsuario,password:string,device?:string) {
  const owner=String(user.sub);
  await openVaultSession(owner,password,device);
  await refreshOfflineGrant(user,Date.now(),true);
  localStorage.setItem(await loginIndex(user.correo),owner);
  localStorage.setItem(marker(owner),'1');
}

export async function unlockOfflineLogin(correo:string,password:string,now=Date.now()):Promise<Access> {
  const message='No se pudo abrir sin conexión. Comprueba tus datos o vuelve a iniciar sesión con internet.';
  try{
    const owner=localStorage.getItem(await loginIndex(correo));
    if(!owner||!offlineEnabled(owner)||!accountUsesVault(owner))throw new Error(message);
    await openVaultSession(owner,password);
    const vault=currentVault(owner);
    if(!vault)throw new Error(message);
    const record=await readVaultRecord<Access>(vault.key,vault.identity,address);
    const access=record?.value;
    if(!vaultSessionStillOpen(vault)||!access||String(access.user.sub)!==owner||
       access.user.correo.trim().toLowerCase()!==correo.trim().toLowerCase())throw new Error(message);
    if(!validLocalTime(access.confirmedAt,now)){
      throw new Error('Venció el acceso sin conexión de este equipo. Inicia sesión con internet para renovarlo.');
    }
    return access;
  }catch(error){
    lockVaultSession();
    if(error instanceof Error&&error.message.startsWith('Venció'))throw error;
    throw new Error(message);
  }
}
