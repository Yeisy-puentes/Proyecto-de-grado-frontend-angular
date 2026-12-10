import { By } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { environment } from '../../../environments/environment';
import { Configuracion } from './configuracion';
import { ConfiguracionCorreo } from './correo';

describe('Configuración centralizada', () => {
  const smtp = environment.apiUrl + '/configuracion/correo';
  const factura = environment.apiUrl + '/series-documentos';
  const draft = {host:'smtp.example.com',mode:'tls',port:465,user:'avisos@example.com',from:'avisos@example.com',replyTo:'',passwordConfigured:true};
  const state = {draft,enabled:false,revision:1,allowedHosts:['smtp.example.com'],serverReady:true};
  let role: string;
  let http: HttpTestingController;
  beforeEach(() => {
    role = 'Superadministrador';
    TestBed.configureTestingModule({providers:[
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      {provide:AuthService,useValue:{user:()=>({nombre_rol:role,sub:1}),canView:(s:string)=>s==='series-documentos'&&role!=='Empleado',canManage:()=>true,puedePrepararDispositivo:()=>true,disponibleEnServidor:()=>true,isAuthenticated:()=>true}},
    ]});
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(()=>http.verify());
  it('reúne correo, facturas, usuarios y roles para el superadministrador',async()=>{
    const f=TestBed.createComponent(Configuracion);
    f.detectChanges();
    http.expectOne(smtp).flush(state);
    await f.whenStable();
    f.detectChanges();
    const names=Array.from(f.nativeElement.querySelectorAll('nav a'),(a:Element)=>a.textContent?.trim());
    expect(names).toEqual(['Correo','Facturas y remisiones','Usuarios','Roles y permisos','Registrar pagos masivos','Uso sin conexión']);
    const current = f.nativeElement.querySelector('.settings-tab[aria-current="page"]');
    expect(current.id).toBe('config-tab-correo');
    expect(f.nativeElement.querySelector('#settings-section').getAttribute('aria-labelledby')).toBe(current.id);
  });
  it('el administrador operativo ve facturas y pagos masivos; no consulta correo',async()=>{
    role='Administrador';
    const f=TestBed.createComponent(Configuracion);
    f.detectChanges();
    http.expectOne(factura).flush({series:[],base:[],hoy:'2026-12-08'});
    await f.whenStable();
    f.detectChanges();
    http.expectNone(smtp);
    const names=Array.from(f.nativeElement.querySelectorAll('nav a'),(a:Element)=>a.textContent?.trim());
    expect(names).toEqual(['Facturas y remisiones','Registrar pagos masivos','Uso sin conexión']);
  });
  it('un empleado solo cambia el uso sin conexión de su propio equipo',()=>{
    role='Empleado';
    const f=TestBed.createComponent(Configuracion);
    f.detectChanges();
    const names=Array.from(f.nativeElement.querySelectorAll('nav a'),(a:Element)=>a.textContent?.trim());
    expect(names).toEqual(['Uso sin conexión']);
    expect(f.nativeElement.textContent).toContain('Al activar');
    expect(f.nativeElement.textContent).toContain('Al desactivar');
    http.expectNone(smtp);
    http.expectNone(factura);
  });
  it('activar requiere confirmar y probar no activa',async()=>{
    const f=TestBed.createComponent(ConfiguracionCorreo);
    f.detectChanges();
    http.expectOne(smtp).flush(state);
    await f.whenStable();
    f.detectChanges();
    const button=(label:string)=>Array.from(f.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(b=>b.textContent?.trim()===label)!;
    const component=f.componentInstance;
    await vi.waitFor(()=>expect(component['busy']()).toBe(false));
    f.detectChanges();
    expect(button('Probar conexión').disabled).toBe(false);
    f.debugElement.queryAll(By.css('button')).find(el=>el.nativeElement===button('Probar conexión'))!.triggerEventHandler('click');

    http.expectOne(smtp+'/probar').flush({ok:true});
    await vi.waitFor(()=>expect(component['busy']()).toBe(false));
    await f.whenStable();
    f.detectChanges();
    expect(f.nativeElement.querySelector('[role="status"] .mail-verified')?.textContent).toContain('Conexión verificada');
    expect(f.nativeElement.querySelector('.mail-verified').textContent).toContain('No se envió ningún correo');
    http.expectNone(smtp+'/activar');
    f.debugElement.queryAll(By.css('button')).find(el=>el.nativeElement===button('Activar envíos'))!.triggerEventHandler('click');
    f.detectChanges();
    http.expectNone(smtp+'/activar');
    f.debugElement.queryAll(By.css('button')).find(el=>el.nativeElement===button('Confirmar'))!.triggerEventHandler('click');
    http.expectOne(smtp+'/activar').flush({...state,enabled:true,revision:2});
    await vi.waitFor(()=>expect(component['busy']()).toBe(false));
    await f.whenStable();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Envíos activos');
    expect(button('Desactivar envíos')).toBeTruthy();
    expect(f.nativeElement.querySelector('.mail-verified')).toBeNull();
    f.debugElement.queryAll(By.css('button')).find(el=>el.nativeElement===button('Probar conexión'))!.triggerEventHandler('click');
    http.expectOne(smtp+'/probar').flush({error:'No se pudo verificar SMTP.'},{status:422,statusText:'Unprocessable Entity'});
    await vi.waitFor(()=>expect(component['busy']()).toBe(false));
    f.detectChanges();
    expect(f.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('No se pudo verificar SMTP.');
    expect(f.nativeElement.querySelector('.mail-verified')).toBeNull();
  });
});
