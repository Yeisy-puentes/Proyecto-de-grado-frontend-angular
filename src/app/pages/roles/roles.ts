import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Role {
  id_rol: number;
  nombre_rol: string;
  permisos: string[];
  protegido: boolean;
}
interface Screen { clave: string; nombre: string; editable: boolean; }

@Component({
  selector: 'app-roles',
  imports: [FormsModule, RouterLink],
  templateUrl: './roles.html',
  styleUrl: './roles.css',
})
export class Roles implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly endpoint = environment.apiUrl + '/roles';
  readonly roles = signal<Role[]>([]);
  readonly screens = signal<Screen[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly loadError = signal('');
  readonly error = signal('');
  readonly notice = signal('');
  readonly open = signal(false);
  readonly selected = signal<Role | null>(null);
  readonly name = signal('');
  readonly permissions = signal<string[]>([]);
  readonly fixedName = computed(() => ['Empleado', 'Administrador'].includes(this.selected()?.nombre_rol ?? ''));
  ngOnInit(): void { void this.load(); }
  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set('');
    try {
      const [roles, screens] = await Promise.all([
        firstValueFrom(this.http.get<Role[]>(this.endpoint)),
        firstValueFrom(this.http.get<Screen[]>(this.endpoint + '/pantallas')),
      ]);
      this.roles.set(roles);
      this.screens.set(screens);
    } catch { this.loadError.set('No se pudieron cargar los roles. Intenta nuevamente.'); }
    finally { this.loading.set(false); }
  }
  begin(role: Role | null = null): void {
    if (role?.protegido || this.saving()) return;
    this.selected.set(role);
    this.name.set(role?.nombre_rol ?? '');
    this.permissions.set(role?.permisos ?? []);
    this.error.set('');
    this.notice.set('');
    this.open.set(true);
  }
  update(key: string, level: string): void {
    this.permissions.update(current => {
      const next = current.filter(p => !p.startsWith(key + ':'));
      if (level === 'ver' || level === 'gestionar') next.push(key + ':ver');
      if (level === 'gestionar') next.push(key + ':gestionar');
      return next;
    });
  }
  level(key: string): string {
    const p = this.permissions();
    return p.includes(key + ':gestionar') ? 'gestionar' : p.includes(key + ':ver') ? 'ver' : 'ninguno';
  }
  summary(role: Role): string {
    return this.screens().filter(p => role.permisos.includes(p.clave + ':ver')).map(p => p.nombre).join(', ') || 'Sin acceso a pantallas';
  }
  async save(): Promise<void> {
    if (this.saving()) return;
    const name = this.name().trim();
    if (!name || name.length > 50) { this.error.set('Escribe un nombre de hasta 50 caracteres.'); return; }
    const role = this.selected();
    const data = { nombre_rol: name, permisos: this.permissions() };
    this.saving.set(true);
    this.error.set('');
    try {
      const saved = await firstValueFrom(role
        ? this.http.put<Role>(this.endpoint + '/' + role.id_rol, data)
        : this.http.post<Role>(this.endpoint, data));
      this.roles.update(rows => role ? rows.map(r => r.id_rol === saved.id_rol ? saved : r) : [...rows, saved]);
      this.open.set(false);
      this.notice.set(role ? 'Permisos actualizados para los usuarios de este rol.' : 'Rol creado. Ya puedes asignarlo desde Usuarios.');
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse
        ? (e.status === 409 ? 'Ya existe un rol con ese nombre.' : e.status < 500 && e.error?.error || 'No se pudo guardar el rol.')
        : 'No se pudo guardar el rol.');
    } finally { this.saving.set(false); }
  }
}
