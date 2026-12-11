import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { registeredBrowser, signDeviceChallenge, type DeviceChallenge } from './device-credentials';
import { acknowledgeDelegated, readDelegatedHeads } from './vault-store';
import { currentVault } from './vault-session';

const endpoint = environment.apiUrl+'/sin-conexion/copia/cifrado/reenvio';

@Injectable({providedIn:'root'})
export class DelegatedSyncService {
  private readonly auth=inject(AuthService);
  private readonly http=inject(HttpClient);
  canForward() {
    return this.auth.user()?.nombre_rol==='Superadministrador' && !!this.auth.token() &&
      this.auth.offlineSession()===null;
  }
  async available() {
    if (!this.canForward()) return false;
    try {
      await firstValueFrom(this.http.get(endpoint+'/llave',{timeout:7000}));
      return this.canForward();
    } catch { return false; }
  }
  async forward(password:string) {
    const user=this.auth.user();
    if (!user || !this.canForward() || !password) throw new Error('Se requiere una sesión de superadministrador.');
    // Refreshes the token and opens only the sender's own vault, never the author's.
    await this.auth.enrollOffline(password);
    const owner=String(user.sub), vault=currentVault(owner), token=this.auth.token();
    if (!vault) throw new Error('No se pudo verificar tu equipo.');
    const assertSession=()=>{
      if(!this.canForward()||token!==this.auth.token()||currentVault(owner)!==vault)
        throw new Error('La sesión cambió. Vuelve a confirmar para reenviar.');
    };
    assertSession();
    const device=await registeredBrowser(vault);
    const perform=async()=>{
      let confirmed=0;
      const deferred=new Set<string>();
      while (confirmed<20) {
        assertSession();
        const rows=await readDelegatedHeads(device,owner);
        const envelope=rows.find(row=>!deferred.has(row.owner));
        if(!envelope)break;
        try {
          assertSession();
          const challenge=await firstValueFrom(this.http.post<DeviceChallenge>(endpoint+'/reto',{envelope},{timeout:7000}));
          const signature=await signDeviceChallenge(vault,challenge,envelope);
          assertSession();
          await firstValueFrom(this.http.post(endpoint,{nonce:challenge.nonce,signature,envelope},{timeout:12000}));
          await acknowledgeDelegated(envelope);
          confirmed++;
        } catch(error) {
          // One rejected author/operation must not let a later entry overtake it.
          if(error instanceof HttpErrorResponse && [400,403,409,422].includes(error.status)){
            deferred.add(envelope.owner);
          }else if (confirmed) return {confirmed,pending:true};
          else throw error;
        }
      }
      return {confirmed,pending:deferred.size>0 || confirmed===20};
    };
    return navigator.locks?navigator.locks.request('interfajas-delegated-'+device,perform):perform();
  }
}
