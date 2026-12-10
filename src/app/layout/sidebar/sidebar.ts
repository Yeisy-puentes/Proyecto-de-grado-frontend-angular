import { OfflineService } from '../../core/offline/offline.service';
import { puedeRegistrarPagosMasivos } from '../../core/auth/pagos-masivos';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { LayoutService } from '../../core/services/layout.service';

interface NavItem {
  path: string;
  label: string;
  screen?: string;
  icon: 'dashboard' | 'repairs' | 'orders' | 'agenda' | 'clients' | 'reports' | 'roles' | 'products' | 'documents' | 'settings';
}

@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.css',
})
export class Sidebar {
  protected readonly layout = inject(LayoutService);
  private readonly auth = inject(AuthService);
  protected readonly online=inject(OfflineService).online;

  /** En escritorio el menú permanece contraído y solo se expande mientras el mouse (o el foco) está encima. */
  protected readonly expanded = signal(false);

  private readonly baseNav: NavItem[] = [
    { path: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
    { path: '/arreglos', label: 'Arreglos', icon: 'repairs' },
    { path: '/pedidos', label: 'Pedidos', icon: 'orders' },
    { path: '/agenda', label: 'Agenda', icon: 'agenda' },
    { path: '/clientes', label: 'Clientes', icon: 'clients' },
    { path: '/informes', label: 'Informes', icon: 'reports' },
    { path: '/productos', label: 'Productos', icon: 'products' },
  ];

  protected readonly navItems = computed<NavItem[]>(() => {
    const pages = this.baseNav.filter(item => this.auth.canView(item.screen ?? item.path.slice(1)));
    return this.auth.puedePrepararDispositivo() || puedeRegistrarPagosMasivos(this.auth.user()?.nombre_rol) || this.auth.canView('series-documentos')
      ? [...pages, { path: '/configuracion', label: 'Configuración', icon: 'settings' }] : pages;
  });

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (!next || !(event.currentTarget as HTMLElement).contains(next)) this.expanded.set(false);
  }

  protected logout(): void {
    this.layout.closeMobileSidebar();
    this.auth.logout();
  }
}
