import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { adminGuard } from '../../core/auth/auth.guard';
import { environment } from '../../../environments/environment';
import { Users } from './users';

describe('Interfajas Usuarios', () => {
  let fx: ComponentFixture<Users>;
  let mock: HttpTestingController;
  const roles = [{id_rol:1,nombre_rol:'Superadministrador'},{id_rol:2,nombre_rol:'Empleado'}];
  const admin = {id_usuario:1,nombre_completo:'Responsable',correo:'owner@example.test',id_rol:1,nombre_rol:'Superadministrador',activo:1};
  let role: string;
  let inSession: boolean;
  beforeEach(async () => {
    role='Superadministrador';inSession=true;
    await TestBed.configureTestingModule({imports:[Users],providers:[
      provideHttpClient(), provideHttpClientTesting(),
      {provide:AuthService,useValue:{user:()=>({sub:1,nombre_rol:role}),isAuthenticated:()=>inSession}},
      provideRouter([]),
    ]}).compileComponents();
    mock=TestBed.inject(HttpTestingController);
    fx=TestBed.createComponent(Users);
  });
  afterEach(()=>{try {mock.verify();} finally {TestBed.resetTestingModule();} });

  async function open() {
    const p=fx.componentInstance.load();
    mock.expectOne(environment.apiUrl + '/usuarios').flush([admin]);
    mock.expectOne(environment.apiUrl + '/roles').flush(roles);
    await p;
    return fx.componentInstance;
  }

  it('permite el acceso solo al administrador autenticado', () => {
    const run = () => TestBed.runInInjectionContext(() => adminGuard({} as never,{} as never));
    expect(run()).toBe(true);
    const router = TestBed.inject(Router);
    role='Empleado';expect(router.serializeUrl(run() as never)).toBe('/sin-acceso');
    inSession=false;expect(router.serializeUrl(run() as never)).toBe('/login');
  });
  it('pide elegir un rol y crea una cuenta sin retener la contraseña',async()=>{
    const c=await open();
    c.begin();
    expect(c.form.controls.role.value).toBe(0);
    c.form.patchValue({name:'Equipo de prueba',email:'team@example.test',password:'testing-abcd-1234'});
    await c.save();
    mock.expectNone(environment.apiUrl + '/usuarios');
    expect(c.editError()).toContain('rol');
    c.form.controls.role.setValue(2);
    const save=c.save();
    const req=mock.expectOne(environment.apiUrl + '/usuarios');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({nombre_completo:'Equipo de prueba',correo:'team@example.test',id_rol:2,activo:true,contrasena:'testing-abcd-1234'});
    req.flush({id_usuario:2,nombre_completo:'Equipo de prueba',correo:'team@example.test',id_rol:2,nombre_rol:'Empleado',activo:1});
    await save;
    expect(c.form.controls.password.value).toBe('');
    expect(c.filtered()).toHaveLength(2);
    expect(c.formOpen()).toBe(false);
  });
  it('no permite desactivar o degradar al propio administrador y no envía contraseña al editar',async()=>{
    const c=await open();
    c.begin(admin);
    expect(c.form.controls.role.disabled).toBe(true);
    expect(c.form.controls.enabled.disabled).toBe(true);
    c.form.patchValue({role:2,enabled:false,name:'Nombre editado'});
    const save=c.save();
    const req=mock.expectOne(environment.apiUrl + '/usuarios/1');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body.id_rol).toBe(1);
    expect(req.request.body.activo).toBe(true);
    expect(req.request.body.contrasena).toBeUndefined();
    req.flush(admin);
    await save;
  });
  it('rechaza una contraseña corta antes de enviar',async()=>{
    const c=await open();
    c.begin();
    c.form.patchValue({name:'Prueba',email:'team@example.test',password:'123456',role:2});
    await c.save();
    mock.expectNone(environment.apiUrl + '/usuarios');
    expect(c.editError()).toContain('12 caracteres');
  });
});
