import { Routes } from '@angular/router';
import { adminGuard, authGuard, guestGuard, livePermissionGuard } from './core/auth/auth.guard';
import { MainLayout } from './layout/main-layout/main-layout';
import { Login } from './pages/login/login';

export const routes: Routes = [
  { path: 'login', component: Login, canActivate: [guestGuard], title: 'Iniciar Sesión · Interfajas' },
  // Enlace del correo de recuperación (sin guard: debe abrir aunque haya una sesión iniciada).
  {
    path: 'restablecer-contrasena',
    component: Login,
    data: { mode: 'reset' },
    title: 'Restablecer contraseña · Interfajas',
  },
  {
    path: '',
    component: MainLayout,
    canActivate: [authGuard],
    canActivateChild: [livePermissionGuard],
    children: [
      { path: 'inicio', loadComponent: () => import('./pages/roles/no-access').then(m => m.NoAccess) },
      { path: 'sin-acceso', title: 'Sin acceso · Interfajas', loadComponent: () => import('./pages/roles/no-access').then(m => m.NoAccess) },
      { path: 'roles', title: 'Roles y permisos · Interfajas', canActivate: [adminGuard], loadComponent: () => import('./pages/roles/roles').then(m => m.Roles) },
      { path: 'series-documentos', title: 'Facturas y remisiones · Interfajas', data: { screen: 'series-documentos' }, loadComponent: () => import('./pages/series-documentos/series-documentos').then(m => m.SeriesDocumentos) },
      { path: 'usuarios', title: 'Usuarios · Interfajas', canActivate: [adminGuard], loadComponent: () => import('./pages/users/users').then(m => m.Users) },
      {
        path: 'dashboard',
        data: { screen: 'dashboard' },
        title: 'Dashboard · Interfajas',
        loadComponent: () => import('./pages/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'arreglos',
        data: { screen: 'arreglos' },
        title: 'Arreglos · Interfajas',
        loadComponent: () => import('./pages/repairs/repairs').then((m) => m.Repairs),
      },
      {
        path: 'pedidos',
        data: { screen: 'pedidos' },
        title: 'Gestión de pedidos · Interfajas',
        loadComponent: () => import('./pages/pedidos/pedidos').then(m => m.Pedidos),
      },
      {
        path: 'agenda',
        data: { screen: 'agenda' },
        title: 'Agenda · Interfajas',
        loadComponent: () => import('./pages/agenda/agenda').then((m) => m.Agenda),
      },
      {
        path: 'clientes',
        data: { screen: 'clientes' },
        title: 'Clientes · Interfajas',
        loadComponent: () => import('./pages/clients/clients').then((m) => m.Clients),
      },
      {
        path: 'productos',
        data: { screen: 'productos' },
        title: 'Productos · Interfajas',
        loadComponent: () => import('./pages/catalogo/catalogo').then(m => m.Catalogo),
      },
      {
        path: 'clientes/:id/pedidos',
        data: { screen: 'pedidos' },
        title: 'Pedidos de productos · Interfajas',
        loadComponent: () => import('./pages/pedidos/pedidos').then(m => m.Pedidos),
      },
      {
        path: 'clientes/:id/medidas',
        data: { screen: 'clientes' },
        title: 'Medidas · Interfajas',
        loadComponent: () => import('./pages/medidas/medidas').then(m => m.Medidas),
      },
      {
        path: 'clientes/:id',
        data: { screen: 'clientes' },
        title: 'Detalle de Cliente · Interfajas',
        loadComponent: () => import('./pages/client-detail/client-detail').then((m) => m.ClientDetail),
      },
      {
        path: 'informes',
        data: { screen: 'informes' },
        title: 'Informes · Interfajas',
        loadComponent: () => import('./pages/reports/reports').then((m) => m.Reports),
      },
      { path: '', pathMatch: 'full', redirectTo: 'inicio' },
    ],
  },
  { path: '**', redirectTo: 'inicio' },
];
