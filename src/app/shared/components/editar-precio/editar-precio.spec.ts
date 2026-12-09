import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { expect, it } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { EditarPrecio } from './editar-precio';

it('oculta la edición a empleados y entregados; el administrador puede guardar el precio unitario', async () => {
  const user = signal({ nombre_rol:'Empleado' });
  TestBed.configureTestingModule({ providers:[
    provideHttpClient(), provideHttpClientTesting(), {provide:AuthService,useValue:{user,canManage:()=>true}},
  ] });
  const fixture = TestBed.createComponent(EditarPrecio);
  const http = TestBed.inject(HttpTestingController);
  const el = fixture.nativeElement as HTMLElement;
  fixture.componentRef.setInput('tipo','pedido');
  fixture.componentRef.setInput('referencia','8');
  fixture.componentRef.setInput('actual','6500.00');
  fixture.componentRef.setInput('activo',true);
  fixture.detectChanges();
  expect(el.querySelector('button')).toBeNull();
  user.set({ nombre_rol:'Administrador' });
  fixture.componentRef.setInput('activo',false);
  fixture.detectChanges();
  expect(el.querySelector('button')).toBeNull();
  fixture.componentRef.setInput('activo',true);
  fixture.detectChanges();
  const dialog = el.querySelector('dialog')!;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  el.querySelector('button')!.click();
  fixture.detectChanges();
  expect(el.textContent).toContain('Nuevo precio unitario');
  const input = el.querySelector('input')!;
  expect(input.value).toBe('6500.00');
  input.value = '7100,01';
  input.dispatchEvent(new Event('input'));
  el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable:true }));
  const req = http.expectOne(r => r.method==='PATCH' && r.url.endsWith('/precios-trabajos/pedidos/8'));
  expect(req.request.body).toEqual({ precio:'7100.01' });
  req.flush({ valor:'21300.03' });
  await fixture.whenStable();
  fixture.detectChanges();
  expect(el.querySelector('[role=status]')?.textContent).toContain('Precio actualizado');
  http.verify();
});
