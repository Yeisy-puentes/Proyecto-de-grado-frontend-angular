import { isOfflinePending, pendingMessage } from '../../core/offline/offline-policy';
import { preferenciaTamanoPagina } from '../../core/utils/tamano-pagina';
import { EditarPrecio } from '../../shared/components/editar-precio/editar-precio';
import { inicialesCliente } from '../../core/utils/iniciales-cliente';
import { DateHolidaysDirective } from '../../shared/components/date-picker-dialog/date-holidays.directive';
import { HistorialCompras } from '../../shared/components/historial-compras/historial-compras';
import { RepairPaymentPanel } from '../../shared/components/repair-payment-panel/repair-payment-panel';
import { BajaTrabajo } from '../../shared/components/baja-trabajo/baja-trabajo';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DatePipe, Location } from '@angular/common';
import { afterNextRender, Component, ElementRef, Injector, OnInit, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Client, ClientFormData } from '../../core/models/client.model';
import { DEFAULT_PAYMENT_METHOD, PAYMENT_METHODS, Payment, PaymentMethod, Repair, RepairStatus } from '../../core/models/repair.model';
import { ClientService } from '../../core/services/client.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { PaymentService } from '../../core/services/payment.service';
import { RepairService, ResumenArreglos } from '../../core/services/repair.service';
import { ToastService } from '../../core/services/toast.service';
import { fromDateKey } from '../../core/utils/date.utils';
import { apiErrorMessage } from '../../core/utils/http-error';
import { urlPage, urlParam } from '../../core/utils/url-state';
import { ClientFormModal } from '../../shared/components/client-form-modal/client-form-modal';
import { NewRepairModal } from '../../shared/components/new-repair-modal/new-repair-modal';
import { pageMinHeight } from '../../shared/components/pagination/page-min-height';
import { Pagination } from '../../shared/components/pagination/pagination';
import { PaymentEditModal } from '../../shared/components/payment-edit-modal/payment-edit-modal';
import { PaymentMethodSelector } from '../../shared/components/payment-method-selector/payment-method-selector';
import { StatusBadge } from '../../shared/components/status-badge/status-badge';
import { OfflineService } from '../../core/offline/offline.service';
import { SyncIndicator } from '../../shared/components/sync-indicator';
import { referenceForRepair } from '../../core/offline/local-repairs';
import { CopCurrencyPipe } from '../../shared/pipes/cop-currency.pipe';
import { Time12Pipe } from '../../shared/pipes/time12.pipe';

const ORDER_STATUS = { Pendiente: 'pendiente', 'En confección': 'en_proceso', Listo: 'listo' } as const;
type PedidoActivo = {
  id: string; numero: string; producto: string; estado: keyof typeof ORDER_STATUS;
  modalidad: 'talla' | 'a_medida' | null; prevista: string | null; hora: string | null;
};
type PedidosActivosResponse = { pedidos: PedidoActivo[]; total: number; pagina: number };

@Component({
  selector: 'app-client-detail',
  imports: [SyncIndicator, EditarPrecio, DateHolidaysDirective, HistorialCompras, RepairPaymentPanel, BajaTrabajo, RouterLink, DatePipe, CopCurrencyPipe, Time12Pipe, StatusBadge, PaymentMethodSelector, PaymentEditModal, ClientFormModal, NewRepairModal, Pagination],
  templateUrl: './client-detail.html',
  styleUrl: './client-detail.css',
})
export class ClientDetail implements OnInit {
  protected aplicarBaja(id:number):void { this.repairService.reflejarBaja(id); }
  protected readonly access = inject(AuthService);
  private readonly clientService = inject(ClientService);
  private readonly repairService = inject(RepairService);
  private readonly paymentService = inject(PaymentService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly location = inject(Location);
  private readonly http = inject(HttpClient, { optional: true });
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** Se llegó desde otra pantalla de la app: "Volver" regresa a ella tal como estaba (página, búsqueda). */
  private readonly cameFromApp = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation())?.previousNavigation;

  /** Parámetro de ruta :id (enlazado con withComponentInputBinding). */
  readonly id = input.required<string>();
  /** ?arreglo=ID (viene de "Entregar" en Arreglos): ese arreglo se abre al cargar. */
  readonly arreglo = input<string>();
  private readonly offline=inject(OfflineService);
  protected readonly arreglosLocalesActivos=computed(()=>this.pendingRepairs().filter(r=>r.status!=='entregado'&&r.status!=='dado_de_baja').map(r=>this.offline.localRepairView(r)));
  protected readonly exactoLocal=signal<string|null>(null);
  private readonly localOperation=computed(()=>/^local-([0-9a-f]{32})$/.exec(this.id())?.[1]??null);
  protected readonly pendingRepairs=computed(()=>{
    const cliente=this.client(),op=this.localOperation();
    return this.offline.pendingRepairs().filter(r=>op?r.clientOperation===op:r.clientId===cliente?.id);
  });
  protected readonly historyPending=computed(()=>{
    const seleccionado=this.exactoLocal();
    if(seleccionado)return this.pendingRepairs().filter(r=>r.key.split(':').at(-1)===seleccionado.slice(6));
    if(this.historyPage()!==1||this.exacto()!==null)return [];
    const status=this.statusFilter();
    const buscado=this.searchId().trim().replace(/^#?R?/i,'').replace(/^0+(?=\d)/,'');
    const desde=this.dateFrom(),hasta=this.dateTo();
    return this.pendingRepairs().filter(r=>(!buscado||r.number?.includes(buscado))&&(status==='all'||r.status===status)&&(!desde||r.receivedDate>=desde)&&(!hasta||r.receivedDate<=hasta)
      &&(!this.conSaldo()||r.amount>r.deposit));
  });
  readonly venta = input<string>();
  readonly saldo = input<string>();
  protected readonly compras = viewChild<HistorialCompras>('comprasCliente');
  private readonly injector = inject(Injector);

  protected readonly fromDateKey = fromDateKey;
  protected readonly invertirHistorial = (abierto: boolean) => !abierto;
  protected readonly historialArreglosAbierto = signal(false);
  protected readonly historialVentasAbierto = signal(false);
  protected readonly arreglosActivosVisibles = signal<Repair[]>([]);
  protected readonly paginaArreglosActivos = signal(1);
  protected readonly totalArreglosActivos = signal(0);
  protected readonly errorActivos = signal(false);
  protected readonly cargandoActivos = signal(true);
  private solicitudActivos = 0;
  protected async cargarArreglosActivos(pagina = this.paginaArreglosActivos()): Promise<void> {
    const solicitud = ++this.solicitudActivos;
    this.cargandoActivos.set(true);
    this.errorActivos.set(false);
    const cliente=this.client();
    if(!cliente||cliente.operacionLocal){
      this.arreglosActivosVisibles.set([]);this.totalArreglosActivos.set(0);this.cargandoActivos.set(false);return;
    }
    try {
      const r = await this.repairService.consultarPagina({
        id_cliente: cliente.id, vista: 'activos-cliente', pagina, porPagina: 5,
      });
      if (solicitud !== this.solicitudActivos) return;
      this.arreglosActivosVisibles.set(r.items);
      this.totalArreglosActivos.set(r.paginacion.totalRegistros);
      this.paginaArreglosActivos.set(r.paginacion.paginaActual);
    } catch {
      if (solicitud === this.solicitudActivos) this.errorActivos.set(true);
    } finally {
      if (solicitud === this.solicitudActivos) this.cargandoActivos.set(false);
    }
  }
  protected readonly pedidosActivos = signal<PedidoActivo[]>([]);
  protected readonly pedidosLocales=computed(()=>{
    const cliente=this.client();
    const ref=cliente?.operacionLocal?'local-'+cliente.operacionLocal:String(cliente?.id);
    return this.offline.pendingOrders().filter(p=>p.cliente_id===ref);
  });
  protected readonly totalPedidosActivos = signal(0);
  protected readonly paginaPedidosActivos = signal(1);
  protected readonly preferenciaPagina = preferenciaTamanoPagina('pedidos-activos');
  protected readonly tamanoPedidosActivos = this.preferenciaPagina.tamano;
  protected readonly cargandoPedidosActivos = signal(false);
  protected readonly errorPedidosActivos = signal(false);
  protected readonly estadoPedido = ORDER_STATUS;
  private solicitudPedidos = 0;

  protected async cargarPedidosActivos(pagina = 1): Promise<void> {
    const cliente=this.client();
    if (!this.access.canView('pedidos') || !this.http || !cliente || cliente.operacionLocal) return;
    const solicitud = ++this.solicitudPedidos;
    this.cargandoPedidosActivos.set(true);
    this.errorPedidosActivos.set(false);
    try {
      const r = await firstValueFrom(this.http.get<PedidosActivosResponse>(
        environment.apiUrl + '/pedidos-productos/clientes/' + cliente.id,
        { params: { activos: '1', pagina, porPagina: this.tamanoPedidosActivos() } },
      ));
      if (solicitud !== this.solicitudPedidos) return;
      this.pedidosActivos.set(r.pedidos.filter(p => Object.hasOwn(ORDER_STATUS, p.estado)));
      this.totalPedidosActivos.set(r.total);
      this.paginaPedidosActivos.set(r.pagina);
    } catch {
      if (solicitud === this.solicitudPedidos) this.errorPedidosActivos.set(true);
    } finally {
      if (solicitud === this.solicitudPedidos) this.cargandoPedidosActivos.set(false);
    }
  }

  protected abrirVenta(): void {
    this.historialVentasAbierto.set(true);
    afterNextRender(() => this.compras()?.abrirVenta(), { injector: this.injector });
  }

  protected verVentasConSaldo(): void {
    this.historialVentasAbierto.set(true);
    afterNextRender(() => this.compras()?.verPendientes(), { injector: this.injector });
  }

  protected abrirArregloDesdeResumen(repair: Repair): void {
    if(repair.local) this.abrirArregloLocal(referenceForRepair(repair));
    else this.abrirArregloExacto(repair.id);
  }
  private abrirArregloLocal(referencia:string):void {
    this.statusFilter.set('all');this.searchId.set('');this.dateFrom.set('');this.dateTo.set('');this.conSaldo.set(false);
    this.ultimoLocalAbierto=null;
    this.exacto.set(null);this.exactoLocal.set(referencia);this.historyPage.set(1);this.historialArreglosAbierto.set(true);
    const local=this.pendingRepairs().find(r=>r.key.split(':').at(-1)===referencia.slice(6));
    if(local){this.ultimoLocalAbierto=referencia;this.enfocarArregloLocal(this.offline.localRepairView(local));}
  }
  private enfocarArregloLocal(repair:Repair):void {
    void this.expand(repair);
    afterNextRender(()=>document.getElementById('repair-'+repair.id)?.scrollIntoView?.({block:'start'}),{injector:this.injector});
  }
  private abrirArregloExacto(id: number): void {
    this.exactoLocal.set(null);
    this.statusFilter.set('all');
    this.searchId.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.conSaldo.set(false);
    this.exacto.set(id);
    this.historyPage.set(1);
    this.historialArreglosAbierto.set(true);
  }
  protected async refrescarPrecio(id: number): Promise<void> {
    try { await this.repairService.refresh(id); }
    catch (error) { this.toast.error(apiErrorMessage(error, 'El precio se guardó. Recarga para ver el nuevo saldo.')); }
  }

  protected readonly loading = signal(true);
  protected readonly client = signal<Client | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const op=this.localOperation();
      this.client.set(op?await this.clientService.fetchLocal(op):await this.clientService.fetchById(Number(this.id())));
      if(op && !this.client()?.operacionLocal) this.openOfficialClient(this.client()!.id);
      if (this.pedidoSaldo() || this.route.snapshot.fragment === 'compras-cliente') this.historialVentasAbierto.set(true);
      if (this.route.snapshot.fragment === 'history') this.historialArreglosAbierto.set(true);
      if (this.venta()==='1' && this.access.canManage('pedidos')) this.abrirVenta();
      const ref=this.arreglo()??'';
      if(/^local-[0-9a-f]{32}$/.test(ref))this.abrirArregloLocal(ref);
      else {
        const requested=Number(ref);
        if(Number.isSafeInteger(requested)&&requested>0)this.abrirArregloExacto(requested);
      }
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo cargar el cliente'));
    } finally {
      this.loading.set(false);
    }
  }

  /** Vuelve atrás en el historial (conserva la página de la lista); si se abrió directo, va a /clientes. */
  protected readonly inicialesCliente = inicialesCliente;

  protected goBack(): void {
    if (this.cameFromApp) this.location.back();
    else this.router.navigate(['/clientes']);
  }

  // ---------- Nuevo arreglo (modal en esta misma página) ----------
  protected readonly newRepairOpen = signal(false);

  /** Al registrarlo, se limpia el filtro y se abre el arreglo nuevo en el historial. */
  protected onRepairCreated(repair: Repair): void {
    this.newRepairOpen.set(false);
    this.abrirArregloExacto(repair.id);
  }

  // ---------- Editar cliente ----------
  protected onRepairQueued(operacion?:string): void {
    if(operacion&&/^[0-9a-f]{32}$/.test(operacion)){this.abrirArregloLocal('local-'+operacion);return;}
    this.exacto.set(null);this.exactoLocal.set(null);this.conSaldo.set(false);this.statusFilter.set('all');this.searchId.set('');
    this.dateFrom.set('');this.dateTo.set('');this.historyPage.set(1);this.historialArreglosAbierto.set(true);
  }

  private openOfficialClient(id:number):void {
    void this.router.navigate(['/clientes',id],{replaceUrl:true,queryParamsHandling:'preserve',preserveFragment:true});
  }

  protected readonly editOpen = signal(false);

  protected async updateClient(data: ClientFormData): Promise<void> {
    const client = this.client();
    if (!client) return;
    try {
      this.client.set(client.operacionLocal ? await this.clientService.updateLocal(client.operacionLocal,data) : await this.clientService.update(client, data));
      this.editOpen.set(false);
      this.toast.success('Cliente actualizado.');
    } catch (err) {
      this.toast.error(apiErrorMessage(err, err instanceof Error?err.message:'No se pudo actualizar el cliente'));
    }
  }

  protected readonly pedidoSaldo = computed(() => /^pedido-\d+$/.test(this.saldo() ?? '')
    ? this.saldo()!.slice('pedido-'.length) : null);
  protected verArreglosConSaldo(): void {
    this.historialArreglosAbierto.set(true);
    this.statusFilter.set('all');
    this.searchId.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.exacto.set(null);
    this.exactoLocal.set(null);
    this.conSaldo.set(true);
    this.historyPage.set(1);
    afterNextRender(()=>document.getElementById('history')?.scrollIntoView?.({block:'start'}), {injector:this.injector});
  }
  protected readonly resumenArreglos = signal<ResumenArreglos | null>(null);
  private solicitudResumen = 0;
  private async cargarResumen(cliente: string): Promise<void> {
    const solicitud = ++this.solicitudResumen;
    try {
      const r = await this.repairService.consultarPagina({ id_cliente: cliente, vista: 'resumen-cliente', pagina: 1, porPagina: 1 });
      if (solicitud === this.solicitudResumen) this.resumenArreglos.set(r.resumen ?? null);
    } catch {
      if (solicitud === this.solicitudResumen) this.resumenArreglos.set(null);
    }
  }
  protected readonly esClienteLocal=computed(()=>!!this.client()?.operacionLocal);
  protected readonly stats = computed(() => {
    const resumen = this.resumenArreglos();
    const local=this.pendingRepairs().filter(r=>!r.issue&&r.status!=='dado_de_baja'&&r.amount>r.deposit);
    const arreglos = Math.round(Number(resumen?.pendiente ?? 0) * 100)+local.reduce((sum,r)=>sum+Math.round((r.amount-r.deposit)*100),0);
    const provisional=!!this.client()?.operacionLocal;
    const canViewVentas = this.access.canView('pedidos');
    const compras = this.compras();
    const saldo = canViewVentas ? compras?.saldoVentas() : null;
    const ventas = saldo ? Math.round(Number(saldo.pendiente) * 100) : provisional ? 0 : null;
    const porConciliar = Number(resumen?.porConciliar ?? 0) > 0 || Number(saldo?.porConciliar ?? 0) > 0;
    return {
      cantidadArreglos: Number(resumen?.cantidad ?? 0)+local.length, cantidadPedidos: saldo?.cantidad ?? (provisional?0:null),
      arreglos: arreglos / 100, ventas: ventas === null ? null : ventas / 100,
      pending: (arreglos + (ventas ?? 0)) / 100, canViewVentas, porConciliar,
      totalDisponible: (provisional||resumen !== null) && (!canViewVentas || ventas !== null),
      cargandoVentas: canViewVentas && !provisional && (!compras || compras.cargandoSaldoVentas()),
    };
  });

  // ---------- Filtros ----------
  // Filtros y página del historial en la URL, para conservarlos al recargar o volver.
  protected readonly searchId = urlParam('buscar', '');
  protected readonly statusFilter = urlParam<RepairStatus | 'all'>('estado', 'all', ['all', 'pendiente', 'en_proceso', 'listo', 'entregado', 'dado_de_baja']);
  protected readonly dateFrom = urlParam('desde', '');
  protected readonly dateTo = urlParam('hasta', '');

  protected readonly exacto = signal<number | null>(null);
  protected readonly conSaldo = signal(false);
  protected readonly preferenciaHistorial = preferenciaTamanoPagina('historial-arreglos');
  protected readonly historyPageSize = this.preferenciaHistorial.tamano;
  protected readonly historyPage = urlPage('pagina', () => [this.searchId(), this.statusFilter(), this.dateFrom(), this.dateTo(), this.exacto(), this.conSaldo(), this.historyPageSize()]);
  protected readonly pagedRepairs = signal<Repair[]>([]);
  protected readonly historialConEstado=computed(()=>[...this.historyPending().map(r=>this.offline.localRepairView(r)),
    ...(this.exactoLocal()?[]:this.pagedRepairs().map(r=>this.offline.projectRepairState(r)))]);
  protected readonly activosConEstado=computed(()=>[...this.arreglosLocalesActivos(),
    ...(!this.cargandoActivos()&&!this.errorActivos()?this.arreglosActivosVisibles().map(r=>this.offline.projectRepairState(r)):[])]);
  protected readonly historyTotal = signal(0);
  protected readonly historyActual = signal(1);
  protected readonly historyLoading = signal(false);
  protected readonly historyError = signal(false);
  private readonly reintento = signal(0);
  private solicitudHistorial = 0;
  private ultimoLocalAbierto: string|null=null;
  protected recargarHistorial(): void { this.reintento.update(n => n + 1); }
  protected limpiarFiltroEspecial(): void { this.exacto.set(null); this.exactoLocal.set(null); this.conSaldo.set(false); }
  private readonly historyList = viewChild<ElementRef<HTMLElement>>('historyList');
  protected readonly historyMinHeight = pageMinHeight({
    list: this.historyList,
    itemSelector: ':scope > .repair-item:not(:has(.expanded-panel))',
    pageSize: this.historyPageSize,
    items: this.pagedRepairs,
  });

  constructor() {
    effect(()=>{
      const referencia=this.exactoLocal();
      if(!referencia)return;
      this.offline.repairSync();
      if(!this.client())return;
      const local=this.pendingRepairs().find(r=>r.key.split(':').at(-1)===referencia.slice(6));
      if(local)untracked(()=>{
        const repair=this.offline.localRepairView(local);
        if(this.ultimoLocalAbierto!==referencia){this.ultimoLocalAbierto=referencia;this.enfocarArregloLocal(repair);}
      });
      else void this.offline.repairIdForOperation(referencia.slice(6)).then(id=>{
        if(id&&this.exactoLocal()===referencia)this.abrirArregloExacto(id);
      }).catch(()=>{});
    });
    effect(()=>{
      this.offline.saleSync();
      if(this.client())untracked(()=>void this.cargarPedidosActivos(this.paginaPedidosActivos()));
    });
    effect(() => {
      this.offline.clientSync?.();
      const op=this.localOperation();
      if(!op||!this.client()?.operacionLocal)return;
      void this.offline.clientIdForOperation(op).then(async id=>{
        if(!id||this.localOperation()!==op)return;
        const oficial=await this.clientService.fetchById(id);
        if(this.localOperation()!==op)return;
        this.client.set(oficial);
        this.openOfficialClient(id);
      }).catch(()=>{});
    });
    effect(() => {
      const cliente = this.client();
      this.repairService.cambios();
      this.offline.repairSync();
      if (!cliente||cliente.operacionLocal) return;
      void this.cargarResumen(String(cliente.id));
    });
    effect(() => {
      const cliente = this.client();
      this.repairService.cambios();
      this.offline.repairSync();
      if (!cliente) return;
      // El método lee la página actual, pero cambiar de página nunca vuelve a cargar el resumen.
      untracked(() => void this.cargarArreglosActivos());
    });
    effect(onCleanup => {
      const cliente = this.client();
      const abierta = this.historialArreglosAbierto();
      this.repairService.cambios();
      this.offline.repairSync();
      this.reintento();
      if (!cliente || !abierta) return;
      if(cliente.operacionLocal||this.exactoLocal()){this.pagedRepairs.set([]);this.historyTotal.set(0);this.historyLoading.set(false);this.historyError.set(false);return;}
      const desde = this.dateFrom(), hasta = this.dateTo(), exacto = this.exacto();
      const params = {
        id_cliente: cliente.id, vista: 'historial', pagina: this.historyPage(), porPagina: this.historyPageSize(),
        estado: this.statusFilter(), q: this.searchId().trim(),
        ...(desde && { desde }), ...(hasta && { hasta }),
        ...(exacto !== null && { id_arreglo: exacto }), ...(this.conSaldo() && { conSaldo: '1' }),
      };
      const carga = ++this.solicitudHistorial;
      this.historyLoading.set(true);
      this.historyError.set(false);
      const timer = setTimeout(() => void this.cargarHistorial(params, carga, exacto), 180);
      onCleanup(() => { clearTimeout(timer); ++this.solicitudHistorial; });
    });
  }
  private async cargarHistorial(params: Record<string, string | number>, solicitud: number, exacto: number | null): Promise<void> {
    try {
      const r = await this.repairService.consultarPagina(params);
      if (solicitud !== this.solicitudHistorial) return;
      this.historyTotal.set(r.paginacion.totalRegistros);
      this.historyActual.set(r.paginacion.paginaActual);
      this.pagedRepairs.set(r.items);
      if (exacto !== null && r.items[0] && this.expandedId() !== exacto) {
        void this.expand(r.items[0]);
        afterNextRender(() => document.getElementById('repair-' + exacto)?.scrollIntoView?.({block:'start'}), { injector: this.injector });
      }
    } catch {
      if (solicitud === this.solicitudHistorial) this.historyError.set(true);
    } finally {
      if (solicitud === this.solicitudHistorial) this.historyLoading.set(false);
    }
  }

  // ---------- Panel expandido (pagos / entregar) ----------
  protected readonly expandedId = signal<number | null>(null);
  protected readonly payments = signal<Payment[]>([]);
  protected readonly paymentMethod = signal<PaymentMethod | null>(DEFAULT_PAYMENT_METHOD);
  protected readonly busy = signal(false);

  protected toggleExpanded(repair: Repair): void {
    if (this.expandedId() === repair.id) {
      this.expandedId.set(null);
    } else {
      this.expand(repair);
    }
  }

  private async expand(repair: Repair): Promise<void> {
    this.expandedId.set(repair.id);
    this.paymentMethod.set(DEFAULT_PAYMENT_METHOD);
    this.payments.set([]);
    if(repair.local)return; // El abono de alta aún forma parte del arreglo local, no de /pagos.
    try {
      const payments = await this.paymentService.getByRepair(repair.id);
      if (this.expandedId() === repair.id) this.payments.set(payments);
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudieron cargar los pagos'));
    }
  }

  // ---------- Editar / eliminar un pago ----------
  protected readonly editingPayment = signal<Payment | null>(null);
  protected readonly editingPaymentRepair = computed(() => {
    const payment = this.editingPayment();
    return payment ? (this.pagedRepairs().find((r) => r.id === payment.repairId) ?? null) : null;
  });

  /** Después de editar o eliminar, se recarga el historial del arreglo abierto. */
  protected async onPaymentSaved(): Promise<void> {
    const repairId = this.editingPayment()?.repairId;
    this.editingPayment.set(null);
    if (repairId === undefined) return;
    try {
      const payments = await this.paymentService.getByRepair(repairId);
      if (this.expandedId() === repairId) this.payments.set(payments);
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudieron cargar los pagos'));
    }
  }

  protected canWorkOnRepair(repair: Repair): boolean {
    return this.access.canManage('arreglos') && !repair.estadoVisible &&
      ['pendiente', 'en_proceso', 'listo'].includes(repair.status);
  }

  protected canRegisterPayment(repair: Repair): boolean {
    return !repair.local && this.access.canManage('arreglos') && !repair.estadoVisible &&
      ['en_proceso', 'listo', 'entregado'].includes(repair.status) &&
      repair.saldoConocido && repair.balance > 0;
  }

  protected async advancePendingRepair(repair: Repair, status: 'en_proceso' | 'listo'): Promise<void> {
    if (this.busy() || !this.canWorkOnRepair(repair) ||
        !(repair.status==='pendiente'||repair.status==='en_proceso'&&status==='listo')) return;
    this.busy.set(true);
    try {
      const { email } = await this.repairService.advanceStatus(repair, status);
      this.toast.success(`${repair.code} pasó a ${status === 'listo' ? 'Listo' : 'En Taller'}.`);
      if (email) {
        if (email.enviado) this.toast.info('Se notificó al cliente por correo.');
        else this.toast.info(`No se envió el correo: ${email.motivo ?? 'motivo desconocido'}.`);
      }
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo cambiar el estado'));
    } finally {
      this.busy.set(false);
    }
  }

  /** Saldar el arreglo registra la entrega solo si aún no se había entregado. */
  protected async registerPayment(repair: Repair): Promise<void> {
    if (this.busy() || !this.canRegisterPayment(repair)) return;
    const method = this.paymentMethod();
    if (!method) {
      this.toast.error('Selecciona el método de pago.');
      return;
    }
    const alreadyDelivered = repair.status === 'entregado';
    const amount = repair.balance;
    const methodLabel = PAYMENT_METHODS.find((m) => m.value === method)?.label ?? method;
    const ok = await this.confirm.ask({
      title: 'Registrar pago',
      message: alreadyDelivered
        ? `¿Registrar el saldo de $${amount.toLocaleString('es-CO')} en ${methodLabel}?`
        : `¿Registrar el saldo de $${amount.toLocaleString('es-CO')} en ${methodLabel} y marcar el arreglo como entregado?`,
      confirmLabel: alreadyDelivered ? 'Registrar pago' : 'Registrar y entregar',
      tone: 'warning',
    });
    if (!ok || this.busy()) return;
    this.busy.set(true);
    try {
      const payment = await this.paymentService.create(repair.id, amount, method, repair.balance);
      if (this.expandedId() === repair.id) {
        this.payments.update((list) => [...list.filter(p => p.id !== payment.id), payment]);
        this.paymentMethod.set(DEFAULT_PAYMENT_METHOD);
      }
      this.toast.success(alreadyDelivered
        ? `Pago registrado para ${repair.code}.`
        : `Pago registrado. ${repair.code} quedó entregado.`);
    } catch (err) {
      // El backend valida que el monto no supere el saldo pendiente.
      if (isOfflinePending(err)) { this.toast.success(pendingMessage); this.expandedId.set(null); return; }
      this.toast.error(apiErrorMessage(err, 'No se pudo registrar el pago'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async markDelivered(repair: Repair): Promise<void> {
    if (this.busy() || !this.canWorkOnRepair(repair) || repair.status === 'pendiente' || !repair.saldoConocido || repair.balance > 0) return;
    this.busy.set(true);
    try {
      await this.repairService.markDelivered(repair.id);
      this.expandedId.set(null);
      this.toast.success(`${repair.code} marcado como entregado.`);
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo actualizar el arreglo'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async notifyReady(repair: Repair): Promise<void> {
    this.busy.set(true);
    try {
      const result = await this.repairService.notifyReady(repair.id);
      result.enviado
        ? this.toast.success('Correo de "arreglo listo" enviado al cliente.')
        : this.toast.error(`No se envió el correo: ${result.motivo ?? 'motivo desconocido'}.`);
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo enviar la notificación'));
    } finally {
      this.busy.set(false);
    }
  }
}
