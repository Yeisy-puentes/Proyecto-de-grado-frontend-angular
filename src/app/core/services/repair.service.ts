import { Pagina } from '../models/paginacion.model';
import { AuthService } from '../auth/auth.service';
import { isOfflinePending } from '../offline/offline-policy';
import { referenceForRepair } from '../offline/local-repairs';
import { OfflineService } from '../offline/offline.service';
import { localRepairLabel, localRepairStatus } from '../offline/offline.service';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiArreglo, ApiArregloInput } from '../models/api.model';
import { PaymentMethod, Repair, RepairFormData, RepairStatus, mapRepair } from '../models/repair.model';
import { todayKey } from '../utils/date.utils';
import { CatalogService } from './catalog.service';

export type ResumenArreglos = { total: number; cantidad: number; pendiente: number | string; porConciliar: number };

export interface EmailNotification {
  enviado: boolean;
  motivo?: string;
}

/** Consume /api/arreglos. */
@Injectable({ providedIn: 'root' })
export class RepairService {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly catalog = inject(CatalogService);
  private readonly url = `${environment.apiUrl}/arreglos`;

  private readonly repairsState = signal<Repair[]>([]);
  readonly repairs = this.repairsState.asReadonly();
  readonly loading = signal(false);
  readonly cambios = signal(0);
  private readonly offlineState=inject(OfflineService);
  private readonly notificacionesState = signal<Repair[]>([]);
  readonly notificaciones = this.notificacionesState.asReadonly();
  async cargarNotificaciones(): Promise<void> {
    const token = this.auth.token();
    const fecha = todayKey();
    const r = await firstValueFrom(this.http.get<{arreglos:ApiArreglo[]}>(environment.apiUrl+'/agenda-entregas', {params:{desde:fecha,hasta:fecha}}));
    if(this.auth.token() === token) this.notificacionesState.set(r.arreglos.map(mapRepair));
  }

  async load(filtros?: { cliente?: string } | 'tablero'): Promise<void> {
    const token = this.auth.token();
    this.repairsState.set([]);
    this.loading.set(true);
    try {
      const params:Record<string,string> = filtros === 'tablero' ? { vista:'tablero' } : {};
      if(filtros && filtros !== 'tablero' && filtros.cliente)params['id_cliente']=filtros.cliente;
      const rows = await firstValueFrom(this.http.get<ApiArreglo[]>(this.url,{params}));
      if (this.auth.token() === token) this.repairsState.set(rows.map(mapRepair));
    } finally {
      this.loading.set(false);
    }
  }

  async consultarPagina(params: Record<string,string|number>): Promise<Pagina<Repair> & {conteos:Record<string,number>; resumen?:ResumenArreglos}> {
    const r=await firstValueFrom(this.http.get<Pagina<ApiArreglo> & {conteos:Record<string,number>; resumen?:ResumenArreglos}>(this.url,{params}));
    return {...r,items:r.items.map(mapRepair)};
  }

  /** Vuelve a pedir un arreglo (p. ej. después de registrar un pago cambia su saldo). */
  async refresh(id: number): Promise<Repair> {
    const repair = mapRepair(await firstValueFrom(this.http.get<ApiArreglo>(`${this.url}/${id}`)));
    this.upsert(repair);
    return repair;
  }

  /** Crea el arreglo; si trae abono, el backend guarda los dos en una sola transacción. */
  async create(data: RepairFormData, initialPayment: { amount: number; method: PaymentMethod } | null = null, clientName = ''): Promise<Repair> {
    const body: ApiArregloInput = await this.toApi(data);
    if(data.clientOperation)body.cliente_operacion=data.clientOperation;
    if (initialPayment) {
      body.abono_inicial = {
        monto: initialPayment.amount,
        id_tipo_pago: await this.catalog.methodId(initialPayment.method),
      };
    }
    const repair = mapRepair(await firstValueFrom(this.http.post<ApiArreglo>(this.url, body, {context:new HttpContext().set(localRepairLabel,clientName).set(localRepairStatus,data.status)})));
    this.upsert(repair);
    return repair;
  }

  /** Actualiza el arreglo. Si pasa a "Listo" el backend envía un correo y lo informa en la respuesta. */
  async update(id: number, data: RepairFormData): Promise<{ repair: Repair; email: EmailNotification | null }> {
    const { valor: _precio, ...body } = await this.toApi(data);
    const res = await firstValueFrom(this.http.put<ApiArreglo>(`${this.url}/${id}`, body));
    const repair = mapRepair(res);
    this.upsert(repair);
    return { repair, email: res.notificacion_correo ?? null };
  }

  /**
   * Cambia solo el estado (PUT /arreglos/:id { id_estado }).
   * Si el nuevo estado es "listo", el backend notifica al cliente por correo.
   */
  async changeStatus(id: number, status: RepairStatus): Promise<{ repair: Repair; email: EmailNotification | null }> {
    const id_estado = await this.catalog.statusId(status);
    const res = await firstValueFrom(this.http.put<ApiArreglo>(`${this.url}/${id}`, { id_estado }));
    const repair = mapRepair(res);
    this.upsert(repair);
    return { repair, email: res.notificacion_correo ?? null };
  }

  async advanceStatus(repair:Repair,hacia:'en_proceso'|'listo'):Promise<{repair:Repair;email:EmailNotification|null}>{
    const url=this.url+'/'+referenceForRepair(repair)+'/estado';
    const operacion=crypto.randomUUID().replaceAll('-','');
    try{
      const res=await firstValueFrom(this.http.post<ApiArreglo>(url,{desde:repair.status,hacia,operacion}));
      const actualizado=mapRepair(res);
      this.upsert(actualizado);
      return {repair:actualizado,email:res.notificacion_correo??null};
    }catch(e){
      if(!isOfflinePending(e))throw e;
      await this.offlineState.refresh();
      return {repair:this.offlineState.projectRepairState(repair),email:null};
    }
  }

  async markDelivered(id: number): Promise<Repair> {
    return (await this.changeStatus(id, 'entregado')).repair;
  }

  async delete(id: number): Promise<void> {
    await firstValueFrom(this.http.delete<void>(`${this.url}/${id}`));
    this.repairsState.update((list) => list.filter((r) => r.id !== id));
    this.cambios.update(x=>x+1);
    this.notificacionesState.update(list=>list.filter(r=>r.id!==id));
  }

  /** Reenvía el correo de "arreglo listo" al cliente. */
  async notifyReady(id: number): Promise<EmailNotification> {
    return firstValueFrom(this.http.post<EmailNotification>(`${this.url}/${id}/notificar`, {}));
  }

  private async toApi(data: RepairFormData): Promise<ApiArregloInput> {
    return {
      descripcion: data.description.trim() || null,
      fecha_entrega: data.deliveryDate || null,
      hora_entrega: data.deliveryTime || null,
      valor: Number(data.cost) || 0,
      id_cliente: data.clientId,
      id_estado: await this.catalog.statusId(data.status),
    };
  }

  reflejarBaja(id:number): void {
    this.cambios.update(x=>x+1);
    this.notificacionesState.update(list=>list.filter(r=>r.id!==id));
    this.repairsState.update(list=>list.map(r=>r.id===id?{...r,status:'dado_de_baja',estadoVisible:null}:r));
  }

  private upsert(repair: Repair): void {
    this.cambios.update(x=>x+1);
    this.notificacionesState.update(rows => {
      const otros = rows.filter(r => r.id !== repair.id);
      return repair.deliveryDate === todayKey() ? [...otros,repair] : otros;
    });
    this.repairsState.update((list) =>
      list.some((r) => r.id === repair.id) ? list.map((r) => (r.id === repair.id ? repair : r)) : [repair, ...list],
    );
  }
}
