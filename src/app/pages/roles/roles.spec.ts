import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import { livePermissionGuard } from '../../core/auth/auth.guard';
import { Roles } from './roles';

describe('Roles y permisos', () => {
  const endpoint = environment.apiUrl + '/roles';
  const admin = { id_rol: 1, nombre_rol: 'Superadministrador', protegido: true, permisos: ['clientes:ver'] };
  let mock: HttpTestingController;
  let canView = false;
  let authenticated = true;
  let refreshed = true;
  beforeEach(() => {
    canView = false; authenticated = true; refreshed = true;
    TestBed.configureTestingModule({ imports: [Roles], providers: [
      provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: AuthService, useValue: {
        isAuthenticated: () => authenticated, refreshAccess: async () => refreshed,
        canView: () => canView, home: () => '/clientes',
      }},
    ]});
    mock = TestBed.inject(HttpTestingController);
  });
  afterEach(() => mock.verify());
  it('crea un perfil con los permisos seleccionados y conserva el rol fijo', async () => {
    const c = TestBed.createComponent(Roles).componentInstance;
    const load = c.load();
    mock.expectOne(endpoint).flush([admin]);
    mock.expectOne(endpoint + '/pantallas').flush([{clave:'clientes',nombre:'Clientes',editable:true}]);
    await load;
    c.begin(admin);
    expect(c.open()).toBe(false);
    c.begin();
    c.name.set('Recepción');
    c.update('clientes','gestionar');
    const saving = c.save();
    const req = mock.expectOne(endpoint);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({nombre_rol:'Recepción', permisos:['clientes:ver','clientes:gestionar']});
    req.flush({id_rol:3,nombre_rol:'Recepción',permisos:['clientes:ver','clientes:gestionar'],protegido:false});
    await saving;
    expect(c.roles()).toHaveLength(2);
    expect(c.open()).toBe(false);
  });
  it('permite renombrar Empleado manteniendo el mismo rol y permisos', async () => {
    const c = TestBed.createComponent(Roles).componentInstance;
    const rol = {id_rol:2,nombre_rol:'Empleado',protegido:false,permisos:['clientes:ver']};
    const load = c.load();
    mock.expectOne(endpoint).flush([admin,rol]);
    mock.expectOne(endpoint + '/pantallas').flush([{clave:'clientes',nombre:'Clientes',editable:true}]);
    await load;
    c.begin(rol);
    expect(c.fixedName()).toBe(false);
    c.name.set('Atención al cliente');
    const saving=c.save();
    const req=mock.expectOne(endpoint+'/2');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({nombre_rol:'Atención al cliente',permisos:['clientes:ver']});
    req.flush({...rol,nombre_rol:'Atención al cliente'});
    await saving;
    expect(c.roles().find(x=>x.id_rol===2)?.nombre_rol).toBe('Atención al cliente');
    c.begin({...rol,nombre_rol:'Administrador'});
    expect(c.fixedName()).toBe(true);
  });
  it('consulta permisos vigentes antes de dejar abrir una URL protegida', async () => {
    const router = TestBed.inject(Router);
    const run = () => TestBed.runInInjectionContext(() => livePermissionGuard({data:{screen:'clientes'}} as never,{} as never));
    expect(router.serializeUrl((await run()) as never)).toBe('/sin-acceso');
    canView = true;
    expect(await run()).toBe(true);
    refreshed = false;
    expect(router.serializeUrl((await run()) as never)).toBe('/sin-acceso');
    authenticated = false;
    expect(router.serializeUrl((await run()) as never)).toBe('/login');
  });
});
