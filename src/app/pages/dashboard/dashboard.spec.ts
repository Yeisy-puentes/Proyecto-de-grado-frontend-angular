import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expect, it } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { Dashboard } from './dashboard';

it('carga solo los contadores al inicio y consulta el detalle del grupo abierto', async () => {
  TestBed.configureTestingModule({ providers:[
    provideRouter([]),provideHttpClient(),provideHttpClientTesting(),
    {provide:AuthService,useValue:{canView:()=>true,user:()=>({sub:1,preferenciasPaginacion:{'dashboard-entregas':20}})}},
  ] });
  const fixture=TestBed.createComponent(Dashboard);
  const http=TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const conteo={arreglos:0,pedidos:0};
  http.expectOne(req=>req.url.endsWith('/dashboard-entregas/resumen')).flush({
    resumen:{hoy:{arreglos:52,pedidos:5},manana:conteo,listos:conteo,atrasadas:conteo,proximas:conteo},
    verPedidos:true,hoy:'2026-12-08',manana:'2026-12-09',
  });
  await fixture.whenStable();
  fixture.detectChanges();
  http.expectNone(req=>req.url.endsWith('/dashboard-entregas/detalle'));
  const el=fixture.nativeElement as HTMLElement;
  expect(el.querySelector('.stat-card__value')?.textContent?.trim()).toBe('57');
  el.querySelector<HTMLButtonElement>('.stat-card--button')!.click();
  fixture.detectChanges();
  const req=http.expectOne(r=>r.url.endsWith('/dashboard-entregas/detalle'));
  expect(Object.fromEntries(req.request.params.keys().map(k=>[k,req.request.params.get(k)])))
    .toEqual({grupo:'hoy',tipo:'todos',pagina:'1',porPagina:'20'});
  req.flush({items:[],paginacion:{totalRegistros:57,paginaActual:1}});
  fixture.detectChanges();
  el.querySelector<HTMLButtonElement>('.dash-filtros button:nth-child(3)')!.click();
  fixture.detectChanges();
  const filtro=http.expectOne(r=>r.params.get('grupo')==='hoy'&&r.params.get('tipo')==='pedido');
  filtro.flush({items:[],paginacion:{totalRegistros:5,paginaActual:1}});
  http.verify();
});
