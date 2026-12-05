import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { LayoutService } from '../../core/services/layout.service';

interface NavItem {
  path: string;
  label: string;
  icon: 'dashboard' | 'repairs' | 'agenda' | 'clients' | 'reports' | 'roles';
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

  /** En escritorio el menú permanece contraído y solo se expande mientras el mouse (o el foco) está encima. */
  protected readonly expanded = signal(false);

  private readonly baseNav: NavItem[] = [
    { path: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
    { path: '/arreglos', label: 'Arreglos', icon: 'repairs' },
    { path: '/agenda', label: 'Agenda', icon: 'agenda' },
    { path: '/clientes', label: 'Clientes', icon: 'clients' },
    { path: '/informes', label: 'Informes', icon: 'reports' },
  ];

  protected readonly navItems = computed<NavItem[]>(() => {
    const pages = this.baseNav.filter(item => this.auth.canView(item.path.slice(1)));
    return this.auth.user()?.nombre_rol === 'Administrador' ? [...pages,
      { path: '/usuarios', label: 'Usuarios', icon: 'clients' },
      { path: '/roles', label: 'Roles y permisos', icon: 'roles' }] : pages;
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
