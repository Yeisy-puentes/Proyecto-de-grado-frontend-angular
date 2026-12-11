import { isOfflinePending } from '../offline/offline-policy';
import type { Pending } from '../offline/offline-db';
import { OfflineService } from '../offline/offline.service';
import { Pagina } from '../models/paginacion.model';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiCliente } from '../models/api.model';
import { Client, ClientFormData, mapClient, toApiClient } from '../models/client.model';

/** Consume /api/clientes. */
@Injectable({ providedIn: 'root' })
export class ClientService {
  private readonly http = inject(HttpClient);
  private readonly offline=inject(OfflineService);
  private readonly url = `${environment.apiUrl}/clientes`;

  private readonly clientsState = signal<Client[]>([]);
  readonly clients = this.clientsState.asReadonly();
  readonly loading = signal(false);

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const rows = await firstValueFrom(this.http.get<ApiCliente[]>(this.url));
      this.clientsState.set(rows.map(mapClient));
    } finally {
      this.loading.set(false);
    }
  }

  async consultarPagina(params: Record<string,string|number>): Promise<Pagina<Client>> {
    const r = await firstValueFrom(this.http.get<Pagina<ApiCliente>>(this.url,{params}));
    return {...r,items:r.items.map(row=>this.withEdit(mapClient(row)))};
  }

  getById(id: number): Client | undefined {
    return this.clientsState().find((c) => c.id === id);
  }

  localClients(): Client[] {
    return this.offline.pending().filter(row=>row.path==='/clientes').map(row=>this.localClient(row));
  }

  private localClient(row:Pending): Client {
    return {...mapClient({...row.body,id_cliente:0} as unknown as ApiCliente),
      operacionLocal:String(row.body['operacion']),revisionLocal:row.issue};
  }

  async fetchLocal(op:string): Promise<Client> {
    if(!/^[0-9a-f]{32}$/.test(op))throw new Error('Referencia inválida.');
    await this.offline.refresh();
    const local=this.localClients().find(c=>c.operacionLocal===op);
    if(local)return local;
    const id=await this.offline.clientIdForOperation(op);
    if(!id)throw new Error('No se encontró el cliente en este equipo.');
    return this.fetchById(id);
  }

  async updateLocal(op:string,data:ClientFormData):Promise<Client> {
    return this.localClient(await this.offline.editClientOperation(op,{...toApiClient(data)}));
  }

  private withEdit(client:Client): Client {
    const edit=this.offline.pending().filter(row=>row.method==='PUT'&&row.path==='/clientes/'+client.id).at(-1);
    return edit ? {...mapClient({...edit.body,id_cliente:client.id} as unknown as ApiCliente),
      syncLocal:true,revisionLocal:edit.issue,modifiedAt:client.modifiedAt} : client;
  }

  async fetchById(id: number): Promise<Client> {
    return this.withEdit(mapClient(await firstValueFrom(this.http.get<ApiCliente>(this.url+'/'+id))));
  }

  /** Autocompletar por cédula, teléfono o nombre (mínimo 2 caracteres). */
  async search(term: string): Promise<Client[]> {
    const params = new HttpParams().set('buscar', term);
    const normal=(x:unknown)=>String(x??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
    const local=this.offline.pending().filter(r=>r.path==='/clientes'&&!r.issue
      &&['nombre_completo','cedula','telefono'].some(k=>normal(r.body[k]).includes(normal(term))))
      .map(r=>({...mapClient({...r.body,id_cliente:0} as unknown as ApiCliente),operacionLocal:String(r.body['operacion'])}));
    try{
      const rows = await firstValueFrom(this.http.get<ApiCliente[]>(this.url, { params }));
      const saved=rows.map(mapClient),docs=new Set(saved.map(r=>r.cedula));
      return [...local.filter(r=>!docs.has(r.cedula)),...saved];
    }catch(e){if(local.length)return local;throw e;}
  }

  async create(data: ClientFormData): Promise<Client> {
    const created = mapClient(await firstValueFrom(this.http.post<ApiCliente>(this.url, toApiClient(data))));
    this.clientsState.update((list) => [...list, created]);
    return created;
  }

  async update(client:Client, data:ClientFormData): Promise<Client> {
    const id=client.id, fields=toApiClient(data);
    let updated:Client;
    try{
      updated=mapClient(await firstValueFrom(this.http.put<ApiCliente>(this.url+'/'+id,{...fields,base:toApiClient(client)})));
    }catch(e){
      if(!isOfflinePending(e))throw e;
      await this.offline.refresh();
      updated=this.withEdit(client);
    }
    this.clientsState.update((list) => list.map((c) => (c.id === id ? updated : c)));
    return updated;
  }
}
