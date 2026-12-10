import {guardarObjetivos,leerObjetivos,reservaDefecto,type ObjetivosReserva} from './reserva-preferencias';
import { projectLocalSales } from './local-orders';
import { CatalogService } from '../services/catalog.service';
import type { RepairStatus } from '../models/repair.model';
import { COPY_REFRESH_MS } from './activity-window';
import { HttpClient, HttpContext, HttpContextToken, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { allPending, clearClientLinks, clearSnapshots, completeClient, completeRepair, completeOperation, syncedRepairId, editUnsentClient, markClientUpload, markIssue, Pending, syncedClientId, guardarNumeros, solicitudNumeros, numerosDisponibles, TipoNumero, NumeroReservado } from './offline-db';
import { CopyResponse, mergeCopy } from './operational-refresh';
import { loadOperational,markOperationalVerified,permissionFingerprint,purgeOperational,saveOperational } from './operational-store';
import { localRepairs, projectLocalRepair, applyLocalRepairStatus } from './local-repairs';
import { cacheAge, offlineEnabled, setOfflineEnabled } from './offline-policy';

export const localRepairLabel = new HttpContextToken<string>(()=>'');
export const localRepairStatus = new HttpContextToken<RepairStatus | undefined>(()=>undefined);
export const replay = new HttpContextToken(()=>false);
@Injectable({providedIn:'root'})
export class OfflineService {
  private readonly auth=inject(AuthService);
  private readonly http=inject(HttpClient);
  private readonly catalog=inject(CatalogService);
  readonly owner=computed(()=>{
    const u=this.auth.user();
    return u && this.auth.isAuthenticated() ? String(u.sub) : null;
  });
  readonly preference=signal(0);
  readonly enabled=computed(()=>{this.preference();const id=this.owner();return !!id && offlineEnabled(id);});
  private readonly rows=signal<Pending[]>([]);
  readonly pending=computed(()=>this.rows().filter(row=>row.owner===this.owner()));
  private readonly draftClientNames=signal<ReadonlyMap<string,string>>(new Map());
  readonly pendingSales=computed(()=>projectLocalSales(this.pending(),this.draftClientNames()));
  readonly pendingOrders=computed(()=>this.pendingSales().flatMap(s=>s.lineas));
  readonly pendingRepairs=computed(()=>{
    const rows=this.pending();
    return localRepairs(rows,id=>this.catalog.repairStatus(id)).map(row=>{
      const projected=applyLocalRepairStatus(projectLocalRepair(row,-1),rows);
      return projected.estadoLocal?{...row,status:projected.status,issue:row.issue??projected.estadoLocal.issue}:row;
    });
  });
  private readonly provisionalIds=new Map<string,number>();
  private nextProvisionalId=-1;
  localRepairView(row:ReturnType<typeof localRepairs>[number]){
    let id=this.provisionalIds.get(row.key);
    if(id===undefined){id=this.nextProvisionalId--;this.provisionalIds.set(row.key,id);}
    return this.projectRepairState(projectLocalRepair(row,id));
  }
  projectRepairState(repair:Parameters<typeof applyLocalRepairStatus>[0]){return applyLocalRepairStatus(repair,this.pending());}
  readonly repairSync=signal(0);
  readonly clientSync=signal(0);
  readonly measureSync=signal(0);
  readonly saleSync=signal(0);
  repairIdForOperation(op:string){const owner=this.owner();return owner?syncedRepairId(owner,op):Promise.resolve(undefined);}
  clientIdForOperation(op:string){const owner=this.owner();return owner?syncedClientId(owner,op):Promise.resolve(undefined);}
  async editClientOperation(op:string,fields:Record<string,unknown>){
    const owner=this.owner();
    if(!owner||!this.enabled()||!this.auth.canManage('clientes'))throw new Error('No se pudo editar el cliente.');
    const row=await editUnsentClient(owner,op,fields);
    if(typeof row==='string')throw new Error(row);
    await this.refresh();
    return row;
  }

  readonly orderSync=signal(0);
  readonly busy=signal(false);
  readonly connected=signal(true);
  readonly online=computed(()=>this.connected()&&this.auth.disponibleEnServidor());
  async checkConnection(checkCopy=true){
    if(!this.owner()||!this.connected())return;
    if(this.pending().some(r=>!r.issue)){await this.sync();return;}
    const wasOnline=this.online();
    if(await this.auth.refreshAccess(false)&&this.enabled()&&checkCopy)await this.prepare(!wasOnline);
  }
  readonly message=signal('');
  readonly preparing=signal(false);
  private readonly lastCopy=signal<{owner:string;scope:string;at:number;checkedAt:number}|null>(null);
  readonly copyReady=computed(()=>{
    const saved=this.lastCopy();
    const user=this.auth.user();
    return saved && user && saved.scope===permissionFingerprint(user) && saved.owner===this.owner() && Date.now()-saved.checkedAt<cacheAge ? saved.at:null;
  });
  readonly lastVerified=computed(()=>this.copyReady()?this.lastCopy()!.checkedAt:null);
  private readonly refreshAfter=signal(0);
  readonly nextCopyCheckAt=this.refreshAfter.asReadonly();
  private forbiddenScope='';
  private readonly versionObjetivos=signal(0);
  readonly puedeConfigurarReserva=computed(()=>['Administrador','Superadministrador'].includes(this.auth.user()?.nombre_rol??''));
  readonly objetivosReserva=computed(()=>{
    this.versionObjetivos();
    const owner=this.owner();
    return owner&&this.puedeConfigurarReserva()?leerObjetivos(owner):reservaDefecto;
  });
  private readonly saldosReserva=signal<{owner:string;arreglo:number;pedido:number}|null>(null);
  readonly disponibilidadReserva=computed(()=>{
    const saldo=this.saldosReserva();
    return this.enabled()&&saldo&&saldo.owner===this.owner()?saldo:null;
  });
  private async actualizarDisponibles(owner:string){
    const [arreglo,pedido]=await Promise.all([numerosDisponibles(owner,'arreglo'),numerosDisponibles(owner,'pedido')]);
    if(this.owner()===owner&&this.enabled())this.saldosReserva.set({owner,arreglo,pedido});
  }
  async guardarReserva(objetivos:ObjetivosReserva):Promise<boolean>{
    const owner=this.owner();
    if(!owner||!this.online()||!this.puedeConfigurarReserva())throw new Error('La configuración de números no está disponible.');
    guardarObjetivos(owner,objetivos);this.versionObjetivos.update(n=>n+1);
    if(!this.enabled())return true;
    const r=await Promise.allSettled([this.reponerNumeros('arreglo',objetivos.arreglo),this.reponerNumeros('pedido',objetivos.pedido)]);
    return r.every(x=>x.status==='fulfilled');
  }
  async reponerNumeros(tipo:TipoNumero,minimo=5):Promise<void>{
    const owner=this.owner(),token=this.auth.token(),modulo=tipo==='arreglo'?'arreglos':'pedidos';
    if(!owner||!this.enabled()||!navigator.onLine||!this.auth.canManage(modulo))return;
    const objetivo=this.puedeConfigurarReserva()?leerObjetivos(owner)[tipo]:reservaDefecto[tipo];
    const solicitud=await solicitudNumeros(owner,tipo,minimo,objetivo);
    if(!solicitud||!this.enabled()||token!==this.auth.token()||owner!==this.owner())return;
    const cuerpo=await firstValueFrom(this.http.post<{reservas:NumeroReservado[]}>(environment.apiUrl+'/sin-conexion/copia/numeros',solicitud,{timeout:7000}));
    if(this.enabled()&&token===this.auth.token()&&owner===this.owner()){
      await guardarNumeros(owner,solicitud,cuerpo.reservas);
      await this.actualizarDisponibles(owner);
    }
  }
  scheduleRefresh(){this.refreshAfter.set(0);}
  async prepare(force=false){
    const u=this.auth.user(),owner=this.owner(),token=this.auth.token();
    if(!u||!owner||!this.enabled()||!navigator.onLine||this.preparing())return;
    const scope=permissionFingerprint(u),key=owner+':'+scope;
    if(this.forbiddenScope===key||!force&&Date.now()<this.refreshAfter())return;
    this.preparing.set(true);
    this.refreshAfter.set(Date.now()+COPY_REFRESH_MS);
    const apply=async()=>{
      if(token!==this.auth.token()||!this.enabled())return;
      const stored=await loadOperational(owner,scope);
      if(stored)this.lastCopy.set({owner,scope,at:stored.at,checkedAt:stored.verifiedAt??stored.at});
      const headers:Record<string,string>=stored?.manifest?{'X-Interfajas-Copia':JSON.stringify(stored.manifest)}:{};
      const body=await firstValueFrom(this.http.get<CopyResponse>(environment.apiUrl+'/sin-conexion/copia',{headers,timeout:90000}));
      const now=this.auth.user();
      if(!now||token!==this.auth.token()||owner!==this.owner()||!this.enabled()||permissionFingerprint(now)!==scope)return;
      const checkedAt=Date.now(),result=mergeCopy(stored,body);
      if(result.changed)await saveOperational(owner,scope,result.copy,checkedAt);
      else await markOperationalVerified(owner,scope,result.copy,checkedAt);
      if(this.enabled()&&owner===this.owner()){
        const numeros=await Promise.allSettled([this.reponerNumeros('arreglo'),this.reponerNumeros('pedido')]);
        if(!this.enabled()||owner!==this.owner()||token!==this.auth.token())return;
        this.lastCopy.set({owner,scope,at:result.copy.at,checkedAt});
        this.message.set(numeros.some(r=>r.status==='rejected')?'No se pudieron actualizar los números de etiquetado. Se volverá a intentar.':'');
      }else await purgeOperational(owner);
    };
    try{
      if(navigator.locks)await navigator.locks.request('interfajas-copy-'+owner,{ifAvailable:true},lock=>lock?apply():undefined);
      else await apply();
    }catch(e){
      if(e instanceof HttpErrorResponse&&(e.status===404||e.status===403)){
        this.forbiddenScope=key;
        this.message.set('La copia no está habilitada para esta sesión.');
      }else if(!this.copyReady()){
        this.message.set('La copia no se pudo preparar. Se intentará nuevamente con el servidor disponible.');
      }
    }finally{this.preparing.set(false);}
  }
  async refresh() {
    const owner=this.owner();
    if(!owner)return;
    const rows=await allPending(owner);
    if(owner===this.owner()){
      this.rows.set(rows);
      void this.actualizarDisponibles(owner).catch(()=>{});
      const u=this.auth.user();
      if(u&&rows.some(r=>/^\/ventas-productos\/clientes\/\d+$/.test(r.path)&&!r.body['clienteNombre'])){
        const copy=await loadOperational(owner,permissionFingerprint(u)).catch(()=>undefined);
        if(owner===this.owner())this.draftClientNames.set(new Map((copy?.clients??[]).map(c=>[String(c['id_cliente']),String(c['nombre_completo']??'')])));
      }else this.draftClientNames.set(new Map());
      if(rows.some(row=>row.path==='/arreglos'&&!row.repairStatus))void this.catalog.ensureLoaded().catch(()=>{});
    }
  }
  async toggle(contrasena?:string) {
    const owner=this.owner();
    if(!owner||!this.connected())return;
    try {
      await this.refresh();
      if(this.enabled() && this.pending().length){this.message.set('Primero sincroniza o revisa los registros pendientes.');return;}
      if(this.enabled()){
        await clearSnapshots(owner); await clearClientLinks(owner); await purgeOperational(owner);
        this.lastCopy.set(null); this.saldosReserva.set(null); this.refreshAfter.set(0); this.forbiddenScope=''; setOfflineEnabled(owner,false);
      }
      else {
        if(!await this.auth.refreshAccess() || owner!==this.owner())return;
        await this.auth.enrollOffline(contrasena??'');
        const persistent=await navigator.storage?.persist?.();
        setOfflineEnabled(owner,true);
        await Promise.allSettled(['estados','tipos-pago'].map(resource=>firstValueFrom(this.http.get(environment.apiUrl+'/'+resource))));
        this.message.set(persistent ? 'Modo sin conexión activado en este equipo.' : 'Activado. El navegador no garantizó conservar el almacenamiento si necesita espacio.');
      }
      this.preference.update(n=>n+1);
      if(this.enabled())await this.prepare(true);
    } catch (error) {
      const message=error instanceof HttpErrorResponse?error.error?.error:error instanceof Error?error.message:null;
      this.message.set(typeof message==='string'?message:'No se pudo cambiar la configuración local.');
    }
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
          const sending=row.path==='/clientes'?await markClientUpload(row.key):row;
          if(!sending)break;
          const result=await firstValueFrom(this.http.request<{id_cliente?:number;id_arreglo?:number}>(sending.method??'POST',environment.apiUrl+row.path,{body:sending.body,context:new HttpContext().set(replay,true)}));
          if(row.path==='/clientes'){
            if(!Number.isSafeInteger(result?.id_cliente)||result.id_cliente!<1)throw new Error('Falta la referencia del cliente.');
            await completeClient(row,result.id_cliente!);
          }else if(row.path==='/arreglos'){
            if(!Number.isSafeInteger(result?.id_arreglo)||result.id_arreglo!<1)throw new Error('Falta la referencia del arreglo.');
            await completeRepair(row,result.id_arreglo!);
          }else await completeOperation(row.key);
          synced=true;
          if (row.path.endsWith('/movimientos')||row.path.startsWith('/ventas-productos/clientes/')) this.orderSync.update(n=>n+1);
          if (row.path==='/clientes'||row.path.startsWith('/clientes/')) this.clientSync.update(n=>n+1);
          if (row.path.startsWith('/medidas-clientes/')) this.measureSync.update(n=>n+1);
          if (row.path.startsWith('/ventas-productos/clientes/')) this.saleSync.update(n=>n+1);
          if (row.path==='/arreglos'||row.path==='/pagos'||/^\/arreglos\/.+\/estado$/.test(row.path)) this.repairSync.update(n=>n+1);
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
    finally {this.busy.set(false);await this.refresh().catch(()=>{});if(synced)void this.prepare(true);}
  }
  async dismiss(row:Pending) {
    if(row.owner!==this.owner()||!row.issue||this.busy()||
       !window.confirm('¿Quitar este registro rechazado de la cola? Anota primero el movimiento si debes registrarlo de nuevo.'))return;
    try{await completeOperation(row.key);await this.refresh();await this.sync();}
    catch{this.message.set('No se pudo quitar el registro local.');}
  }
}
