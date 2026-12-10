import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { HistorialCompras } from './historial-compras';

describe('Historial de ventas', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('consulta solo totales con el panel cerrado y pide el detalle al abrirlo', async () => {
    TestBed.configureTestingModule({providers:[provideRouter([]),provideHttpClient(),provideHttpClientTesting(),
      {provide:AuthService,useValue:{canView:()=>true,canManage:()=>true}},
    ]});
    const f=TestBed.createComponent(HistorialCompras),h=TestBed.inject(HttpTestingController);
    f.componentRef.setInput('cliente',2);
    f.componentRef.setInput('detalleAbierto',false);
    f.detectChanges();
    const cerrado=h.expectOne(r=>r.url.endsWith('/ventas-productos/clientes/2'));
    expect(cerrado.request.params.keys()).toEqual(['soloResumen']);
    cerrado.flush({saldoVentas:{pendiente:'10000.00',cantidad:1,porConciliar:0}});
    await f.whenStable();
    expect(f.componentInstance.saldoVentas()?.pendiente).toBe('10000.00');
    f.componentRef.setInput('detalleAbierto',true);
    f.detectChanges();
    const abierto=h.expectOne(r=>r.url.endsWith('/ventas-productos/clientes/2'));
    expect(abierto.request.params.get('porPagina')).toMatch(/^(10|20)$/);
    expect(abierto.request.params.has('soloResumen')).toBe(false);
    abierto.flush({saldoVentas:{pendiente:'10000.00',cantidad:1,porConciliar:0,detalle:[]},confecciones:[],documentos:[],anteriores:[]});
    await f.whenStable();
    h.verify();
  });
  it('muestra pedidos entregados sin factura en Todas las ventas y enlaza al detalle correcto', async () => {
    TestBed.configureTestingModule({providers:[provideRouter([]),provideHttpClient(),provideHttpClientTesting(),
      {provide:AuthService,useValue:{canView:()=>true,canManage:()=>false}},
    ]});
    const f=TestBed.createComponent(HistorialCompras),h=TestBed.inject(HttpTestingController);
    f.componentRef.setInput('cliente',2);
    f.detectChanges();
    const req=h.expectOne(r=>r.url.endsWith('/ventas-productos/clientes/2'));
    expect(req.request.params.get('paginaAnteriores')).toBe('1');
    req.flush({saldoVentas:{pendiente:'0.00',cantidad:0,porConciliar:0,detalle:[]},
      totalDocumentos:0,documentos:[],totalConfecciones:0,confecciones:[],totalAnteriores:1,
      anteriores:[{id:'171',numero:'902',documento:null,producto:'Producto de prueba',talla:'Sobre medidas',
        estado:'Entregado',fecha:'2026-11-27'}]});
    await f.whenStable();
    f.detectChanges();
    const el=f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Pedido #902');
    expect(el.textContent).toContain('Entregado');
    expect(el.textContent).not.toContain('Aún no hay ventas');
    expect(el.textContent).not.toContain('Asociar documento');
    expect(el.textContent).not.toContain('Registrar pago');
    expect(el.querySelector('a[aria-label="Ver detalle y pagos del pedido #902"]')?.getAttribute('href'))
      .toBe('/clientes/2/pedidos?pedido=171');
    h.verify();
  });
  it('permite consultar el saldo desde la ficha antes de vincular el cliente', () => {
    TestBed.configureTestingModule({ providers: [
      provideRouter([]), provideHttpClient(), { provide: AuthService, useValue: {} },
    ]});
    const f=TestBed.createComponent(HistorialCompras);
    expect(f.componentInstance.saldoVentas()).toBeNull();
  });
});
