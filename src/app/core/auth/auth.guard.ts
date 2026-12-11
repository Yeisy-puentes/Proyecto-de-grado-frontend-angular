import { puedeRegistrarPagosMasivos } from './pagos-masivos';
import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = () =>
  inject(AuthService).isAuthenticated() ? true : inject(Router).createUrlTree(['/login']);

export const guestGuard: CanActivateFn = () =>
  inject(AuthService).isAuthenticated() ? inject(Router).createUrlTree(['/inicio']) : true;

export const adminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isAuthenticated()) return router.createUrlTree(['/login']);
  return auth.user()?.nombre_rol === 'Superadministrador' ? true : router.createUrlTree(['/sin-acceso']);
};

export const livePermissionGuard: CanActivateChildFn = async (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isAuthenticated()) return router.createUrlTree(['/login']);
  const path=route.routeConfig?.path;
  if(path==='sin-acceso'||path==='configuracion-sin-conexion')return true;
  const onlineOnly=route.data['requiereServidor']===true;
  if(!await auth.refreshAccess(!onlineOnly)){
    if(!auth.isAuthenticated())return router.createUrlTree(['/login']);
    if(onlineOnly&&!auth.disponibleEnServidor())return router.createUrlTree(['/configuracion-sin-conexion']);
    return router.createUrlTree(['/sin-acceso']);
  }
  if (route.routeConfig?.path === 'inicio') return router.createUrlTree([auth.home()]);
  const screen = route.data['screen'] as string | undefined;
  return !screen || auth.canView(screen) ? true : router.createUrlTree(['/sin-acceso']);
};

export const settingsGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return (auth.puedePrepararDispositivo() || puedeRegistrarPagosMasivos(auth.user()?.nombre_rol) || auth.canView('series-documentos'))
    ? true : inject(Router).createUrlTree(['/sin-acceso']);
};
