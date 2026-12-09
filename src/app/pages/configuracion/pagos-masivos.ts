import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ConfirmService } from '../../core/services/confirm.service';
import { hoyColombia } from '../../core/utils/calendario-colombia';
import { apiErrorMessage } from '../../core/utils/http-error';

type Cliente = { id: string; nombre: string; cedula: string };
type Fila = { id: string; numero: string; detalle: string; estado: string; fecha: string; saldo: string };
type Metodo = { id: string; nombre: string };
type Filtros = { cliente: string; tipo: 'arreglos' | 'pedidos'; por: 'registro' | 'entrega'; desde: string; hasta: string };
type Vista = { filas: Fila[]; limitado: boolean; max: number };
type Lote = { operacion: string; cantidad: number; total: string };
type Solicitud = Filtros & { filas: Pick<Fila, 'id' | 'saldo'>[]; metodo: string; fechaPago: string; operacion: string };

@Component({ selector: 'app-pagos-masivos', templateUrl: './pagos-masivos.html', styleUrl: './pagos-masivos.css' })
export class PagosMasivos {
  private readonly http = inject(HttpClient);
  private readonly confirm = inject(ConfirmService);
  private readonly url = environment.apiUrl + '/configuracion/pagos-masivos';
  protected readonly hoy = hoyColombia();
  protected cliente = signal<Cliente | null>(null);
  protected q = signal('');
  protected clientes = signal<Cliente[]>([]);
  protected tipo = signal<Filtros['tipo']>('arreglos');
  protected por = signal<Filtros['por']>('registro');
  protected desde = signal('2010-01-01');
  protected hasta = signal(this.hoy);
  protected fechaPago = signal('');
  protected metodo = signal('');
  protected metodos = signal<Metodo[]>([]);
  protected vista = signal<Vista | null>(null);
  protected elegidos = signal<Set<string>>(new Set());
  protected buscando = signal(false);
  protected ocupado = signal(false);
  protected error = signal('');
  protected resultado = signal<Lote | null>(null);
  protected intento = signal<Solicitud | null>(null);
  protected seleccion = computed(() => this.vista()?.filas.filter(f => this.elegidos().has(f.id)) ?? []);
  protected total = computed(() => {
    const centavos = this.seleccion().reduce((sum, f) => sum + BigInt(f.saldo.replace('.', '')), 0n);
    return (centavos / 100n).toString() + '.' + (centavos % 100n).toString().padStart(2, '0');
  });
  protected moneda = (s: string) => {
    const [a, b] = s.split('.');
    return '$' + a.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (b && b !== '00' ? ',' + b : '');
  };
  protected limpiarVista(): void {
    this.vista.set(null); this.elegidos.set(new Set()); this.resultado.set(null); this.error.set('');
  }
  protected elegir(c: Cliente): void { this.cliente.set(c); this.clientes.set([]); this.limpiarVista(); }
  protected marcar(id: string, checked: boolean): void {
    this.elegidos.update(prev => { const next = new Set(prev); if (checked) next.add(id); else next.delete(id); return next; });
  }
  protected todos(checked: boolean): void {
    this.elegidos.set(new Set(checked ? this.vista()?.filas.map(x => x.id) : []));
  }
  protected async buscar(): Promise<void> {
    const q = this.q().trim();
    if (q.length < 2 || this.buscando()) return;
    this.buscando.set(true); this.error.set(''); this.clientes.set([]);
    try {
      this.clientes.set(await firstValueFrom(this.http.get<Cliente[]>(this.url + '/clientes', { params: { q } })));
      if (!this.clientes().length) this.error.set('No se encontraron clientes.');
    } catch (e) { this.error.set(apiErrorMessage(e, 'No se pudo buscar el cliente.')); }
    finally { this.buscando.set(false); }
  }
  private filtros(): Filtros | null {
    const c = this.cliente();
    if (!c || !this.desde() || !this.hasta() || this.desde() > this.hasta()) return null;
    return { cliente: c.id, tipo: this.tipo(), por: this.por(), desde: this.desde(), hasta: this.hasta() };
  }
  protected async previa(): Promise<void> {
    if (this.ocupado() || this.intento()) return;
    const f = this.filtros();
    this.limpiarVista();
    if (!f) { this.error.set('Selecciona el cliente y un rango válido.'); return; }
    this.ocupado.set(true);
    try {
      const [vista, metodos] = await Promise.all([
        firstValueFrom(this.http.get<Vista>(this.url + '/vista-previa', { params: f })),
        firstValueFrom(this.http.get<Metodo[]>(this.url + '/metodos')),
      ]);
      this.vista.set(vista); this.metodos.set(metodos);
    } catch (e) { this.error.set(apiErrorMessage(e, 'No se pudo generar la vista previa.')); }
    finally { this.ocupado.set(false); }
  }
  protected async registrar(): Promise<void> {
    if (this.ocupado()) return;
    let solicitud = this.intento();
    if (!solicitud) {
      const f = this.filtros(), seleccion = this.seleccion();
      if (!f || !seleccion.length || !this.metodo() || !this.fechaPago() || this.fechaPago() > this.hoy) return;
      this.ocupado.set(true);
      try {
        if (!await this.confirm.ask({ title:'Confirmar pagos masivos',
          message:`Registrar ${seleccion.length} pagos por un total de ${this.moneda(this.total())} para ${this.cliente()?.nombre}. No se cambiarán las entregas.`,
          confirmLabel:'Registrar pagos', tone:'warning' })) return;
        const operacion = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
        solicitud = { ...f, filas: seleccion.map(({id,saldo}) => ({id,saldo})), metodo:this.metodo(), fechaPago:this.fechaPago(), operacion };
        this.intento.set(solicitud);
      } finally { this.ocupado.set(false); }
    }
    this.ocupado.set(true); this.error.set('');
    try {
      const r = await firstValueFrom(this.http.post<Lote>(this.url + '/confirmar', solicitud));
      this.intento.set(null); this.limpiarVista(); this.resultado.set(r);
    } catch (e) {
      const status = (e as {status?:number})?.status ?? 0;
      if (status >= 400 && status < 500) {
        this.intento.set(null);
        if (status === 409) this.limpiarVista();
        this.error.set(apiErrorMessage(e, 'No se registró el lote. Revisa la selección.'));
      } else this.error.set('No se pudo confirmar el resultado. Reintenta este mismo lote para evitar duplicados.');
    } finally { this.ocupado.set(false); }
  }
}
