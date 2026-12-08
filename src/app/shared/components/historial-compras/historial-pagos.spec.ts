import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { CatalogService } from '../../../core/services/catalog.service';
import { ConfirmService } from '../../../core/services/confirm.service';
import { HistorialCompras } from './historial-compras';

describe('Pago pendiente desde Historial de ventas', () => {
  afterEach(()=>TestBed.resetTestingModule());
  it('reintenta el mismo movimiento y actualiza el saldo solo del pedido seleccionado', async()=>{
    const ask=vi.fn().mockResolvedValue(true);
    TestBed.configureTestingModule({providers:[provideRouter([]),provideHttpClient(),provideHttpClientTesting(),
      {provide:AuthService,useValue:{canManage:()=>true}},
      {provide:CatalogService,useValue:{methodId:async()=>1}},
      {provide:ConfirmService,useValue:{ask}}]});
    const f=TestBed.createComponent(HistorialCompras);
    f.componentRef.setInput('cliente',20);
    const c=f.componentInstance;
    f.detectChanges();
    const h=TestBed.inject(HttpTestingController);
    const historial=(detalle:unknown[], total:string)=>({totalAnteriores:0,documentos:[],totalDocumentos:0,
      confecciones:[],totalConfecciones:0,saldoVentas:{pendiente:total,cantidad:detalle.length,porConciliar:0,detalle}});
    const pedido=(id:string)=>({id,numero:id,saldo:'130000.00',estado:'Pedido',producto:'Producto de prueba',
      fecha:null,documentoTipo:null,documentoNumero:null});
    const a=pedido('15'),b=pedido('16');
    h.expectOne(r=>r.url.endsWith('/ventas-productos/clientes/20')).flush(historial([a,b],'260000.00'));
    await f.whenStable();
    c['prepararCobro'](a as never);
    const endpoint=(r:{url:string})=>r.url.endsWith('/pedidos-productos/clientes/20/15/movimientos');
    const esperar=async(predicate:Parameters<typeof h.match>[0])=>{
      let req:ReturnType<typeof h.match>=[];
      await vi.waitFor(()=>{req=h.match(predicate);expect(req).toHaveLength(1);});
      return req[0];
    };
    const intento=c['registrarCobro']();
    const pago=await esperar(endpoint);
    expect(pago.request.body).toMatchObject({accion:'abono',monto:'130000.00',metodo:'1'});
    pago.flush({}, {status:503,statusText:'Unavailable'});
    await intento;
    expect(c['pendienteVerificacion']()).toBe(true);
    const reintento=c['registrarCobro']();
    const pago2=await esperar(endpoint);
    expect(pago2.request.body).toEqual(pago.request.body);
    pago2.flush({ok:true});
    (await esperar(r=>r.url.endsWith('/ventas-productos/clientes/20'))).flush(historial([b],'130000.00'));
    await reintento;
    expect(ask).toHaveBeenCalledTimes(1);
    expect(c.saldoVentas()?.detalle?.map(p=>p.id)).toEqual(['16']);
    h.verify();
  });
});
