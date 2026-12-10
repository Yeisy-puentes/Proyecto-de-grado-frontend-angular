import { SyncIndicator } from '../../shared/components/sync-indicator';
import { preferenciaTamanoPagina } from '../../core/utils/tamano-pagina';
import { OfflineService } from '../../core/offline/offline.service';
import { isOfflinePending, pendingMessage } from '../../core/offline/offline-policy';
import { Paginacion } from '../../core/models/paginacion.model';
import { inicialesCliente } from '../../core/utils/iniciales-cliente';
import { AuthService } from '../../core/auth/auth.service';
import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Client, ClientFormData } from '../../core/models/client.model';
import { ClientService } from '../../core/services/client.service';
import { ToastService } from '../../core/services/toast.service';
import { apiErrorMessage } from '../../core/utils/http-error';
import { urlPage, urlParam } from '../../core/utils/url-state';
import { normalize } from '../../core/utils/text.utils';
import { ClientFormModal } from '../../shared/components/client-form-modal/client-form-modal';
import { pageMinHeight } from '../../shared/components/pagination/page-min-height';
import { Pagination } from '../../shared/components/pagination/pagination';

@Component({
  selector: 'app-clients',
  imports: [SyncIndicator, RouterLink, ClientFormModal, Pagination],
  templateUrl: './clients.html',
  styleUrl: './clients.css',
})
export class Clients  {
  protected readonly inicialesCliente = inicialesCliente;
  protected readonly access = inject(AuthService);
  private readonly clientService = inject(ClientService);
  private readonly offline=inject(OfflineService);
  private readonly toast = inject(ToastService);

  protected readonly loading = signal(true);
  /** Búsqueda y página se guardan en la URL (?buscar=&pagina=) para conservarlas al volver del detalle. */
  protected readonly search = urlParam('buscar', '');
  protected readonly newClientModalOpen = signal(false);
  protected readonly editingClient = signal<Client | null>(null);

  protected readonly page = urlPage('pagina', this.search);
  protected readonly preferenciaPagina = preferenciaTamanoPagina('clientes');
  protected readonly pageSize = this.preferenciaPagina.tamano;
  protected readonly pagedClients = signal<Client[]>([]);
  protected readonly pendingClients=computed(()=>{
    if(this.page()!==1||!this.access.canView('clientes'))return [];
    const query=normalize(this.search().trim()), known=new Set(this.pagedClients().map(c=>c.cedula));
    return this.offline.pending().filter(row=>row.path==='/clientes').map(row=>({
      key:row.key,issue:row.issue,
      name:String(row.body['nombre_completo']??''),doc:String(row.body['cedula']??''),
      email:String(row.body['correo']??''),phone:String(row.body['telefono']??''),
    })).filter(c=>!known.has(c.doc)&&[c.name,c.doc,c.email,c.phone].some(v=>normalize(v).includes(query))).reverse();
  });
  protected readonly paginacion = signal<Paginacion|null>(null);
  private readonly recarga = signal(0);
  private readonly cardsGrid = viewChild<ElementRef<HTMLElement>>('cardsGrid');
  protected readonly gridMinHeight = pageMinHeight({list:this.cardsGrid,itemSelector:':scope > .card',pageSize:this.pageSize,items:this.pagedClients});
  constructor(){
    effect(onCleanup=>{
      const pagina=this.page(),porPagina=this.pageSize(),buscar=this.search().trim().slice(0,100);
      this.recarga();
      this.offline.clientSync();
      this.loading.set(true);
      let vigente=true;
      const timer=setTimeout(async ()=>{
        try {
          const r=await this.clientService.consultarPagina({pagina,porPagina,buscar});
          if(!vigente)return;
          this.pagedClients.set(r.items);this.paginacion.set(r.paginacion);
          if(r.paginacion.paginaActual!==pagina)this.page.set(r.paginacion.paginaActual);
        } catch(err) {
          if(vigente){this.pagedClients.set([]);this.paginacion.set(null);this.toast.error(apiErrorMessage(err,'No se pudieron cargar los clientes'));}
        } finally {if(vigente)this.loading.set(false);}
      },200);
      onCleanup(()=>{vigente=false;clearTimeout(timer);});
    });
  }

  protected async createClient(data: ClientFormData): Promise<void> {
    try {
      const client = await this.clientService.create(data);
      this.newClientModalOpen.set(false);
      this.page.set(1);
      this.recarga.update(n=>n+1);
      this.toast.success(`Cliente ${client.name} creado.`);
    } catch (err) {
      if(isOfflinePending(err)){
        this.newClientModalOpen.set(false);
        this.search.set('');
        this.page.set(1);
        this.toast.success(pendingMessage);
        return;
      }
      this.toast.error(apiErrorMessage(err, 'No se pudo crear el cliente'));
    }
  }

  protected async updateClient(data: ClientFormData): Promise<void> {
    const client = this.editingClient();
    if (!client) return;
    try {
      await this.clientService.update(client.id, data);
      this.editingClient.set(null);
      this.recarga.update(n=>n+1);
      this.page.set(1);
      this.recarga.update(n=>n+1);
      this.toast.success('Cliente actualizado.');
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo actualizar el cliente'));
    }
  }
}
