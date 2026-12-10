import { HttpClient, HttpContext, HttpContextToken, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { allPending, clearSnapshots, completeOperation, markIssue, Pending } from './offline-db';
import { OperationalCopy } from './operational-copy';
import { loadOperational,permissionFingerprint,purgeOperational,saveOperational } from './operational-store';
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
  readonly clientSync=signal(0);
  readonly orderSync=signal(0);
  readonly busy=signal(false);
  readonly connected=signal(true);
  readonly online=computed(()=>this.connected()&&this.auth.disponibleEnServidor());
  async checkConnection(){
    if(!this.owner()||!this.connected())return;
    if(this.pending().some(r=>!r.issue)){await this.sync();return;}
    await this.auth.refreshAccess(false);
  }
  readonly message=signal('');
  readonly preparing=signal(false);
  private readonly lastCopy=signal<{owner:string;scope:string;at:number}|null>(null);
  readonly copyReady=computed(()=>{
    const saved=this.lastCopy();
    const user=this.auth.user();
    return saved && user && saved.scope===permissionFingerprint(user) && saved.owner===this.owner() && Date.now()-saved.at<12*60*60*1000 ? saved.at:null;
  });
  private copyEnabledForSession=true;
  async prepare(force=false){
    const u=this.auth.user(),owner=this.owner(),token=this.auth.token();
    if(!u||!owner||!this.enabled()||!navigator.onLine||this.preparing()||(!force&&!this.copyEnabledForSession))return;
    const scope=permissionFingerprint(u);
    if(this.copyReady()&&!force&&Date.now()-this.copyReady()!<60*60*1000)return;
    this.preparing.set(true);
    try{
      const stored=await loadOperational(owner,scope);
      if(stored){
        this.lastCopy.set({owner,scope,at:stored.at});
        if(!force&&Date.now()-stored.at<60*60*1000)return;
      }
      const body=await firstValueFrom(this.http.get<OperationalCopy>(environment.apiUrl+'/sin-conexion/copia',{timeout:90000}));
      const now=this.auth.user();
      if(!now||token!==this.auth.token()||owner!==this.owner()||!this.enabled()||permissionFingerprint(now)!==scope)return;
      if(body.version!==2||!body.access||!Number.isFinite(body.at))throw new Error('Versión de copia incorrecta');
      await saveOperational(owner,scope,body);
      if(this.enabled()&&owner===this.owner()){this.lastCopy.set({owner,scope,at:body.at});this.message.set('');}
      else await purgeOperational(owner);
    }catch(e){
      if(e instanceof HttpErrorResponse&&(e.status===404||e.status===403)){
        this.copyEnabledForSession=false;
        this.message.set('La copia completa no está habilitada para esta sesión. Solo quedan disponibles las vistas consultadas.');
      }else if(force||!this.copyReady()){
        this.message.set('No se pudo preparar la copia completa. Reintenta con conexión y espacio disponible.');
      }
    }finally{this.preparing.set(false);}
  }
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
      if(this.enabled()){
        await clearSnapshots(owner); await purgeOperational(owner);
        this.lastCopy.set(null); setOfflineEnabled(owner,false);
      }
      else {
        if(!await this.auth.refreshAccess() || owner!==this.owner())return;
        const persistent=await navigator.storage?.persist?.();
        setOfflineEnabled(owner,true);
        await Promise.allSettled(['estados','tipos-pago'].map(resource=>firstValueFrom(this.http.get(environment.apiUrl+'/'+resource))));
        this.message.set(persistent ? 'Modo sin conexión activado en este equipo.' : 'Activado. El navegador no garantizó conservar el almacenamiento si necesita espacio.');
      }
      this.preference.update(n=>n+1);
      if(this.enabled())await this.prepare(true);
    } catch {this.message.set('No se pudo cambiar la configuración local.');}
  }
  async sync() {
    const owner=this.owner();
    if(!owner||!this.enabled()||this.busy()||!navigator.onLine)return;
    this.busy.set(true);
    const token=this.auth.token();
    let synced=false;
    const run=async()=>{
      if(!await this.auth.refreshAccess() || owner!==this.owner()||token!==this.auth.token())return;
      for(const row of await allPending(owner)){
        if(owner!==this.owner()||token!==this.auth.token()||row.issue)break;
        try {
          await firstValueFrom(this.http.post(environment.apiUrl+row.path,row.body,{context:new HttpContext().set(replay,true)}));
          await completeOperation(row.key);
          synced=true;
          if (row.path.endsWith('/movimientos')||row.path.startsWith('/ventas-productos/clientes/')) this.orderSync.update(n=>n+1);
          if (row.path==='/clientes') this.clientSync.update(n=>n+1);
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
    finally {this.busy.set(false);await this.refresh().catch(()=>{});if(synced&&this.copyReady())void this.prepare(true);}
  }
  async dismiss(row:Pending) {
    if(row.owner!==this.owner()||!row.issue||this.busy()||
       !window.confirm('¿Quitar este registro rechazado de la cola? Anota primero el movimiento si debes registrarlo de nuevo.'))return;
    try{await completeOperation(row.key);await this.refresh();await this.sync();}
    catch{this.message.set('No se pudo quitar el registro local.');}
  }
}
