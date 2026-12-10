import { HttpClient, HttpContext, HttpContextToken, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { allPending, clearSnapshots, completeOperation, markIssue, Pending } from './offline-db';
import { localRepairs } from './local-repairs';
import { offlineEnabled, setOfflineEnabled } from './offline-policy';

export const localRepairLabel = new HttpContextToken<string>(()=>'');
export const replay = new HttpContextToken(()=>false);
@Injectable({providedIn:'root'})
export class OfflineService {
  private readonly auth=inject(AuthService);
  private readonly http=inject(HttpClient);
  readonly owner=computed(()=>{
    const u=this.auth.user();
    return u && this.auth.isAuthenticated() ? String(u.sub) : null;
  });
  readonly preference=signal(0);
  readonly enabled=computed(()=>{this.preference();const id=this.owner();return !!id && offlineEnabled(id);});
  private readonly rows=signal<Pending[]>([]);
  readonly pending=computed(()=>this.rows().filter(row=>row.owner===this.owner()));
  readonly pendingRepairs=computed(()=>localRepairs(this.pending()));
  readonly repairSync=signal(0);
  readonly busy=signal(false);
  readonly connected=signal(true);
  readonly message=signal('');
  async refresh() {
    const owner=this.owner();
    if(!owner)return;
    const rows=await allPending(owner);
    if(owner===this.owner())this.rows.set(rows);
  }
  async toggle() {
    const owner=this.owner();
    if(!owner||!this.connected())return;
    try {
      await this.refresh();
      if(this.enabled() && this.pending().length){this.message.set('Primero sincroniza o revisa los registros pendientes.');return;}
      if(this.enabled()){await clearSnapshots(owner);setOfflineEnabled(owner,false);}
      else {
        if(!await this.auth.refreshAccess() || owner!==this.owner())return;
        const persistent=await navigator.storage?.persist?.();
        setOfflineEnabled(owner,true);
        await Promise.allSettled(['estados','tipos-pago'].map(resource=>firstValueFrom(this.http.get(environment.apiUrl+'/'+resource))));
        this.message.set(persistent ? 'Modo sin conexión activado en este equipo.' : 'Activado. El navegador no garantizó conservar el almacenamiento si necesita espacio.');
      }
      this.preference.update(n=>n+1);
    } catch {this.message.set('No se pudo cambiar la configuración local.');}
  }
  async sync() {
    const owner=this.owner();
    if(!owner||!this.enabled()||this.busy()||!navigator.onLine)return;
    this.busy.set(true);
    const token=this.auth.token();
    const run=async()=>{
      if(!await this.auth.refreshAccess() || owner!==this.owner()||token!==this.auth.token())return;
      for(const row of await allPending(owner)){
        if(owner!==this.owner()||token!==this.auth.token()||row.issue)break;
        try {
          await firstValueFrom(this.http.post(environment.apiUrl+row.path,row.body,{context:new HttpContext().set(replay,true)}));
          await completeOperation(row.key);
          if (row.path==='/arreglos'||row.path==='/pagos') this.repairSync.update(n=>n+1);
        } catch(e) {
          if(e instanceof HttpErrorResponse && [400,403,404,409,410,422].includes(e.status)){
            await markIssue(row.key, typeof e.error?.error==='string'?e.error.error:'El servidor rechazó el registro.');
          }
          break;
        }
      }
    };
    try {
      if(navigator.locks)await navigator.locks.request('interfajas-sync-'+owner,{ifAvailable:true},lock=>lock?run():undefined);
      else await run();
    } catch {this.message.set('No se pudo verificar la cola local.');}
    finally {this.busy.set(false);await this.refresh().catch(()=>{});}
  }
  async dismiss(row:Pending) {
    if(row.owner!==this.owner()||!row.issue||this.busy()||
       !window.confirm('¿Quitar este registro rechazado de la cola? Anota primero el movimiento si debes registrarlo de nuevo.'))return;
    try{await completeOperation(row.key);await this.refresh();await this.sync();}
    catch{this.message.set('No se pudo quitar el registro local.');}
  }
}
