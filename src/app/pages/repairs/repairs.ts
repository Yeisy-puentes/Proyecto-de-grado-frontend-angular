import { SyncIndicator } from '../../shared/components/sync-indicator';
import { OfflineService } from '../../core/offline/offline.service';
import { normalizeLocalRepair } from '../../core/offline/local-repairs';
import { isOfflinePending, pendingMessage } from '../../core/offline/offline-policy';
import { preferenciaTamanoPagina } from '../../core/utils/tamano-pagina';
import { Paginacion } from '../../core/models/paginacion.model';
import { EditarPrecio } from '../../shared/components/editar-precio/editar-precio';
import { inicialesCliente } from '../../core/utils/iniciales-cliente';
import { HORA_ENTREGA_SUGERIDA, siguienteDiaHabil } from '../../core/utils/calendario-colombia';
import { DateHolidaysDirective } from '../../shared/components/date-picker-dialog/date-holidays.directive';
import { BajaTrabajo } from '../../shared/components/baja-trabajo/baja-trabajo';
import { AuthService } from '../../core/auth/auth.service';
import { DatePipe } from '@angular/common';
import { Component, ElementRef, OnDestroy, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Client, ClientFormData } from '../../core/models/client.model';
import {
  DEFAULT_PAYMENT_METHOD,
  PAYMENT_METHODS,
  Payment,
  PaymentMethod,
  REPAIR_STATUSES,
  Repair,
  RepairFormData,
  mapPayment,
  RepairStatus,
  STATUS_LABELS,
} from '../../core/models/repair.model';
import { ClientService } from '../../core/services/client.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { PaymentService } from '../../core/services/payment.service';
import { EmailNotification, RepairService } from '../../core/services/repair.service';
import { ToastService } from '../../core/services/toast.service';
import { fromDateKey, todayKey } from '../../core/utils/date.utils';
import { apiErrorMessage } from '../../core/utils/http-error';
import { urlPage, urlParam } from '../../core/utils/url-state';
import { ClientFormModal } from '../../shared/components/client-form-modal/client-form-modal';
import { DatePickerDialog } from '../../shared/components/date-picker-dialog/date-picker-dialog';
import { FieldError } from '../../shared/forms/field-error/field-error';
import { FormValidation } from '../../shared/forms/form-validation.directive';
import { Pagination } from '../../shared/components/pagination/pagination';
import { PaymentEditModal } from '../../shared/components/payment-edit-modal/payment-edit-modal';
import { PaymentMethodSelector } from '../../shared/components/payment-method-selector/payment-method-selector';
import { SelectDropdown, SelectOption } from '../../shared/components/select-dropdown/select-dropdown';
import { StatusBadge } from '../../shared/components/status-badge/status-badge';
import { CopCurrencyPipe } from '../../shared/pipes/cop-currency.pipe';
import { Time12Pipe } from '../../shared/pipes/time12.pipe';

type StatusFilter = RepairStatus | 'all';

const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Minúsculas, sin tildes y con separadores unificados: "30 Sept, 2026" -> "30 sept 2026". */
function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[,.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fechaBusqueda(valor:string):string|null {
  const texto=normalizeSearch(valor);
  let y='',m='',d='';
  const iso=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(texto);
  const normal=/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?$/.exec(texto);
  const nombre=/^(\d{1,2})\s+(?:de\s+)?([a-z]+)(?:\s+(?:de\s+)?(\d{4}))?$/.exec(texto);
  if(iso)[,y,m,d]=iso;
  else if(normal){[,d,m,y]=normal;y||=todayKey().slice(0,4);}
  else if(nombre){[,d,,y]=nombre;y||=todayKey().slice(0,4);m=String(MONTH_NAMES.findIndex(n=>nombre[2].length>=3&&n.startsWith(nombre[2]))+1);}
  else return null;
  const key=`${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
  const stamp=new Date(key+'T00:00:00Z');
  return !isNaN(stamp.getTime())&&stamp.toISOString().slice(0,10)===key?key:null;
}

/** Hora de entrega que se propone por defecto (5:30 p. m.); se puede cambiar en el formulario. */

interface RepairForm extends Omit<RepairFormData, 'clientId'> {
  /** Abono inicial (solo al crear; luego los pagos se registran en el detalle del cliente). */
  initialPayment: number;
  paymentMethod: PaymentMethod | null;
}

function emptyForm(): RepairForm {
  return {
    description: '',
    status: 'pendiente',
    deliveryDate: siguienteDiaHabil(),
    deliveryTime: HORA_ENTREGA_SUGERIDA,
    cost: 0,
    initialPayment: 0,
    paymentMethod: DEFAULT_PAYMENT_METHOD,
  };
}

import { MoneyInput } from '../../shared/forms/money-input.directive';

@Component({
  selector: 'app-repairs',
  imports: [SyncIndicator, EditarPrecio, DateHolidaysDirective, BajaTrabajo, FormsModule, RouterLink, DatePipe, CopCurrencyPipe, Time12Pipe, StatusBadge, PaymentMethodSelector, PaymentEditModal, ClientFormModal, FieldError, FormValidation, MoneyInput, Pagination, SelectDropdown, DatePickerDialog],
  templateUrl: './repairs.html',
  styleUrl: './repairs.css',
  host: {
    '(document:click)': 'closeStatusMenu()',
    '(document:keydown.escape)': 'onEscape()',
    '(window:resize)': 'closeStatusMenu()',
    '(window:wheel)': 'closeStatusMenu()',
  },
})
export class Repairs implements OnDestroy {
  protected readonly inicialesCliente = inicialesCliente;
  protected aplicarBaja(id:number):void { this.repairService.reflejarBaja(id); }
  protected readonly access = inject(AuthService);
  private readonly repairService = inject(RepairService);
  private readonly clientService = inject(ClientService);
  private readonly paymentService = inject(PaymentService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmService);

  protected readonly clients = this.clientService.clients;
  protected async refrescarPrecio(id: number): Promise<void> {
    try { await this.repairService.refresh(id); }
    catch (error) { this.toast.error(apiErrorMessage(error, 'El precio se guardó. Recarga para ver el nuevo saldo.')); }
  }

  protected readonly loading = signal(true);
  protected readonly fromDateKey = fromDateKey;
  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
  }

  // ---------- Filtros ----------
  // Búsqueda, filtro y página se guardan en la URL para conservarlos al volver de otra pantalla.
  protected readonly search = urlParam('buscar', '');
  protected readonly statusFilter = urlParam<StatusFilter>('estado', 'all', ['all', 'pendiente', 'en_proceso', 'listo', 'entregado', 'dado_de_baja']);

  protected readonly pillFilters: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: 'Todos' },
    { value: 'pendiente', label: 'Pendientes' },
    { value: 'en_proceso', label: 'En Taller' },
    { value: 'listo', label: 'Listos' },
    { value: 'entregado', label: 'Entregados' },
    {value:'dado_de_baja', label:'Dados de baja'},
  ];

  protected readonly page = urlPage('pagina', () => [this.search(), this.statusFilter()]);
  protected readonly preferenciaPagina = preferenciaTamanoPagina('arreglos');
  protected readonly pageSize = this.preferenciaPagina.tamano;
  protected readonly fillHeight = signal(0);
  protected readonly pagedRepairs = signal<Repair[]>([]);
  protected readonly filasConEstado=computed(()=>this.pagedRepairs().map(r=>this.offline.projectRepairState(r)));
  private readonly offline=inject(OfflineService);
  protected readonly pendingRepairs=computed(()=>{
    if(this.page()!==1)return [];
    const status=this.statusFilter();
    const term=normalizeLocalRepair(this.search()), date=this.searchDateKey();
    return this.offline.pendingRepairs().filter(r=>(status==='all'||r.status===status)&&(date?r.deliveryDate===date:(normalizeLocalRepair(r.clientName+' '+r.description+' '+(r.number??'')+' R'+(r.number??'')).includes(term))));
  });
  protected readonly filasVisibles=computed(()=>[...this.pendingRepairs().map(r=>this.offline.localRepairView(r)),...this.filasConEstado()]);
  protected readonly paginacion = signal<Paginacion|null>(null);
  protected readonly conteos = signal<Record<string,number>>({});
  private readonly clienteDetalle = signal<Client|null>(null);

  constructor(){
    effect(onCleanup=>{
      const term=this.search().trim(), estado=this.statusFilter(), pagina=this.page(), porPagina=this.pageSize();
      this.repairService.cambios();
      this.offline.repairSync();
      const fecha=fechaBusqueda(term);
      this.loading.set(true);
      let vigente=true;
      const timer=setTimeout(async ()=>{
        try {
          const r=await this.repairService.consultarPagina({pagina,porPagina,estado,...(fecha?{fecha}:{q:term.slice(0,100)})});
          if(!vigente)return;
          this.pagedRepairs.set(r.items);this.paginacion.set(r.paginacion);this.conteos.set(r.conteos);
          if(r.paginacion.paginaActual!==pagina)this.page.set(r.paginacion.paginaActual);
        } catch(error) {
          if(vigente){this.pagedRepairs.set([]);this.paginacion.set(null);this.conteos.set({});this.toast.error(apiErrorMessage(error,'No se pudieron cargar los arreglos'));}
        } finally { if(vigente)this.loading.set(false); }
      },200);
      onCleanup(()=>{vigente=false;clearTimeout(timer);});
    });
  }

  /** El calendario del buscador escribe la fecha elegida como dd/mm/aaaa. */
  protected onSearchDatePicked(value: string): void {
    if (!value) return;
    const [y, m, d] = value.split('-');
    this.search.set(`${d}/${m}/${y}`);
  }

  // ---------- Calendario del buscador ----------
  protected readonly datePickerOpen = signal(false);

  /** Si la búsqueda actual es una fecha dd/mm/aaaa, su clave yyyy-MM-dd (para abrir el calendario en ella). */
  protected readonly searchDateKey = computed(() => fechaBusqueda(this.search()));

  protected openDatePicker(): void {
    this.datePickerOpen.set(true);
  }

  protected onDateDialogSelected(key: string): void {
    this.datePickerOpen.set(false);
    this.onSearchDatePicked(key);
  }

  /** "Limpiar" del calendario: borra la búsqueda solo si es una fecha. */
  protected onDateDialogCleared(): void {
    this.datePickerOpen.set(false);
    if (this.searchDateKey()) this.search.set('');
  }

  /** Opciones del desplegable de celular: los mismos filtros que los botones, con su cantidad. */
  protected readonly statusOptions = computed<SelectOption<StatusFilter>[]>(() =>
    this.pillFilters.map((pill) => ({ ...pill, count: this.countByStatus(pill.value) })),
  );

  protected countByStatus(status: StatusFilter): number { return this.conteos()[status]??0; }

  protected lastMethod(repair: Repair): PaymentMethod | null {
    if (!repair.ultimoMetodo) return null;
    return mapPayment({id_pago:0,id_arreglo:repair.id,monto:0,fecha_pago:null,id_tipo_pago:null,tipo_pago:repair.ultimoMetodo}).method;
  }

  protected paymentLabel(method: PaymentMethod): string {
    return PAYMENT_METHODS.find((m) => m.value === method)?.label ?? method;
  }

  protected paidPercent(repair: Repair): number {
    return repair.cost > 0 ? Math.round((repair.paid / repair.cost) * 100) : 0;
  }

  // ---------- Alertas de entrega y saldo ----------
  /**
   * 'overdue' si ya pasó la fecha de entrega y sigue Pendiente o En Taller (los Listos no cuentan
   * como atrasados: ya están terminados), 'today' si se entrega hoy.
   */
  protected deliveryAlert(repair: Repair): { kind: 'overdue' | 'today'; label: string } | null {
    if (repair.status === 'entregado' || repair.status === 'dado_de_baja' || !repair.deliveryDate) return null;
    const today = todayKey();
    if (repair.deliveryDate === today) return { kind: 'today', label: 'Entrega hoy' };
    if (repair.deliveryDate < today && (repair.status === 'pendiente' || repair.status === 'en_proceso')) {
      const days = Math.round((fromDateKey(today).getTime() - fromDateKey(repair.deliveryDate).getTime()) / 86_400_000);
      return { kind: 'overdue', label: days === 1 ? 'Atrasado 1 día' : `Atrasado ${days} días` };
    }
    return null;
  }

  /** Entregado pero con saldo pendiente: el cliente se llevó la prenda sin pagar todo. */
  protected hasDebt(repair: Repair): boolean {
    return repair.status === 'entregado' && repair.balance > 0;
  }

  /** Si se va a marcar como entregado con saldo, pide confirmación. */
  private async confirmDeliveryWithBalance(repair: Repair): Promise<boolean> {
    if (repair.balance <= 0) return true;
    return this.confirm.ask({
      title: 'Arreglo con saldo pendiente',
      message: `${repair.code} de ${repair.clientName} aún debe $${repair.balance.toLocaleString('es-CO')}. ¿Marcarlo como entregado de todas formas?`,
      confirmLabel: 'Entregar igual',
      tone: 'warning',
    });
  }

  // ---------- Cambio rápido de estado (clic en la etiqueta) ----------
  protected opcionesEstado(repair:Repair):readonly RepairStatus[]{
    if(!this.access.canManage('arreglos')||repair.estadoVisible||repair.status==='dado_de_baja'||repair.local?.issue||repair.estadoLocal?.issue)return [];
    if(repair.status==='pendiente')return ['en_proceso','listo'];
    if(repair.local||this.offline.online?.()===false)return repair.status==='en_proceso'?['listo']:[];
    return REPAIR_STATUSES;
  }

  protected puedeNotificarEstado(repair:Repair):boolean{
    return !repair.local&&this.offline.online?.()!==false;
  }
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusMenu = signal<{ repair: Repair; top: number; left: number } | null>(null);
  protected readonly changingStatusId = signal<number | null>(null);

  protected toggleStatusMenu(repair: Repair, event: MouseEvent): void {
    event.stopPropagation();
    if (this.statusMenu()?.repair.id === repair.id) {
      this.statusMenu.set(null);
      return;
    }
    // Posición fija para que el menú no quede recortado por el scroll horizontal de la tabla.
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const menuHeight = 180;
    const top = rect.bottom + 6 + menuHeight > window.innerHeight ? rect.top - menuHeight - 6 : rect.bottom + 6;
    this.statusMenu.set({ repair, top, left: rect.left });
  }

  protected onEscape(): void {
    if (this.statusMenu()) this.statusMenu.set(null);
    else if (!this.paymentRepair() && !this.repairModalOpen() && !this.editingPayment()) this.detailId.set(null);
  }

  protected closeStatusMenu(): void {
    this.statusMenu.set(null);
  }

  protected async changeStatus(repair: Repair, status: RepairStatus): Promise<void> {
    this.statusMenu.set(null);
    if (status === repair.status || !this.opcionesEstado(repair).includes(status)) return;
    // "Entregar" no cambia el estado aquí: lleva al detalle del cliente con ese arreglo abierto
    // para cobrar el saldo (si lo hay) y marcarlo como entregado desde allí.
    if (status === 'entregado') {
      this.router.navigate(['/clientes', repair.clientId], { queryParams: { arreglo: repair.id } });
      return;
    }

    this.changingStatusId.set(repair.id);
    try {
      const esAvance=(status==='en_proceso'&&repair.status==='pendiente')||(status==='listo'&&['pendiente','en_proceso'].includes(repair.status));
      const { repair: updated, email } = esAvance ? await this.repairService.advanceStatus(repair,status) : await this.repairService.changeStatus(repair.id, status);
      this.toast.success(`${updated.code} ahora está en "${STATUS_LABELS[status]}".`);
      this.notifyEmailResult(updated, email);
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo cambiar el estado'));
    } finally {
      this.changingStatusId.set(null);
    }
  }

  private notifyEmailResult(repair: Repair, email: EmailNotification | null): void {
    if (!email) return;
    email.enviado
      ? this.toast.info(`Se notificó por correo a ${repair.clientName} que su arreglo está listo.`)
      : this.toast.error(`No se envió el correo: ${email.motivo ?? 'motivo desconocido'}.`);
  }

  // ---------- Modal registrar pago ----------
  protected readonly paymentRepair = signal<Repair | null>(null);
  protected readonly paymentAmount = signal('');
  protected readonly paymentMethod = signal<PaymentMethod | null>(DEFAULT_PAYMENT_METHOD);
  protected readonly savingPayment = signal(false);

  protected openPayment(repair: Repair): void {
    if (repair.status === 'pendiente') return;
    this.paymentRepair.set(repair);
    this.paymentAmount.set('');
    this.paymentMethod.set(DEFAULT_PAYMENT_METHOD);
  }

  protected closePayment(): void {
    this.paymentRepair.set(null);
  }

  /** Muestra el monto con separador de miles mientras se escribe (30000 -> 30.000). */
  protected onPaymentAmountInput(value: string): void {
    this.paymentAmount.set(value.replace(/[^\d.,]/g, ''));
  }

  protected payFullBalance(repair: Repair): void {
    this.paymentAmount.set(repair.balance.toLocaleString('es-CO'));
  }

  protected async submitPayment(): Promise<void> {
    const repair = this.paymentRepair();
    if (!repair) return;
    const amount = Number(this.paymentAmount().replace(/\./g, '').replace(',', '.'));
    const method = this.paymentMethod();
    if (!amount) {
      this.toast.error('Ingresa un monto válido.');
      return;
    }
    if (amount > repair.balance) {
      this.toast.error(`El pago no puede superar el saldo pendiente ($${repair.balance.toLocaleString('es-CO')}).`);
      return;
    }
    if (!method) {
      this.toast.error('Selecciona el método de pago.');
      return;
    }
    this.savingPayment.set(true);
    try {
      await this.paymentService.create(repair.id, amount, method, repair.balance);
      const remaining = repair.balance - amount;
      this.toast.success(
        remaining > 0
          ? `Pago de $${amount.toLocaleString('es-CO')} registrado en ${repair.code}. Saldo: $${remaining.toLocaleString('es-CO')}.`
          : repair.status === 'entregado' ? `${repair.code} quedó pagado por completo.` : `${repair.code} quedó pagado y entregado.`,
      );
      this.paymentRepair.set(null);
    } catch (err) {
      if (isOfflinePending(err)) { this.toast.success(pendingMessage); this.paymentRepair.set(null); return; }
      this.toast.error(apiErrorMessage(err, 'No se pudo registrar el pago'));
    } finally {
      this.savingPayment.set(false);
    }
  }

  // ---------- Panel lateral de detalle ----------
  private readonly detailId = signal<number | null>(null);

  /** Se busca en la lista para que el panel se actualice solo al cambiar estado o registrar pagos. */
  protected readonly detailRepair = computed(() => {
    const id = this.detailId();
    return id === null ? null : (this.filasConEstado().find((r) => r.id === id) ?? this.pendingRepairs().map(r=>this.offline.localRepairView(r)).find(r=>r.id===id) ?? null);
  });

  protected readonly detailPayments = computed(() => {
    const id = this.detailId();
    return this.paymentService
      .payments()
      .filter((p) => p.repairId === id)
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.id - a.id);
  });

  protected readonly detailClient = computed(() => {
    const repair = this.detailRepair();
    return repair && this.clienteDetalle()?.id===repair.clientId ? this.clienteDetalle() : null;
  });

  protected openDetail(repair: Repair, event: MouseEvent): void {
    // Los botones de la fila (estado, pago, editar, eliminar) tienen su propia acción.
    if ((event.target as HTMLElement).closest('button, a')) return;
    if(repair.local){this.openLocalDetail(repair);return;}
    this.statusMenu.set(null);
    this.detailId.set(repair.id);
    this.clienteDetalle.set(null);
    if (this.access.canView('clientes')) void this.clientService.fetchById(repair.clientId).then(c=>{
      if(this.detailId()===repair.id)this.clienteDetalle.set(c);
    }).catch(()=>{});
    void this.paymentService.syncRepair(repair.id).catch(error=>this.toast.error(apiErrorMessage(error,'No se pudieron cargar los pagos')));

  }

  protected openLocalDetail(repair:Repair): void {
    this.statusMenu.set(null);
    this.clienteDetalle.set(null);
    this.detailId.set(repair.id);
  }

  protected closeDetail(): void {
    this.detailId.set(null);
  }

  /** Pago que se está corrigiendo desde el panel de detalle (modal Editar pago). */
  protected readonly editingPayment = signal<Payment | null>(null);

  // ---------- Modal nuevo / editar arreglo ----------
  protected readonly repairModalOpen = signal(false);
  protected readonly editing = signal<Repair | null>(null);
  protected readonly saving = signal(false);
  protected form: RepairForm = emptyForm();

  protected readonly clientQuery = signal('');
  protected readonly selectedClient = signal<Pick<Client, 'id' | 'name' | 'cedula' | 'phone' | 'operacionLocal'> | null>(null);
  protected readonly clientSuggestions = signal<Client[]>([]);
  protected readonly searchingClients = signal(false);
  private searchTimer?: ReturnType<typeof setTimeout>;

  protected openNewRepair(): void {
    this.editing.set(null);
    this.form = emptyForm();
    this.selectedClient.set(null);
    this.clientQuery.set('');
    this.clientSuggestions.set([]);
    this.repairModalOpen.set(true);
  }

  protected openEditRepair(repair: Repair): void {
    this.editing.set(repair);
    this.form = {
      description: repair.description,
      status: repair.status,
      deliveryDate: repair.deliveryDate ?? '',
      deliveryTime: repair.deliveryTime ?? '',
      cost: repair.cost,
      initialPayment: 0,
      paymentMethod: DEFAULT_PAYMENT_METHOD,
    };
    this.selectedClient.set({
      id: repair.clientId,
      name: repair.clientName,
      cedula: repair.clientCedula,
      phone: repair.clientPhone,
    });
    this.clientQuery.set('');
    this.clientSuggestions.set([]);
    this.repairModalOpen.set(true);
  }

  protected closeRepairModal(): void {
    this.repairModalOpen.set(false);
  }

  /** Autocompletar contra GET /clientes?buscar= (con pausa de 300 ms entre teclas). */
  protected onClientQueryChange(value: string): void {
    this.clientQuery.set(value);
    this.selectedClient.set(null);
    clearTimeout(this.searchTimer);

    const term = value.trim();
    if (term.length < 2) {
      this.clientSuggestions.set([]);
      this.searchingClients.set(false);
      return;
    }
    // "Buscando..." desde que se escribe (no solo cuando sale la petición), para no mostrar "0 coincidencias" durante la pausa.
    this.searchingClients.set(true);
    this.searchTimer = setTimeout(async () => {
      try {
        const results = await this.clientService.search(term);
        if (this.clientQuery().trim() === term) this.clientSuggestions.set(this.editing()?results.filter(c=>c.id>0):results);
      } catch (err) {
        this.toast.error(apiErrorMessage(err, 'No se pudo buscar el cliente'));
      } finally {
        if (this.clientQuery().trim() === term) this.searchingClients.set(false);
      }
    }, 300);
  }

  protected selectClient(client: Pick<Client, 'id' | 'name' | 'cedula' | 'phone' | 'operacionLocal'>): void {
    this.selectedClient.set(client);
    this.clientQuery.set('');
    this.clientSuggestions.set([]);
  }

  protected async submitRepair(): Promise<void> {
    const client = this.selectedClient();
    if (!client) {
      this.toast.error('Selecciona un cliente para el arreglo.');
      return;
    }
    const editingRepair = this.editing();
    if (!editingRepair && (!this.form.deliveryDate || !this.form.deliveryTime)) {
      this.toast.error('Ingresa la fecha y la hora estimadas de entrega.');
      return;
    }
    if (editingRepair?.receivedDate && this.form.deliveryDate && this.form.deliveryDate < editingRepair.receivedDate) {
      this.toast.error('La fecha de entrega no puede ser anterior a la fecha de recepción.');
      return;
    }
    if (
      editingRepair?.receivedDate && this.form.deliveryDate === editingRepair.receivedDate &&
      editingRepair.receivedTime &&
      this.form.deliveryTime &&
      this.form.deliveryTime < editingRepair.receivedTime
    ) {
      this.toast.error('La hora de entrega no puede ser anterior a la hora de recepción el mismo día.');
      return;
    }
    const initialPayment = Number(this.form.initialPayment) || 0;
    if (!this.editing() && initialPayment > 0) {
      if (!this.form.paymentMethod) {
        this.toast.error('Selecciona el método de pago del abono.');
        return;
      }
      if (initialPayment > Number(this.form.cost)) {
        this.toast.error('El abono no puede ser mayor al costo total.');
        return;
      }
    }

    const data: RepairFormData = {
      clientId: client.id,
      clientOperation: client.operacionLocal,
      description: this.form.description,
      status: this.form.status,
      deliveryDate: this.form.deliveryDate,
      deliveryTime: this.form.deliveryDate ? this.form.deliveryTime : '',
      cost: Number(this.form.cost) || 0,
    };

    if (
      editingRepair &&
      data.status === 'entregado' &&
      editingRepair.status !== 'entregado' &&
      !(await this.confirmDeliveryWithBalance({ ...editingRepair, balance: data.cost - editingRepair.paid }))
    ) {
      return;
    }

    this.saving.set(true);
    try {
      const editing = this.editing();
      if (editing) {
        const { repair, email } = await this.repairService.update(editing.id, data);
        this.toast.success(`Arreglo ${repair.code} actualizado.`);
        this.notifyEmailResult(repair, email);
      } else {
        // El arreglo y su abono se guardan juntos en el backend (si uno falla, no se guarda ninguno).
        const abono = initialPayment > 0 && this.form.paymentMethod ? { amount: initialPayment, method: this.form.paymentMethod } : null;
        const repair = await this.repairService.create(data, abono, this.selectedClient()?.name);
        if (abono) await this.paymentService.syncRepair(repair.id);
        this.toast.success(`Arreglo ${repair.code} registrado.`);
      }
      this.repairModalOpen.set(false);
    } catch (err) {
      if (isOfflinePending(err)) { this.toast.success(pendingMessage); this.repairModalOpen.set(false); return; }
      this.toast.error(apiErrorMessage(err, 'No se pudo guardar el arreglo'));
    } finally {
      this.saving.set(false);
    }
  }

  protected async deleteRepair(repair: Repair): Promise<void> {
    const ok = await this.confirm.ask({
      title: `¿Eliminar el arreglo ${repair.code}?`,
      message: `Se eliminará el arreglo de ${repair.clientName} junto con sus pagos registrados. Esta acción no se puede deshacer.`,
    });
    if (!ok) return;
    try {
      await this.repairService.delete(repair.id);
      if (this.detailId() === repair.id) this.detailId.set(null);
      this.toast.success(`Arreglo ${repair.code} eliminado.`);
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo eliminar el arreglo'));
    }
  }

  // ---------- Modal nuevo cliente (desde arreglos) ----------
  protected readonly newClientModalOpen = signal(false);

  protected async createClient(data: ClientFormData): Promise<void> {
    try {
      const client = await this.clientService.create(data);
      this.selectClient(client);
      this.newClientModalOpen.set(false);
      this.toast.success(`Cliente ${client.name} creado.`);
    } catch (err) {
      if(isOfflinePending(err)){
        const operacion=(err as {error:{operacion:string}}).error.operacion;
        if(operacion&&!this.editing())this.selectClient({id:0,operacionLocal:operacion,name:data.name,cedula:data.cedula,phone:data.phone});
        this.newClientModalOpen.set(false);
        this.toast.success(pendingMessage);
        return;
      }
      this.toast.error(apiErrorMessage(err, 'No se pudo crear el cliente'));
    }
  }
}
