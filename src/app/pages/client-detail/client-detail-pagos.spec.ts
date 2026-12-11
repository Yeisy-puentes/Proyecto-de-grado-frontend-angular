import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { DEFAULT_PAYMENT_METHOD, Repair } from '../../core/models/repair.model';
import { ClientService } from '../../core/services/client.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { PaymentService } from '../../core/services/payment.service';
import { OfflineService } from '../../core/offline/offline.service';
import { RepairService } from '../../core/services/repair.service';
import { ToastService } from '../../core/services/toast.service';
import { ClientDetail } from './client-detail';

describe('Historial de arreglos: pagos posteriores a la entrega', () => {
  beforeEach(() => vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true }))));
  afterEach(() => { TestBed.resetTestingModule(); vi.unstubAllGlobals(); });

  async function setup(overrides: Partial<Repair> = {}, mayManage = true, options = { orders: false, open: true }) {
    const repair = {
      id: 8, code: 'R8', clientId: 2, status: 'entregado', description: 'Arreglo de prueba',
      receivedDate: '2026-12-08', deliveryDate: '2026-12-09', fechaRealEntrega: '2026-12-09',
      balance: 10000, cost: 15000, paid: 5000, saldoConocido: true, ...overrides,
    } as Repair;
    const repairs = signal([repair]);
    const cambios = signal(0);
    const consultarPagina = vi.fn(async (params: Record<string,string|number>) => {
      const rows = repairs().filter(r => params['vista'] !== 'activos-cliente' || r.status === 'listo');
      const saldo = repairs().filter(r => r.saldoConocido && r.balance > 0);
      return {items:rows, paginacion: {totalRegistros: rows.length, paginaActual: 1},
        resumen: {total: repairs().length, cantidad: saldo.length, pendiente: saldo.reduce((n,r)=>n+r.balance,0), porConciliar:0}};
    });
    const ask = vi.fn().mockResolvedValue(true);
    const success = vi.fn();
    const create = vi.fn(async () => {
      repairs.set([{ ...repair, balance: 0, paid: 15000 }]);
      cambios.update(n=>n+1);
      return { id: 20, repairId: 8, amount: 10000 };
    });
    const get = vi.fn((url: string) => of(url.includes('/pedidos-productos/') ? {
      total: 1, pagina: 1, pedidos: [
        { id: '41', numero: '41', producto: 'Confección de prueba', estado: 'En confección', modalidad: 'a_medida', prevista: '2026-12-10', hora: '17:30' },
        { id: '42', numero: '42', producto: 'Pedido cerrado', estado: 'Entregado' },
      ],
    } : { documentos: [], totalDocumentos: 0, confecciones: [], totalConfecciones: 0, anteriores: [],
      totalAnteriores: 0, saldoVentas: { pendiente: '0', cantidad: 0, porConciliar: 0, detalle: [] } }));
    TestBed.configureTestingModule({ providers: [
      provideRouter([]),
      { provide: HttpClient, useValue: { get } },
      { provide: AuthService, useValue: { canManage: (x: string) => x === 'arreglos' && mayManage, canView: (x: string) => x === 'pedidos' && options.orders } },
      { provide: ClientService, useValue: { fetchById: async () => ({ id: 2, name: 'Cliente ficticio' }) } },
      { provide: OfflineService, useValue: {projectRepairState:(r:unknown)=>r, pendingRepairs: signal([]), pending:signal([]), pendingSales:signal([]), pendingOrders:signal([]), repairSync:signal(0), saleSync:signal(0)} },
      { provide: RepairService, useValue: { consultarPagina, cambios } },
      { provide: PaymentService, useValue: { create, getByRepair: async () => [] } },
      { provide: ConfirmService, useValue: { ask } },
      { provide: ToastService, useValue: { success, error: vi.fn() } },
    ] });
    const fixture = TestBed.createComponent(ClientDetail);
    fixture.componentRef.setInput('id', '2');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const history = await vi.waitFor(() => {
      fixture.detectChanges();
      const toggle = fixture.nativeElement.querySelector('button[aria-controls="historial-arreglos-panel"]') as HTMLButtonElement | null;
      expect(toggle).not.toBeNull();
      return toggle!;
    });
    expect(history.getAttribute('aria-expanded')).toBe('false');
    if (options.open) history.click();
    if (!options.open) return { fixture, repair, repairs, ask, success, create, card: null!, expander: null!, get, consultarPagina };
    const card = await vi.waitFor(() => {
      fixture.detectChanges();
      const visible = fixture.nativeElement.querySelector('.repair-item') as HTMLElement | null;
      expect(visible, fixture.nativeElement.textContent?.trim().slice(-600)).not.toBeNull();
      return visible!;
    });
    const expander = card.querySelector<HTMLButtonElement>('button.repair-toggle')!;
    if (options.open && expander.getAttribute('aria-expanded') !== 'true') expander.click();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, repair, repairs, ask, success, create, card, expander, get, consultarPagina };
  }

  it('muestra los trabajos activos con ambos historiales cerrados hasta que se necesiten', async () => {
    const { fixture, get, consultarPagina } = await setup({ status: 'listo' }, true, { orders: true, open: false });
    const root = fixture.nativeElement as HTMLElement;
    const button = (id: string) => root.querySelector<HTMLButtonElement>('button[aria-controls="' + id + '"]')!;
    expect(button('historial-arreglos-panel').getAttribute('aria-expanded')).toBe('false');
    expect(button('historial-ventas-panel').getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelector<HTMLElement>('#historial-arreglos-panel')?.hidden).toBe(true);
    expect(consultarPagina.mock.calls.map(([params]) => params['vista'])).toEqual(['resumen-cliente','activos-cliente']);
    const active = root.querySelector('.active-work')!;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(active.textContent).toContain('R8');
      expect(active.textContent).toContain('Confección de prueba');
    });
    expect(active.textContent).not.toContain('Pedido cerrado');
    expect(active.querySelector('a')?.getAttribute('href')).toBe('/clientes/2/pedidos?pedido=41');
    expect(get).toHaveBeenCalledWith(expect.stringContaining('/pedidos-productos/clientes/2'), { params: { activos: '1', pagina: 1, porPagina: 10 } });
    active.querySelector<HTMLButtonElement>('button.active-work__row')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(button('historial-arreglos-panel').getAttribute('aria-expanded')).toBe('true');
    expect(button('historial-ventas-panel').getAttribute('aria-expanded')).toBe('false');
    await vi.waitFor(() => expect(consultarPagina).toHaveBeenCalledWith(expect.objectContaining({vista:'historial',id_cliente:2,id_arreglo:8,porPagina:10})));
  });

  it('cobra desde Ver acciones, no vuelve a entregar y actualiza el saldo', async () => {
    const { fixture, repairs, ask, create, success, card, expander } = await setup();
    expect(expander.textContent).toContain('Ocultar');
    const button = [...card.querySelectorAll('button')].find(x => x.textContent?.trim() === 'Registrar pago');
    expect(button).toBeDefined();
    button!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'Registrar pago' }));
    expect(ask.mock.calls[0][0].message).not.toContain('marcar');
    expect(create).toHaveBeenCalledExactlyOnceWith(8, 10000, DEFAULT_PAYMENT_METHOD, 10000);
    expect(success).toHaveBeenCalledWith('Pago registrado para R8.');
    expect(repairs()[0]).toMatchObject({ status: 'entregado', fechaRealEntrega: '2026-12-09', balance: 0 });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-repair-payment-panel')).toBeNull();
    });
  });

  it.each([
    ['pendiente', { status: 'pendiente' }, true],
    ['sin saldo', { balance: 0 }, true],
    ['por conciliar', { saldoConocido: false }, true],
    ['archivado', { estadoVisible: 'Archivado' }, true],
    ['dado de baja', { status: 'dado_de_baja' }, true],
    ['solo lectura', {}, false],
  ] as Array<[string, Partial<Repair>, boolean]>)('no ofrece el cobro si está %s', async (_name, overrides, allowed) => {
    const { card, create } = await setup(overrides, allowed);
    expect(card.querySelector('app-repair-payment-panel')).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });
});
