import { Component, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { CurrencyPipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import { ConfirmService } from '../../core/services/confirm.service';

type Persona = { id: number; nombre: string };
type Tarifa = { id: number; referencia: string; nombre: string; precio: string | null };
type Pendiente = { id: number; numero: string; id_producto: number | null; producto: string; talla: string | null; cantidad: number | null;
  modalidad: string | null; fecha_prevista: string | null; observaciones: string | null; estado: string; precio: string | null };
type Registro = { id: number; confeccionista: string; fecha: string; origen: 'confeccionista' | 'administradora'; producto: string;
  cantidad: number; precio: string; subtotal: string; pedido: string | null; observaciones: string | null; estado: string };
type FilaCruce = { fecha: string; producto: string; confeccionista: number; administradora: number; diferencia: number; por_pagar: string };
type Cruce = { filas: FilaCruce[]; diferencias: number; total_por_pagar: string };
type Pago = { id: number; confeccionista: string; desde: string; hasta: string; cantidad: number; total: string; forma_pago: string; fecha_pago: string; observaciones: string | null };
type Resumen = { semana: number; pendientes: number; por_cobrar: string };
type TipoPago = { id_tipo_pago: number; tipo_pago: string };
type Pestana = 'trabajo' | 'registros' | 'cruce' | 'pagos' | 'tarifas';

const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const inicioMes = () => hoy().slice(0, 8) + '01';

@Component({ imports: [CurrencyPipe], templateUrl: './confecciones.html', styleUrl: './confecciones.css' })
export class Confecciones {
  private readonly http = inject(HttpClient);
  protected readonly auth = inject(AuthService);
  private readonly confirm = inject(ConfirmService);
  private readonly base = environment.apiUrl + '/confecciones';

  /** La administradora gestiona; la confeccionista solo ve y registra lo suyo. */
  protected readonly gestor = computed(() => this.auth.canManage('confecciones'));
  protected readonly pestana = signal<Pestana>('trabajo');
  protected readonly error = signal('');
  protected readonly estado = signal('');
  protected readonly ocupado = signal(false);

  protected readonly personas = signal<Persona[]>([]);
  protected readonly persona = signal('');
  protected readonly desde = signal(inicioMes());
  protected readonly hasta = signal(hoy());

  protected readonly tarifas = signal<Tarifa[]>([]);
  protected readonly conPrecio = computed(() => this.tarifas().filter(t => t.precio !== null));
  protected readonly pendientes = signal<Pendiente[]>([]);
  protected readonly registros = signal<Registro[]>([]);
  protected readonly cruce = signal<Cruce | null>(null);
  protected readonly pagos = signal<Pago[]>([]);
  protected readonly resumen = signal<Resumen | null>(null);
  protected readonly tiposPago = signal<TipoPago[]>([]);
  protected readonly filtroTarifa = signal('');
  protected readonly tarifasVisibles = computed(() => {
    const q = this.filtroTarifa().trim().toLowerCase();
    return q ? this.tarifas().filter(t => (t.nombre + ' ' + t.referencia).toLowerCase().includes(q)) : this.tarifas();
  });

  constructor() { void this.iniciar(); }

  private async iniciar() {
    await this.cargarTarifas();
    if (this.gestor()) {
      try {
        const [p, t] = await Promise.all([
          firstValueFrom(this.http.get<Persona[]>(this.base + '/confeccionistas')),
          firstValueFrom(this.http.get<TipoPago[]>(environment.apiUrl + '/tipos-pago')),
        ]);
        this.personas.set(p); this.tiposPago.set(t);
        if (p.length) this.persona.set(String(p[0].id));
      } catch (e) { this.mensaje(e); }
    }
    await this.cargarPestana();
  }

  private params(extra: Record<string, string> = {}) {
    const p: Record<string, string> = { ...extra };
    if (this.gestor() && this.persona()) p['confeccionista'] = this.persona();
    return p;
  }
  private mensaje(e: unknown) {
    this.error.set(e instanceof HttpErrorResponse && typeof e.error?.error === 'string' ? e.error.error : 'No se pudo completar la operación.');
  }

  protected async elegir(p: Pestana) { this.pestana.set(p); this.error.set(''); this.estado.set(''); await this.cargarPestana(); }
  protected async cambiarPersona(id: string) { this.persona.set(id); await this.cargarPestana(); }
  protected async cambiarRango(desde: string, hasta: string) { this.desde.set(desde); this.hasta.set(hasta); await this.cargarPestana(); }

  protected async cargarPestana() {
    const rango = { desde: this.desde(), hasta: this.hasta() };
    try {
      switch (this.pestana()) {
        case 'trabajo':
          this.pendientes.set(await firstValueFrom(this.http.get<Pendiente[]>(this.base + '/pendientes')));
          if (!this.gestor() || this.persona()) this.resumen.set(await firstValueFrom(this.http.get<Resumen>(this.base + '/resumen', { params: this.params() })));
          break;
        case 'registros':
          this.registros.set(await firstValueFrom(this.http.get<Registro[]>(this.base + '/registros', { params: this.params(rango) })));
          break;
        case 'cruce':
          this.cruce.set(this.gestor() && !this.persona() ? null
            : await firstValueFrom(this.http.get<Cruce>(this.base + '/cruce', { params: this.params(rango) })));
          break;
        case 'pagos':
          this.pagos.set(await firstValueFrom(this.http.get<Pago[]>(this.base + '/pagos', { params: this.params() })));
          break;
        case 'tarifas':
          await this.cargarTarifas();
      }
    } catch (e) { this.mensaje(e); }
  }
  private async cargarTarifas() {
    try { this.tarifas.set(await firstValueFrom(this.http.get<Tarifa[]>(this.base + '/tarifas'))); } catch (e) { this.mensaje(e); }
  }

  private async escribir(fn: () => Promise<unknown>, msg: string) {
    if (this.ocupado()) return false;
    this.error.set(''); this.estado.set(''); this.ocupado.set(true);
    try { await fn(); this.estado.set(msg); await this.cargarPestana(); return true; }
    catch (e) { this.mensaje(e); return false; }
    finally { this.ocupado.set(false); }
  }

  protected async terminar(p: Pendiente) {
    const quien = this.gestor() ? this.personas().find(x => String(x.id) === this.persona())?.nombre : null;
    if (this.gestor() && !quien) { this.error.set('Selecciona primero la confeccionista que lo hizo.'); return; }
    const ok = await this.confirm.ask({
      title: 'Marcar como terminado',
      message: `El pedido #${p.numero} (${p.producto}) quedará ${quien ? 'a nombre de ' + quien : 'a tu nombre'} con la fecha de hoy y pasará a Listo.`,
      confirmLabel: 'Terminado', tone: 'warning',
    });
    if (ok) await this.escribir(() => firstValueFrom(this.http.post(this.base + '/pedidos/' + p.id + '/terminar', this.params())), `Pedido #${p.numero} terminado y en Listo.`);
  }

  protected async registrar(form: HTMLFormElement) {
    const f = new FormData(form);
    const body: Record<string, unknown> = { ...this.params(), producto: f.get('producto'), cantidad: Number(f.get('cantidad')), observaciones: f.get('observaciones') || null };
    if (this.gestor()) { body['origen'] = f.get('origen'); if (f.get('fecha')) body['fecha'] = f.get('fecha'); }
    if (await this.escribir(() => firstValueFrom(this.http.post(this.base + '/registros', body)), 'Trabajo registrado.')) form.reset();
  }

  protected async borrar(r: Registro) {
    const ok = await this.confirm.ask({ title: 'Borrar registro', message: `Se borrará "${r.cantidad} × ${r.producto}" del ${r.fecha}.`, confirmLabel: 'Borrar', tone: 'warning' });
    if (ok) await this.escribir(() => firstValueFrom(this.http.delete(this.base + '/registros/' + r.id)), 'Registro borrado.');
  }

  protected async guardarTarifa(t: Tarifa, valor: string) {
    if (valor === '' || Number(valor) < 0) { this.error.set('Ingresa un precio válido.'); return; }
    await this.escribir(() => firstValueFrom(this.http.put(this.base + '/tarifas/' + t.id, { precio: String(valor) })), `Precio de ${t.nombre} guardado.`);
  }

  protected async pagar(form: HTMLFormElement) {
    const c = this.cruce(); const f = new FormData(form);
    if (!c || c.total_por_pagar === '0.00') { this.error.set('No hay trabajos pendientes por pagar en esas fechas.'); return; }
    const metodo = this.tiposPago().find(t => String(t.id_tipo_pago) === f.get('metodo'))?.tipo_pago ?? '';
    const ok = await this.confirm.ask({
      title: 'Registrar pago',
      message: `Se pagarán $${Number(c.total_por_pagar).toLocaleString('es-CO')} en ${metodo}, del ${this.desde()} al ${this.hasta()}.` +
        (c.diferencias ? ` Ojo: hay ${c.diferencias} diferencia(s) sin revisar en el cruce.` : ''),
      confirmLabel: 'Pagar', tone: 'warning',
    });
    if (ok) await this.escribir(() => firstValueFrom(this.http.post(this.base + '/pagos', {
      confeccionista: this.persona(), desde: this.desde(), hasta: this.hasta(), metodo: f.get('metodo'), observaciones: f.get('observaciones') || null,
    })), 'Pago registrado.');
  }
}
