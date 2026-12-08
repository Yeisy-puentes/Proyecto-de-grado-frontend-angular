import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { PorCobrar } from './por-cobrar';

describe('Informe Por cobrar', () => {
  afterEach(()=>TestBed.resetTestingModule());
  it('marca las filas por revisar y enlaza al saldo exacto', async()=>{
    TestBed.configureTestingModule({providers:[provideRouter([]),provideHttpClient(),provideHttpClientTesting(),
      {provide:AuthService,useValue:{canView:()=>true}}]});
    const f=TestBed.createComponent(PorCobrar);
    f.detectChanges();
    const http=TestBed.inject(HttpTestingController);
    http.expectOne(r=>r.url.endsWith('/reportes/por-cobrar')&&r.params.get('pagina')==='1').flush({
      resumen:{cantidad:1,total:'10000.00',arreglos:0,pedidos:1,revisar:1,totalRevisar:'10000.00'},
      pagina:1,pageSize:20,items:[{tipo:'pedido',id:'7',numero:'1207',clienteId:2,cliente:'Cliente ficticio',
        detalle:'Pedido',estado:'Entregado',fecha:'2026-12-01',saldo:'10000.00',revisar:1}]
    });
    await f.whenStable();
    f.detectChanges();
    const link=f.nativeElement.querySelector('a');
    expect(link.textContent.trim()).toBe('Ver saldo');
    expect(link.getAttribute('href')).toBe('/clientes/2?saldo=pedido-7#compras-cliente');
    expect(f.nativeElement.querySelector('.cobrar-revisar').textContent).toBe('Por revisar');
    http.verify();
  });
});
