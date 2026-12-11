import { referenceForRepair } from '../../core/offline/local-repairs';
import { OfflineService } from '../../core/offline/offline.service';
import { SyncIndicator } from '../../shared/components/sync-indicator';
import { marcaDiaNoLaborable, type MarcaDiaNoLaborable } from '../../core/utils/calendario-colombia';
import { DateHolidaysDirective } from '../../shared/components/date-picker-dialog/date-holidays.directive';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import { CurrencyPipe, DatePipe, TitleCasePipe, formatDate } from '@angular/common';
import { Component, OnInit, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { REMINDER_COLORS, Reminder, ReminderColor } from '../../core/models/reminder.model';
import { ApiArreglo } from '../../core/models/api.model';
import { Repair, mapRepair, RepairStatus, STATUS_LABELS, statusClass } from '../../core/models/repair.model';
import { ConfirmService } from '../../core/services/confirm.service';
import { ReminderService } from '../../core/services/reminder.service';
import { RepairService } from '../../core/services/repair.service';
import { ToastService } from '../../core/services/toast.service';
import { fromDateKey, toDateKey } from '../../core/utils/date.utils';
import { apiErrorMessage } from '../../core/utils/http-error';
import { CopCurrencyPipe } from '../../shared/pipes/cop-currency.pipe';
import { Time12Pipe } from '../../shared/pipes/time12.pipe';
import { FieldError } from '../../shared/forms/field-error/field-error';
import { SelectDropdown, SelectOption } from '../../shared/components/select-dropdown/select-dropdown';
import { FormValidation } from '../../shared/forms/form-validation.directive';
import { AgendaEvent, AgendaEntrega, WeekDay, WeekView } from './week-view/week-view';

type AgendaView = 'month' | 'week' | 'day';
type EntregaTipo = 'arreglo' | 'confeccion' | 'producto';
type DayFilter = 'all' | 'entregado' | 'archivado' | 'pendiente' | 'en_proceso' | 'listo' | 'recordatorio';
/** Estados que se muestran en la agenda (los entregados ya no son compromisos). */
type AgendaStatus = RepairStatus | 'archivado';

interface CalendarDay {
  key: string;
  day: number;
  isOutside: boolean;
  isToday: boolean;
  noLaborable: MarcaDiaNoLaborable|null;
  tipos: { tipo: EntregaTipo; count: number; icono: string; etiqueta: string }[];
  events: { type: AgendaStatus | 'recordatorio'; count: number; label: string }[];
}

/** Los arreglos solo tienen fecha de entrega (sin hora): van primero, luego los recordatorios por hora. */
type DayEvent = AgendaEvent;
type DetalleEntrega = {
  id: string; referencia: string|null; cantidad: number|null; talla: string|null;
  observaciones: string|null; saldo: string|null; pagado?: string;
  medida: string|null; fecha_medida: string|null; toma?: object|null;
};
type PanelEntrega = { clave: string; estado: 'resumen'|'cargando'|'error'|'listo'; detalle?: DetalleEntrega };

/** Mes abreviado sin punto: "sept", "oct". */
function shortMonth(date: Date): string {
  return formatDate(date, 'MMM', 'es').replace('.', '');
}

const EVENT_LABELS: Record<AgendaStatus | 'recordatorio', [string, string]> = {
  pendiente: ['pendiente', 'pendientes'],
  en_proceso: ['en proceso', 'en proceso'],
  listo: ['listo', 'listos'],
  recordatorio: ['recordatorio', 'recordatorios'],
  entregado: ['entregado', 'entregados'],
  archivado: ['archivado', 'archivados'],
  dado_de_baja: ['dado de baja', 'dados de baja'],
};

@Component({
  selector: 'app-agenda',
  imports: [SyncIndicator, DateHolidaysDirective, RouterLink, FormsModule, CurrencyPipe, DatePipe, TitleCasePipe, CopCurrencyPipe, Time12Pipe, FieldError, FormValidation, WeekView, SelectDropdown],
  templateUrl: './agenda.html',
  // agenda.touch.css: ajustes para teléfonos y tabletas (aparte por el límite de tamaño por hoja de estilos).
  styleUrls: ['./agenda.css', './agenda.touch.css'],
})
export class Agenda implements OnInit {
  protected readonly referenceForRepair = referenceForRepair;
  protected readonly access = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly offline = inject(OfflineService);
  private readonly arreglosAgenda = signal<Repair[]>([]);
  private readonly entregasConFicha = signal<AgendaEntrega[]>([]);
  protected readonly cargandoEntregas = signal(false);
  protected readonly errorEntregas = signal(false);
  protected readonly agendaStatusClass = (s: AgendaStatus | 'recordatorio') => s === 'archivado' ? 'archivado' : statusClass(s);
  protected estadoAgenda(estado: string|null): AgendaStatus | null {
    switch (estado?.trim().toLowerCase()) {
      case 'recibido': case 'pedido': case 'pendiente': return 'pendiente';
      case 'en proceso': case 'en confección': return 'en_proceso';
      case 'arreglado': case 'listo': case 'terminado': case 'termidado': return 'listo';
      case 'entregado': return 'entregado';
      case 'archivado': return 'archivado';
      default: return null;
    }
  }
  private readonly rangoEntregas = computed(() => {
    const vista = this.view();
    let start: Date;
    let dias: number;
    if (vista === 'month') {
      const m = this.currentMonth();
      start = new Date(m.getFullYear(), m.getMonth(), 1 - m.getDay());
      dias = 42;
    } else {
      const d = this.selectedDateValue();
      start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (vista === 'week' ? d.getDay() : 0));
      dias = vista === 'week' ? 7 : 1;
    }
    return { desde: toDateKey(start), hasta: toDateKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + dias - 1)) };
  });
  private readonly entregasPorDia = computed(() => {
    const map = new Map<string, AgendaEntrega[]>();
    const pendientes:AgendaEntrega[]=this.offline.pendingOrders()
      .filter(p=>p.modalidad==='a_medida'&&p.prevista)
      .map(p=>({tipo:'confeccion',id:p.id,pedidoId:p.id,clienteId:p.cliente_id,cliente:p.cliente,fecha:p.prevista,hora:p.hora,
         estado:p.estado,detalle:p.producto,referidoPor:null,documentoTipo:p.documento_tipo,local:p}));
    for (const item of [...this.entregasConFicha(),...pendientes]) {
      const rows = map.get(item.fecha) ?? [];
      rows.push(item);
      map.set(item.fecha, rows);
    }
    return map;
  });

  private readonly repairService = inject(RepairService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly reminderService = inject(ReminderService);

  protected readonly statusClass = statusClass;
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly weekdays = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  /** Encabezado del mes en teléfonos. */
  protected readonly weekdayLetters = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
  /** Desplegable de vista (teléfonos y tabletas): mismas vistas que los botones. */
  protected readonly viewOptions: SelectOption<AgendaView>[] = [
    { value: 'day', label: 'Día' },
    { value: 'week', label: 'Semana' },
    { value: 'month', label: 'Mes' },
  ];
  protected readonly reminderColors = REMINDER_COLORS;

  private readonly today = new Date();
  private readonly todayKey = toDateKey(this.today);

  /** ?fecha=yyyy-MM-dd (p. ej. desde el Dashboard): abre la vista de día en esa fecha. */
  readonly fecha = input<string>();
  /** ?arreglo=ID junto con ?fecha: ese arreglo aparece desplegado. */
  readonly arreglo = input<string>();

  constructor() {
    effect((onCleanup) => {
      const params = this.rangoEntregas();
      this.offline.repairSync();
      this.offline.saleSync();
      this.arreglosAgenda.set([]);
      this.entregasConFicha.set([]);
      this.cargandoEntregas.set(true);
      this.errorEntregas.set(false);
      const sub = this.http.get<{arreglos: ApiArreglo[]; eventos: AgendaEntrega[]}>(environment.apiUrl + '/agenda-entregas', {params}).subscribe({
        next: r => { this.arreglosAgenda.set(r.arreglos.map(mapRepair)); this.entregasConFicha.set(r.eventos); this.cargandoEntregas.set(false); },
        error: () => { this.errorEntregas.set(true); this.cargandoEntregas.set(false); },
      });
      onCleanup(() => sub.unsubscribe());
    });

    // Se reacciona a los parámetros (no solo al iniciar): si ya se está en la Agenda y se
    // elige un arreglo desde las notificaciones, solo cambian ?fecha y ?arreglo.
    effect(() => {
      const fecha = this.fecha();
      const repairId = Number(this.arreglo());
      if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return;
      untracked(() => (repairId ? this.openRepair(fecha, repairId) : this.openDay(fecha)));
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.reminderService.load();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo cargar la agenda'));
    }
  }

  protected readonly view = signal<AgendaView>('month');
  /** Primer día del mes visible. */
  protected readonly currentMonth = signal(new Date(this.today.getFullYear(), this.today.getMonth(), 1));
  /** Día seleccionado en la vista de día (yyyy-MM-dd). */
  protected readonly selectedDate = signal(this.todayKey);
  /** Filtro de la vista de día: todos los compromisos. */
  protected readonly dayFilter = signal<DayFilter>('all');
  protected readonly tipoEntrega = signal<'todos'|EntregaTipo>('todos');
  protected readonly categorias = [
    {tipo:'arreglo', etiqueta:'Arreglos', icono:'A'},
    {tipo:'confeccion', etiqueta:'Confecciones', icono:'C'},
    {tipo:'producto', etiqueta:'Otros productos', icono:'P'},
  ] as const;
  protected tieneOtrosProductos = computed(()=>this.entregasConFicha().some(p=>p.tipo==='producto')||this.tipoEntrega()==='producto');
  protected cambiarTipo(tipo:'todos'|EntregaTipo):void {
    this.tipoEntrega.set(tipo);this.dayFilter.set('all');
  }
  private categoria(evento:DayEvent):EntregaTipo|null {
    return evento.kind==='repair'?'arreglo':evento.kind==='entrega'?evento.item.tipo:null;
  }


  /** Arreglos con cita en agenda, aunque ya estén entregados. */
  private readonly agendaRepairs = computed(() =>
    [...this.arreglosAgenda().map(r=>this.offline.projectRepairState(r)), ...this.offline.pendingRepairs().map(r=>this.offline.localRepairView(r))]
      .filter(r=>r.status !== 'dado_de_baja' && r.deliveryDate),
  );

  // ---------- Vista de mes ----------
  private contarAgenda(eventos: DayEvent[]) {
    const resumen = { entregados:0, pendientes:0, recordatorios:0, sinEstado:0 };
    for (const e of eventos) {
      if (e.kind === 'reminder') { resumen.recordatorios++; continue; }
      const estado = e.kind === 'repair' ? (e.repair.estadoVisible === 'Archivado' ? 'archivado' : e.repair.status) : this.estadoAgenda(e.item.estado);
      if (estado === 'entregado') resumen.entregados++;
      else if (estado === 'pendiente' || estado === 'en_proceso' || estado === 'listo') resumen.pendientes++;
      else if (estado !== 'archivado') resumen.sinEstado++;
    }
    return resumen;
  }

  protected readonly dayTypeSummary = computed(() => {
    const eventos=this.allDayEvents();
    const arreglos=eventos.filter(e=>this.categoria(e)==='arreglo').length;
    const confecciones=eventos.filter(e=>this.categoria(e)==='confeccion').length;
    const productos=eventos.filter(e=>this.categoria(e)==='producto').length;
    const grupos=[arreglos===1?'1 arreglo':arreglos+' arreglos',confecciones===1?'1 confección':confecciones+' confecciones'];
    if(productos)grupos.push(productos===1?'1 producto con cita':productos+' productos con cita');
    return grupos.join(' · ');
  });

  protected resumenAgenda(c: ReturnType<Agenda['contarAgenda']>): string {
    const segmentos = [
      c.entregados === 1 ? '1 entregado' : `${c.entregados} entregados`,
      c.pendientes === 1 ? '1 pendiente de entregar' : `${c.pendientes} pendientes de entregar`,
    ];
    if (c.recordatorios) segmentos.push(c.recordatorios === 1 ? '1 recordatorio' : `${c.recordatorios} recordatorios`);
    if (c.sinEstado) segmentos.push(`${c.sinEstado} sin estado definido`);
    return segmentos.join(' · ');
  }

  protected readonly monthCounts = computed(() => {
    const prefix = toDateKey(this.currentMonth()).slice(0, 7);
    return this.contarAgenda(this.calendarDays().filter(d => d.key.startsWith(prefix)).flatMap(d => this.eventsOn(d.key)));
  });

  protected readonly marcaDiaNoLaborable=marcaDiaNoLaborable;

  protected readonly calendarDays = computed<CalendarDay[]>(() => {
    const month = this.currentMonth();
    const start = new Date(month);
    start.setDate(1 - month.getDay()); // retrocede hasta el domingo anterior

    return Array.from({ length: 42 }, (_, i) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = toDateKey(date);
      return {
        key,
        day: date.getDate(),
        isOutside: date.getMonth() !== month.getMonth(),
        isToday: key === this.todayKey,
        noLaborable:marcaDiaNoLaborable(key),
        events: this.eventSummary(key),
        tipos: this.categorias.map(c=>({...c,count:this.eventsOn(key).filter(e=>this.categoria(e)===c.tipo).length})).filter(c=>c.count>0),
      };
    });
  });

  private eventSummary(key: string): CalendarDay['events'] {
    const eventos=this.eventsOn(key);
    const types: (AgendaStatus | 'recordatorio')[] = ['pendiente', 'en_proceso', 'listo', 'entregado', 'archivado', 'recordatorio'];

    return types
      .map((type) => {
        const count = eventos.filter(e=>e.kind==='repair'?(e.repair.estadoVisible==='Archivado'?'archivado':e.repair.status)===type:e.kind==='entrega'?this.estadoAgenda(e.item.estado)===type:type==='recordatorio').length;
        return { type, count, label: `${count} ${EVENT_LABELS[type][count === 1 ? 0 : 1]}` };
      })
      .filter((e) => e.count > 0);
  }

  // ---------- Vista de semana ----------
  /** Domingo de la semana que contiene el día seleccionado. */
  private readonly weekStart = computed(() => {
    const d = this.selectedDateValue();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay());
  });

  /** 7 columnas (domingo a sábado) con entregas y recordatorios ordenados por hora. */
  protected readonly weekDays = computed<WeekDay[]>(() => {
    const start = this.weekStart();
    return Array.from({ length: 7 }, (_, i) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = toDateKey(date);
      return { key, weekday: this.weekdays[i], day: date.getDate(), isToday: key === this.todayKey, noLaborable:marcaDiaNoLaborable(key), events: this.eventsOn(key) };
    });
  });

  protected readonly weekCounts = computed(() => this.contarAgenda(this.weekDays().flatMap(d => d.events)));

  /** "4 – 10 de octubre 2026", "28 sept – 4 oct 2026" o "28 dic 2025 – 3 ene 2026". */
  protected readonly weekTitle = computed(() => {
    const start = this.weekStart();
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    if (start.getFullYear() !== end.getFullYear()) {
      return `${start.getDate()} ${shortMonth(start)} ${start.getFullYear()} – ${end.getDate()} ${shortMonth(end)} ${end.getFullYear()}`;
    }
    if (start.getMonth() !== end.getMonth()) {
      return `${start.getDate()} ${shortMonth(start)} – ${end.getDate()} ${shortMonth(end)} ${end.getFullYear()}`;
    }
    return `${start.getDate()} – ${end.getDate()} de ${formatDate(start, 'MMMM', 'es')} ${end.getFullYear()}`;
  });

  /** Clic en una tarjeta de arreglo de la semana: vista de día con ese arreglo desplegado. */
  protected openRepair(key: string, repairId: number): void {
    this.openDay(key);
    // Si el arreglo no está pendiente, se muestran todos para que se vea desplegado.
    const repair = this.agendaRepairs().find((r) => r.id === repairId);
    if (repair && repair.status !== 'pendiente') this.dayFilter.set('all');
    this.expandedRepairId.set(repairId);
  }

  // ---------- Vista de día ----------
  /** Entregas (arreglos activos) y recordatorios de una fecha, ordenados por hora. */
  private eventsOn(key: string): DayEvent[] {
    const repairs: DayEvent[] = this.agendaRepairs()
      .filter((r) => r.deliveryDate === key)
      .map((repair) => ({ kind: 'repair', time: repair.deliveryTime ?? '99:00', repair }));
    const reminders: DayEvent[] = this.reminderService
      .reminders()
      .filter((r) => r.date === key)
      .map((reminder) => ({ kind: 'reminder', time: reminder.time, reminder }));
    const entregasConFicha: DayEvent[] = (this.entregasPorDia().get(key) ?? []).map(item => ({ kind: 'entrega', time: item.hora ?? '99:00', item }));
    return [...repairs, ...reminders, ...entregasConFicha].filter(e=>this.tipoEntrega()==='todos'||this.categoria(e)===this.tipoEntrega()).sort((a, b) => a.time.localeCompare(b.time));
  }

  private readonly allDayEvents = computed<DayEvent[]>(() => this.eventsOn(this.selectedDate()));

  protected readonly dayEvents = computed(() => {
    const filter = this.dayFilter();
    return this.allDayEvents().filter((e) => {
      if (filter === 'all') return true;
      if (filter === 'recordatorio') return e.kind === 'reminder';
      return e.kind === 'repair' ? (e.repair.estadoVisible === 'Archivado' ? 'archivado' : e.repair.status) === filter : e.kind === 'entrega' && this.estadoAgenda(e.item.estado) === filter;
    });
  });

  protected readonly dayFilters = computed(() => {
    const events = this.allDayEvents();
    const countRepairs = (status: AgendaStatus) =>
      events.filter((e) => e.kind === 'repair' ? (e.repair.estadoVisible === 'Archivado' ? 'archivado' : e.repair.status) === status : e.kind === 'entrega' && this.estadoAgenda(e.item.estado) === status).length;
    return [
      { value: 'pendiente' as const, label: 'Pendiente', dot: 'pendiente', count: countRepairs('pendiente') },
      { value: 'en_proceso' as const, label: 'En Taller', dot: 'en-proceso', count: countRepairs('en_proceso') },
      { value: 'listo' as const, label: 'Listo', dot: 'listo', count: countRepairs('listo') },
      { value: 'entregado' as const, label: 'Entregado', dot: 'entregado', count: countRepairs('entregado') },
      { value: 'archivado' as const, label: 'Archivado', dot: 'archivado', count: countRepairs('archivado') },
      {
        value: 'recordatorio' as const,
        label: 'Recordatorios',
        dot: 'recordatorio',
        count: events.filter((e) => e.kind === 'reminder').length,
      },
    ];
  });

  /** Totales del día independiente del filtro seleccionado. */
  protected readonly dayCounts = computed(() => this.contarAgenda(this.allDayEvents()));

  protected readonly activeFilterLabel = computed(
    () => this.dayFilters().find((f) => f.value === this.dayFilter())?.label ?? '',
  );

  // ---------- Tarjetas de arreglo (vista día) ----------
  protected readonly expandedRepairId = signal<number | null>(null);
  protected readonly changingId = signal<number | null>(null);
  protected readonly panelEntrega = signal<PanelEntrega|null>(null);

  protected claveEntrega(item: AgendaEntrega): string {
    return item.fecha+'-'+item.tipo+'-'+(item.pedidoId ?? item.id);
  }

  protected toggleEntrega(item: AgendaEntrega): void {
    const clave=this.claveEntrega(item);
    if(this.panelEntrega()?.clave===clave){this.panelEntrega.set(null);return;}
    this.expandedRepairId.set(null);
    if(item.local){
      this.panelEntrega.set({clave,estado:'listo',detalle:{...item.local,fecha_medida:item.local.fecha_medida}});
      return;
    }
    const puedeConsultar=this.access.canView('pedidos') && !!item.pedidoId;
    const panel:PanelEntrega={clave,estado:puedeConsultar?'cargando':'resumen'};
    this.panelEntrega.set(panel);
    if(!puedeConsultar) return;
    this.http.get<{pedidos:DetalleEntrega[]}>(environment.apiUrl+'/pedidos-productos/clientes/'+item.clienteId,{params:{pedido:item.pedidoId!}}).subscribe({
      next: r => {
        if(this.panelEntrega()!==panel)return;
        const detalle=r.pedidos.find(p=>p.id===item.pedidoId);
        this.panelEntrega.set(detalle?{clave,estado:'listo',detalle}:{clave,estado:'error'});
      },
      error: () => { if(this.panelEntrega()===panel)this.panelEntrega.set({clave,estado:'error'}); }
    });
  }

  protected toggleRepair(id: number): void {
    this.panelEntrega.set(null);
    this.expandedRepairId.update((current) => (current === id ? null : id));
  }

  protected paidPercent(repair: Repair): number {
    return repair.cost > 0 ? Math.min((repair.paid / repair.cost) * 100, 100) : 0;
  }

  /** "Pasar a Taller" / "Marcar Listo". Al pasar a Listo el backend envía el correo al cliente. */
  protected async changeStatus(repair: Repair, status: 'en_proceso' | 'listo'): Promise<void> {
    this.changingId.set(repair.id);
    try {
      const { repair: actualizado, email } = await this.repairService.advanceStatus(repair, status);
      if(!actualizado.estadoLocal)this.arreglosAgenda.update(rows => rows.map(r => r.id === actualizado.id ? actualizado : r));
      this.toast.success(`Arreglo marcado como "${STATUS_LABELS[status]}"`);
      if (email) {
        email.enviado
          ? this.toast.info(`Se notificó por correo a ${repair.clientName}.`)
          : this.toast.error(`No se envió el correo: ${email.motivo ?? 'motivo desconocido'}.`);
      }
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo cambiar el estado'));
    } finally {
      this.changingId.set(null);
    }
  }

  /** Fecha seleccionada como Date local (para el DatePipe). */
  protected readonly selectedDateValue = computed(() => fromDateKey(this.selectedDate()));

  // ---------- Navegación ----------
  /** Cambia de vista conservando la fecha de referencia (el día seleccionado). */
  protected setView(view: AgendaView): void {
    if (this.view() === 'month' && view !== 'month') {
      // Desde Mes, la referencia debe estar en el mes visible: el día seleccionado si está ahí;
      // si no, hoy (si es el mes actual) o el día 1.
      const prefix = toDateKey(this.currentMonth()).slice(0, 7);
      if (!this.selectedDate().startsWith(prefix)) {
        this.selectedDate.set(this.todayKey.startsWith(prefix) ? this.todayKey : `${prefix}-01`);
      }
    }
    if (view === 'month') {
      const d = this.selectedDateValue();
      this.currentMonth.set(new Date(d.getFullYear(), d.getMonth(), 1));
    }
    if (view === 'day' && this.view() !== 'day') this.dayFilter.set('all');
    this.view.set(view);
  }

  protected openDay(key: string): void {
    if(this.selectedDate()!==key)this.panelEntrega.set(null);
    this.selectedDate.set(key);
    this.dayFilter.set('all');
    this.view.set('day');
  }

  protected prev(): void {
    this.move(-1);
  }

  protected next(): void {
    this.move(1);
  }

  protected goToday(): void {
    this.currentMonth.set(new Date(this.today.getFullYear(), this.today.getMonth(), 1));
    this.selectedDate.set(this.todayKey);
  }

  private move(step: number): void {
    if (this.view() === 'month') {
      this.currentMonth.update((m) => new Date(m.getFullYear(), m.getMonth() + step, 1));
    } else {
      // Semana: 7 días por paso; día: 1.
      const d = this.selectedDateValue();
      const days = this.view() === 'week' ? step * 7 : step;
      const nextDay = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
      this.selectedDate.set(toDateKey(nextDay));
      this.currentMonth.set(new Date(nextDay.getFullYear(), nextDay.getMonth(), 1));
    }
  }

  // ---------- Recordatorios ----------
  protected readonly reminderModalOpen = signal(false);
  protected reminderForm = { title: '', description: '', date: '', time: '09:00', color: 'blue' as ReminderColor };

  protected openReminderModal(): void {
    this.reminderForm = { title: '', description: '', date: this.selectedDate(), time: '09:00', color: 'blue' };
    this.reminderModalOpen.set(true);
  }

  protected readonly savingReminder = signal(false);

  protected async saveReminder(): Promise<void> {
    this.savingReminder.set(true);
    try {
      await this.reminderService.create({ ...this.reminderForm });
      this.reminderModalOpen.set(false);
      this.toast.success('Recordatorio guardado');
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo guardar el recordatorio'));
    } finally {
      this.savingReminder.set(false);
    }
  }

  protected async deleteReminder(reminder: Reminder): Promise<void> {
    const ok = await this.confirm.ask({
      title: '¿Eliminar recordatorio?',
      message: `Se eliminará "${reminder.title}" de la agenda. Esta acción no se puede deshacer.`,
    });
    if (!ok) return;
    try {
      await this.reminderService.delete(reminder.id);
      this.toast.success('Recordatorio eliminado');
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'No se pudo eliminar el recordatorio'));
    }
  }
}
