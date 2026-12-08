import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, OnInit, afterNextRender, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import { hoyColombia } from '../../core/utils/calendario-colombia';
import { fromDateKey, toDateKey } from '../../core/utils/date.utils';
import { urlPage, urlParam } from '../../core/utils/url-state';
import { Pagination, paginate } from '../../shared/components/pagination/pagination';
import { StatusBadge } from '../../shared/components/status-badge/status-badge';
import { Time12Pipe } from '../../shared/pipes/time12.pipe';
import { EntregaDashboard, GrupoEntrega, TipoEntrega, agruparEntregas, contarEntregas } from './entregas-dashboard';

const GROUPS = [
  {id:'hoy',title:'Pendientes de hoy',clase:'orange',tag:'Prioridad',icono:'◷',empty:'No hay entregas pendientes para hoy.'},
  {id:'manana',title:'Pendientes de mañana',clase:'blue',tag:'Preparar',icono:'▦',empty:'No hay entregas pendientes para mañana.'},
  {id:'listos',title:'Listos para recoger',clase:'green',tag:'Avisar',icono:'✓',empty:'No hay entregas listas esperando al cliente.'},
  {id:'atrasadas',title:'Entregas atrasadas',clase:'orange',tag:'Revisar',icono:'!',empty:'No hay entregas atrasadas.'},
] as const;

@Component({
  selector: 'app-dashboard',
  imports: [DatePipe, NgTemplateOutlet, Pagination, RouterLink, StatusBadge, Time12Pipe],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
})
export class Dashboard implements OnInit {
  private readonly http = inject(HttpClient);
  protected readonly acceso = inject(AuthService);
  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly verPedidos = signal(false);
  private readonly entregas = signal<EntregaDashboard[]>([]);
  protected readonly fromDateKey = fromDateKey;
  protected readonly contar = contarEntregas;
  protected readonly grupos = GROUPS;

  private readonly todayKey = hoyColombia();
  protected readonly today = fromDateKey(this.todayKey);
  protected readonly tomorrow = new Date(this.today.getFullYear(), this.today.getMonth(), this.today.getDate() + 1);
  private readonly tomorrowKey = toDateKey(this.tomorrow);

  protected readonly compact = signal(false);
  protected readonly compactPageSize = 5;
  protected readonly page = urlPage('pagina');
  protected readonly upcomingPage = urlPage('proximas');
  protected readonly activeGroup = urlParam<GrupoEntrega>('grupo', 'hoy', ['hoy','manana','listos','atrasadas']);
  protected readonly tipo = urlParam<TipoEntrega|'todos'>('tipo', 'todos', ['todos','arreglo','pedido']);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const mq = window.matchMedia('(max-width: 1023px)');
      const update = (): void => this.compact.set(mq.matches);
      update();
      mq.addEventListener('change', update);
      destroyRef.onDestroy(() => mq.removeEventListener('change', update));
    });
  }

  async ngOnInit() { await this.cargar(); }

  protected async cargar() {
    this.loading.set(true);
    this.error.set(false);
    try {
      const r = await firstValueFrom(this.http.get<{arreglos:EntregaDashboard[];pedidos:EntregaDashboard[];verPedidos:boolean}>(
        environment.apiUrl + '/dashboard-entregas'));
      this.verPedidos.set(r.verPedidos);
      if (!r.verPedidos && this.tipo()==='pedido') this.tipo.set('todos');
      this.entregas.set([...r.arreglos,...r.pedidos]);
    } catch {
      this.entregas.set([]);
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  protected readonly groups = computed(() => agruparEntregas(this.entregas(), this.todayKey, this.tomorrowKey));

  protected selectGroup(group: GrupoEntrega) {
    this.activeGroup.set(group);
    this.page.set(1);
  }

  protected selectType(tipo: TipoEntrega|'todos') {
    this.tipo.set(tipo);
    this.page.set(1);
    this.upcomingPage.set(1);
  }

  private filtrar(items: EntregaDashboard[]) {
    const tipo = this.tipo();
    return tipo==='todos' ? items : items.filter(e=>e.tipo===tipo);
  }

  protected readonly activeList = computed(() => {
    const group = this.activeGroup();
    return { ...GROUPS.find(g=>g.id===group)!, items: this.filtrar(this.groups()[group]) };
  });
  protected readonly visibleItems = computed(() => this.compact()
    ? paginate(this.activeList().items, this.page(), this.compactPageSize) : this.activeList().items);
  protected readonly upcomingDeliveries = computed(() => this.filtrar(this.groups().proximas));
  protected readonly visibleUpcoming = computed(() => this.compact()
    ? paginate(this.upcomingDeliveries(), this.upcomingPage(), this.compactPageSize) : this.upcomingDeliveries());

  protected ruta(e: EntregaDashboard, agenda: boolean) {
    if (e.tipo==='pedido' && this.acceso.canView('pedidos')) return ['/clientes',e.clienteId,'pedidos'];
    if (agenda && e.fecha && this.acceso.canView('agenda')) return ['/agenda'];
    if (this.acceso.canView('clientes')) return ['/clientes',e.clienteId];
    return e.fecha && this.acceso.canView('agenda') ? ['/agenda'] : null;
  }
  protected parametros(e: EntregaDashboard, agenda: boolean) {
    if (e.tipo==='pedido' && this.acceso.canView('pedidos')) return {pedido:e.id};
    return this.ruta(e,agenda)?.[0]==='/agenda' ? {fecha:e.fecha,...e.tipo==='arreglo'&&{arreglo:e.id}} :
      e.tipo==='arreglo' && this.acceso.canView('clientes') ? {arreglo:e.id} : null;
  }
}
