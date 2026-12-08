import { inicialesCliente } from '../../core/utils/iniciales-cliente';
import { EncabezadoHistorial } from '../../shared/components/encabezado-historial/encabezado-historial';
import { DateHolidaysDirective } from '../../shared/components/date-picker-dialog/date-holidays.directive';
import { HistorialCompras } from '../../shared/components/historial-compras/historial-compras';
import { RepairPaymentPanel } from '../../shared/components/repair-payment-panel/repair-payment-panel';
import { BajaTrabajo } from '../../shared/components/baja-trabajo/baja-trabajo';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { DatePipe, Location } from '@angular/common';
import { afterNextRender, Component, ElementRef, Injector, OnInit, computed, inject, input, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Client, ClientFormData } from '../../core/models/client.model';
import { DEFAULT_PAYMENT_METHOD, PAYMENT_METHODS, Payment, PaymentMethod, Repair, RepairStatus } from '../../core/models/repair.model';
import { ClientService } from '../../core/services/client.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { PaymentService } from '../../core/services/payment.service';
import { RepairService } from '../../core/services/repair.service';
import { ToastService } from '../../core/services/toast.service';
import { fromDateKey } from '../../core/utils/date.utils';
import { apiErrorMessage } from '../../core/utils/http-error';
import { urlPage, urlParam } from '../../core/utils/url-state';
import { ClientFormModal } from '../../shared/components/client-form-modal/client-form-modal';
import { NewRepairModal } from '../../shared/components/new-repair-modal/new-repair-modal';
import { pageMinHeight } from '../../shared/components/pagination/page-min-height';
import { Pagination, paginate } from '../../shared/components/pagination/pagination';
import { PaymentEditModal } from '../../shared/components/payment-edit-modal/payment-edit-modal';
import { PaymentMethodSelector } from '../../shared/components/payment-method-selector/payment-method-selector';
import { StatusBadge } from '../../shared/components/status-badge/status-badge';
import { CopCurrencyPipe } from '../../shared/pipes/cop-currency.pipe';
import { Time12Pipe } from '../../shared/pipes/time12.pipe';

/** Arreglos por página en el historial del cliente. */
const HISTORY_PAGE_SIZE = 5;

@Component({
  selector: 'app-client-detail',
  imports: [DateHolidaysDirective, HistorialCompras, EncabezadoHistorial, RepairPaymentPanel, BajaTrabajo, RouterLink, DatePipe, CopCurrencyPipe, Time12Pipe, StatusBadge, PaymentMethodSelector, PaymentEditModal, ClientFormModal, NewRepairModal, Pagination],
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
  private readonly router = inject(Router);

  /** Se llegó desde otra pantalla de la app: "Volver" regresa a ella tal como estaba (página, búsqueda). */
  private readonly cameFromApp = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation())?.previousNavigation;
  /** La URL ya trae la página del historial (p. ej. al recargar): se respeta en vez de calcularla. */
  private readonly pageFromUrl = inject(ActivatedRoute).snapshot.queryParamMap.has('pagina');

  /** Parámetro de ruta :id (enlazado con withComponentInputBinding). */
  readonly id = input.required<string>();
  /** ?arreglo=ID (viene de "Entregar" en Arreglos): ese arreglo se abre al cargar. */
  readonly arreglo = input<string>();
  readonly venta = input<string>();
  readonly saldo = input<string>();
  protected readonly compras = viewChild<HistorialCompras>('comprasCliente');
  private readonly injector = inject(Injector);

  protected readonly fromDateKey = fromDateKey;
  protected readonly loading = signal(true);
  protected readonly client = signal<Client | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const [client] = await Promise.all([
        this.clientService.fetchById(Number(this.id())),
        this.repairService.load({cliente:this.id()}),
      ]);
      this.client.set(client);
      if (this.venta()==='1' && this.access.canManage('pedidos')) {
        afterNextRender(() => this.compras()?.abrirVenta(), {injector:this.injector});
      }
      // Si viene de "Entregar", se abre ese arreglo; si no, igual que en la maqueta,
      // el primer arreglo aún no entregado.
      const requested = this.clientRepairs().find((r) => r.id === Number(this.arreglo()));
      const toOpen = requested ?? this.clientRepairs().find((r) => r.status !== 'entregado' && r.status !== 'dado_de_baja');
      if (toOpen) {
        if (requested || !this.pageFromUrl) this.showPageOf(toOpen);
        this.expand(toOpen);
      }
      if (requested) {
        setTimeout(() => document.getElementById(`repair-${requested.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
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
    this.searchId.set('');
    this.statusFilter.set('all');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.showPageOf(repair);
    this.expand(repair);
    setTimeout(() => document.getElementById(`repair-${repair.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  // ---------- Editar cliente ----------
  protected readonly editOpen = signal(false);

  protected async updateClient(data: ClientFormData): Promise<void> {
    const client = this.client();
    if (!client) return;
    try {
      this.client.set(await this.clientService.update(client.id, data));
      this.editOpen.set(false);
      this.toast.success('Cliente actualizado.');
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo actualizar el cliente'));
    }
  }

  protected readonly clientRepairs = computed(() =>
    this.repairService
      .repairs()
      .filter((r) => r.clientId === Number(this.id()))
      .sort((a, b) => (b.deliveryDate ?? b.receivedDate).localeCompare(a.deliveryDate ?? a.receivedDate) || Math.abs(b.id) - Math.abs(a.id)),
  );

  // ---------- Saldo pendiente ----------
  protected readonly arreglosConSaldo = computed(() =>
    this.clientRepairs().filter(r => r.saldoConocido && r.balance > 0));
  protected readonly pedidoSaldo = computed(() => /^pedido-\d+$/.test(this.saldo() ?? '')
    ? this.saldo()!.slice('pedido-'.length) : null);
  protected verArreglosConSaldo(): void {
    this.statusFilter.set('all');
    this.searchId.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    const arreglo=this.arreglosConSaldo()[0];
    if(arreglo){this.showPageOf(arreglo);this.expand(arreglo);}
    afterNextRender(()=>document.getElementById(arreglo ? 'repair-'+arreglo.id : 'history')?.scrollIntoView({block:'start'}),
      {injector:this.injector});
  }
  protected readonly stats = computed(() => {
    const repairs = this.clientRepairs();
    const arreglosConSaldo = this.arreglosConSaldo();
    const arreglos = arreglosConSaldo.reduce((sum, r) => sum + Math.round(r.balance * 100), 0);
    const canViewVentas = this.access.canView('pedidos');
    const compras = this.compras();
    const saldo = canViewVentas ? compras?.saldoVentas() : null;
    const ventas = saldo ? Math.round(Number(saldo.pendiente) * 100) : null;
    const porConciliar = repairs.some(r => !r.saldoConocido) || Number(saldo?.porConciliar ?? 0) > 0;
    return {
      cantidadArreglos: arreglosConSaldo.length, cantidadPedidos: saldo?.cantidad ?? null,
      arreglos: arreglos / 100, ventas: ventas === null ? null : ventas / 100,
      pending: (arreglos + (ventas ?? 0)) / 100, canViewVentas, porConciliar,
      totalDisponible: !canViewVentas || ventas !== null,
      cargandoVentas: canViewVentas && (!compras || compras.cargandoSaldoVentas()),
    };
  });

  // ---------- Filtros ----------
  // Filtros y página del historial en la URL, para conservarlos al recargar o volver.
  protected readonly searchId = urlParam('buscar', '');
  protected readonly statusFilter = urlParam<RepairStatus | 'all'>('estado', 'all', ['all', 'pendiente', 'en_proceso', 'listo', 'entregado', 'dado_de_baja']);
  protected readonly dateFrom = urlParam('desde', '');
  protected readonly dateTo = urlParam('hasta', '');

  protected readonly filteredRepairs = computed(() => {
    const term = this.searchId().trim().toLowerCase();
    const status = this.statusFilter();
    const from = this.dateFrom();
    const to = this.dateTo();
    return this.clientRepairs().filter(
      (r) =>
        (!term || r.code.toLowerCase().includes(term) || String(r.id).includes(term)) &&
        (status === 'all' || r.status === status) &&
        (!from || r.receivedDate >= from) &&
        (!to || r.receivedDate <= to),
    );
  });

  // ---------- Paginación del historial ----------
  protected readonly historyPageSize = HISTORY_PAGE_SIZE;
  /** Vuelve a la página 1 cada vez que cambia algún filtro. */
  protected readonly historyPage = urlPage('pagina', () => [this.searchId(), this.statusFilter(), this.dateFrom(), this.dateTo()]);
  protected readonly pagedRepairs = computed(() => paginate(this.filteredRepairs(), this.historyPage(), HISTORY_PAGE_SIZE));

  private readonly historyList = viewChild<ElementRef<HTMLElement>>('historyList');
  /** Alto de una página completa del historial (medido con arreglos cerrados): no se encoge al filtrar (0 en celular). */
  protected readonly historyMinHeight = pageMinHeight({
    list: this.historyList,
    itemSelector: ':scope > .repair-item:not(:has(.expanded-panel))',
    pageSize: () => HISTORY_PAGE_SIZE,
    items: this.pagedRepairs,
  });

  /** Cambia a la página donde está ese arreglo (al abrirlo desde otra pantalla o al crearlo). */
  private showPageOf(repair: Repair): void {
    const index = this.filteredRepairs().findIndex((r) => r.id === repair.id);
    if (index >= 0) this.historyPage.set(Math.floor(index / HISTORY_PAGE_SIZE) + 1);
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
    return payment ? (this.clientRepairs().find((r) => r.id === payment.repairId) ?? null) : null;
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
    return this.canWorkOnRepair(repair) && repair.status !== 'pendiente' &&
      repair.saldoConocido && repair.balance > 0;
  }

  protected async advancePendingRepair(repair: Repair, status: 'en_proceso' | 'listo'): Promise<void> {
    if (this.busy() || !this.canWorkOnRepair(repair) || repair.status !== 'pendiente') return;
    this.busy.set(true);
    try {
      const { email } = await this.repairService.changeStatus(repair.id, status);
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

  /** Saldar el arreglo y registrar su entrega es una sola operación. */
  protected async registerPayment(repair: Repair): Promise<void> {
    if (this.busy() || !this.canRegisterPayment(repair)) return;
    const method = this.paymentMethod();
    if (!method) {
      this.toast.error('Selecciona el método de pago.');
      return;
    }
    const amount = repair.balance;
    const methodLabel = PAYMENT_METHODS.find((m) => m.value === method)?.label ?? method;
    const ok = await this.confirm.ask({
      title: 'Registrar pago',
      message: `¿Registrar el saldo de $${amount.toLocaleString('es-CO')} en ${methodLabel} y marcar el arreglo como entregado?`,
      confirmLabel: 'Registrar y entregar',
      tone: 'warning',
    });
    if (!ok || this.busy()) return;
    this.busy.set(true);
    try {
      const payment = await this.paymentService.create(repair.id, amount, method);
      if (this.expandedId() === repair.id) {
        this.payments.update((list) => [...list.filter(p => p.id !== payment.id), payment]);
        this.paymentMethod.set(DEFAULT_PAYMENT_METHOD);
      }
      this.toast.success(`Pago registrado. ${repair.code} quedó entregado.`);
    } catch (err) {
      // El backend valida que el monto no supere el saldo pendiente.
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
