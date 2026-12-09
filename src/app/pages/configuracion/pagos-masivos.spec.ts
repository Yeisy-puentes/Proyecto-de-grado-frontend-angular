import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmService } from '../../core/services/confirm.service';
import { PagosMasivos } from './pagos-masivos';

describe('Registro masivo de pagos', () => {
  it('permite elegir fecha de entrega, revisar un subtotal y envía solo la selección confirmada', async () => {
    const ask=vi.fn().mockResolvedValue(true);
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:ConfirmService,useValue:{ask}}]});
    const fixture=TestBed.createComponent(PagosMasivos);
    const c=fixture.componentInstance;
    const http=TestBed.inject(HttpTestingController);
    c['elegir']({id:'5',nombre:'Cliente de prueba',cedula:'123'});
    c['por'].set('entrega');
    const preview=c['previa']();
    http.expectOne(r=>r.url.endsWith('/vista-previa')&&r.params.get('por')==='entrega'&&r.params.get('desde')==='2010-01-01').flush({max:50,limitado:false,filas:[
      {id:'7',numero:'R7',detalle:'Historial A',estado:'Entregado',fecha:'2026-12-08',saldo:'8000.00'},
      {id:'8',numero:'R8',detalle:'Historial B',estado:'Listo',fecha:'2026-12-08',saldo:'10000.25'},
    ]});
    http.expectOne(r=>r.url.endsWith('/metodos')).flush([{id:'1',nombre:'Efectivo'}]);
    await preview;
    c['marcar']('8',true);
    c['metodo'].set('1');c['fechaPago'].set(c['hoy']);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Historial B');
    expect(fixture.nativeElement.querySelector('.batch-total').textContent).toContain('$10.000,25');
    const submit=c['registrar']();
    await vi.waitFor(()=>expect(c['intento']()).not.toBeNull());
    const post=http.expectOne(r=>r.url.endsWith('/confirmar'));
    expect(post.request.body.filas).toEqual([{id:'8',saldo:'10000.25'}]);
    expect(post.request.body.fechaPago).toBe(c['hoy']);
    post.flush({operacion:post.request.body.operacion,cantidad:1,total:'10000.25'});
    await submit;
    expect(ask).toHaveBeenCalledOnce();
    expect(c['resultado']()?.cantidad).toBe(1);
    http.verify();
    TestBed.resetTestingModule();
  });
});
