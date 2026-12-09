import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import { hoyColombia } from '../../core/utils/calendario-colombia';
import { fromDateKey } from '../../core/utils/date.utils';
import { urlPage, urlParam } from '../../core/utils/url-state';
import { Pagination } from '../../shared/components/pagination/pagination';
import { StatusBadge } from '../../shared/components/status-badge/status-badge';
import { Time12Pipe } from '../../shared/pipes/time12.pipe';
import { Pagina } from '../../core/models/paginacion.model';
import { preferenciaTamanoPagina } from '../../core/utils/tamano-pagina';
import { EntregaDashboard, GrupoEntrega, TipoEntrega } from './entregas-dashboard';

type Conteo = {arreglos:number; pedidos:number};
type GrupoDetalle = GrupoEntrega|'proximas';
type Resumen = {resumen:Record<GrupoDetalle,Conteo>;verPedidos:boolean;hoy:string;manana:string};
type Detalle = Pagina<EntregaDashboard>;
type EstadoDetalle = {data:Detalle|null;loading:boolean;error:boolean};

const sinDetalle: EstadoDetalle = {data:null, loading:false,error:false};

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
  private readonly resumen = signal<Resumen|null>(null);
  protected readonly fromDateKey = fromDateKey;
  protected readonly grupos = GROUPS;

  protected readonly today = computed(() => fromDateKey(this.resumen()?.hoy ?? hoyColombia()));
  protected readonly tomorrow = computed(() => {
    const manana = this.resumen()?.manana;
    if (manana) return fromDateKey(manana);
    const hoy = this.today();
    return new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1);
  });

  private readonly pagePreference = preferenciaTamanoPagina('dashboard-entregas');
  protected readonly pageSize = this.pagePreference.tamano;
  protected cambiarTamano(n: number) {
    this.page.set(1);
    this.upcomingPage.set(1);
    this.pagePreference.elegir(n);
  }
  protected readonly page = urlPage('pagina');
  protected readonly upcomingPage = urlPage('proximas');
  protected readonly activeGroup = urlParam<GrupoEntrega|'cerrado'>('grupo', 'cerrado', ['cerrado','hoy','manana','listos','atrasadas']);
  protected readonly upcomingOpen = urlParam<'si'|'no'>('verProximas', 'no', ['si','no']);
  protected readonly tipo = urlParam<TipoEntrega|'todos'>('tipo', 'todos', ['todos','arreglo','pedido']);
  protected readonly activeDetail = signal<EstadoDetalle>(sinDetalle);
  protected readonly upcomingDetail = signal<EstadoDetalle>(sinDetalle);
  private readonly intentos = signal(0);
  protected readonly activeList = computed(() => GROUPS.find(g=>g.id===this.activeGroup()));

  constructor() {
    effect(onCleanup => {
      const group = this.activeGroup();
      const estado = this.activeDetail;
      if (group === 'cerrado' || !this.resumen()) return estado.set(sinDetalle);
      const sub = this.cargarDetalle(group, this.page(), estado);
      onCleanup(() => sub.unsubscribe());
    });
    effect(onCleanup => {
      const estado = this.upcomingDetail;
      if (this.upcomingOpen() !== 'si' || !this.resumen()) return estado.set(sinDetalle);
      const sub = this.cargarDetalle('proximas', this.upcomingPage(), estado);
      onCleanup(() => sub.unsubscribe());
    });
  }

  async ngOnInit() { await this.cargar(); }

  protected async cargar() {
    this.loading.set(true);
    this.error.set(false);
    try {
      const r = await firstValueFrom(this.http.get<Resumen>(environment.apiUrl + '/dashboard-entregas/resumen'));
      this.verPedidos.set(r.verPedidos);
      if (!r.verPedidos && this.tipo()==='pedido') this.tipo.set('todos');
      this.resumen.set(r);
    } catch {
      this.resumen.set(null);
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  protected reintentarDetalle() { this.intentos.update(x=>x+1); }

  private cargarDetalle(grupo: GrupoDetalle, pagina: number, estado: typeof this.activeDetail) {
    this.intentos();
    estado.set({data:null,loading:true,error:false});
    return this.http.get<Detalle>(environment.apiUrl + '/dashboard-entregas/detalle', {
      params: { grupo, tipo: this.tipo(), pagina, porPagina: this.pageSize() },
    }).subscribe({
      next: data => estado.set({data,loading:false,error:false}),
      error: () => estado.set({data:null,loading:false,error:true}),
    });
  }

  protected conteo(grupo: GrupoDetalle) {
    return this.resumen()?.resumen[grupo] ?? {arreglos:0,pedidos:0};
  }

  protected total(grupo: GrupoDetalle, filtrado = false) {
    const c = this.conteo(grupo);
    const tipo = filtrado ? this.tipo() : 'todos';
    return (tipo !== 'pedido' ? c.arreglos : 0) + (tipo !== 'arreglo' ? c.pedidos : 0);
  }

  protected selectGroup(group: GrupoEntrega) {
    this.activeGroup.set(this.activeGroup() === group ? 'cerrado' : group);
    this.page.set(1);
  }

  protected alternarProximas() {
    this.upcomingOpen.set(this.upcomingOpen() === 'si' ? 'no' : 'si');
    this.upcomingPage.set(1);
  }

  protected selectType(tipo: TipoEntrega|'todos') {
    if (tipo === this.tipo()) return;
    this.tipo.set(tipo);
    this.page.set(1);
    this.upcomingPage.set(1);
  }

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
