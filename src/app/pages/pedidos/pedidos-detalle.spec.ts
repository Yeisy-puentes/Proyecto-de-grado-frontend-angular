import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { OfflineService } from '../../core/offline/offline.service';
import { AuthService } from '../../core/auth/auth.service';
import { expect, it } from 'vitest';
import { Pedidos } from './pedidos';

it('abre un panel lateral con el precio en las acciones inferiores solo para un pedido activo', () => {
  const user=signal({sub:1,nombre_rol:'Administrador',preferenciasPaginacion:{pedidos:20}});
  TestBed.configureTestingModule({ providers:[
    provideRouter([]),provideHttpClient(),provideHttpClientTesting(),
    {provide:OfflineService,useValue:{pending:signal([]),orderSync:signal(0), saleSync:signal(0), pendingOrders:signal([])}},
    {provide:AuthService,useValue:{canManage:()=>true,canView:()=>true,user,guardarTamanoPagina:async (_vista:string,n:number)=>{user.update(x=>({...x,preferenciasPaginacion:{pedidos:n}}));return true;}}},
  ] });
  const f=TestBed.createComponent(Pedidos);
  const h=TestBed.inject(HttpTestingController);
  const orden={id:'81',numero:'7793',cliente_id:4,cliente:'Cliente de prueba',producto:'Producto de prueba',
    talla:'M',cantidad:2,valor:'50000.00',precio_unitario:'25000.00',descuento:'0.00',saldo:'40000.00',pagado:'10000.00',pagos:[]};
  h.expectOne(r=>r.url.endsWith('/pedidos-productos')).flush({
    pedidos:[{...orden,estado:'En confección'},{...orden,id:'82',numero:'7794',estado:'Entregado'}],total:62,pagina:1,
  });
  h.expectOne(r=>r.url.endsWith('/pedidos-productos/catalogo')).flush({productos:[],tipos:[]});
  f.detectChanges();
  const el=f.nativeElement as HTMLElement;
  const abrir=(numero:string)=>{el.querySelector<HTMLButtonElement>('button[aria-label="Ver detalle del pedido #'+numero+'"]')!.click(); f.detectChanges();};
  abrir('7793');
  h.expectOne(r=>r.url.endsWith('/bajas-trabajo/elegibilidad/pedido/81')).flush({ elegible:false });
  expect(el.querySelector('[aria-label="Detalle del pedido #7793"] footer button.precio-trigger')).not.toBeNull();
  el.querySelector<HTMLButtonElement>('button[aria-label="Cerrar detalle"]')!.click();f.detectChanges();
  expect(el.querySelector('.pedido-lateral')).toBeNull();
  abrir('7794');
  expect(el.querySelector('[aria-label="Detalle del pedido #7794"] footer button.precio-trigger')).toBeNull();
  el.querySelector<HTMLButtonElement>('button[aria-label="Cerrar detalle"]')!.click();f.detectChanges();
  const scrollRoot = (document.scrollingElement ?? document.documentElement) as HTMLElement;
  if(!scrollRoot.scrollTo) scrollRoot.scrollTo=()=>{};
  el.querySelector<HTMLButtonElement>('button[aria-label="Página 2"]')!.click();
  h.expectOne(r=>r.params.get('pagina')==='2'&&r.params.get('porPagina')==='20')
    .flush({pedidos:[],total:62,pagina:2});
  f.detectChanges();
  const select=el.querySelector<HTMLSelectElement>('.pagination__size select')!;
  expect(Array.from(select.options).map(x=>x.value)).toEqual(['5','10','20','50']);
  expect(select.value).toBe('20');
  select.value='50';select.dispatchEvent(new Event('change'));
  h.expectOne(r=>r.params.get('pagina')==='1'&&r.params.get('porPagina')==='50')
    .flush({pedidos:[],total:62,pagina:1});
  h.verify();
});
