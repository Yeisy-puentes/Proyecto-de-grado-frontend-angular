import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { Role } from '../roles/roles';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';

interface Account {
  id_usuario: number;
  nombre_completo: string;
  correo: string;
  id_rol: number;
  nombre_rol: string;
  activo: number | boolean;
}

@Component({
  selector: 'app-users',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './users.html',
  styleUrl: './users.css',
})
export class Users implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly accounts = signal<Account[]>([]);
  readonly roles = signal<Role[]>([]);
  readonly query = signal('');
  readonly isLoading = signal(true);
  readonly isSaving = signal(false);
  readonly loadError = signal('');
  readonly editError = signal('');
  readonly notice = signal('');
  readonly formOpen = signal(false);
  readonly selected = signal<Account | null>(null);
  readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(150)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(100)]],
    role: [0, [Validators.min(1)]],
    enabled: [true],
    password: [''],
  });
  readonly filtered = computed(() => {
    const q = this.query().trim().toLocaleLowerCase();
    return this.accounts().filter(x => !q || [x.nombre_completo,x.correo,x.nombre_rol].some(s => s.toLocaleLowerCase().includes(q)));
  });
  private readonly activeAdmins = computed(() => this.accounts().filter(x => x.activo && x.nombre_rol === 'Superadministrador').length);
  readonly protectAdmin = computed(() => {
    const x = this.selected();
    return !!x && (x.id_usuario === this.auth.user()?.sub || (!!x.activo && x.nombre_rol === 'Superadministrador' && this.activeAdmins() <= 1));
  });

  ngOnInit(): void { void this.load(); }

  async load(): Promise<void> {
    this.isLoading.set(true);
    this.loadError.set('');
    try {
      const [accounts,roles] = await Promise.all([
        firstValueFrom(this.http.get<Account[]>(environment.apiUrl + '/usuarios')),
        firstValueFrom(this.http.get<Role[]>(environment.apiUrl + '/roles')),
      ]);
      this.roles.set(roles);
      this.accounts.set(accounts);
    } catch (e) {
      this.loadError.set(this.message(e, 'No se pudo cargar la lista de usuarios.'));
    } finally { this.isLoading.set(false); }
  }

  begin(account?: Account): void {
    this.selected.set(account ?? null);
    this.editError.set('');
    this.notice.set('');
    this.form.reset({
      name: account?.nombre_completo ?? '',
      email: account?.correo ?? '',
      role: account?.id_rol ?? this.roles().find(r => r.nombre_rol === 'Empleado')?.id_rol ?? 0,
      enabled: account ? !!account.activo : true,
      password: '',
    });
    if (this.protectAdmin()) {
      this.form.controls.role.disable();
      this.form.controls.enabled.disable();
    } else {
      this.form.controls.role.enable();
      this.form.controls.enabled.enable();
    }
    this.formOpen.set(true);
  }

  cancel(): void {
    if (this.isSaving()) return;
    this.form.controls.password.reset('');
    this.formOpen.set(false);
    this.selected.set(null);
  }

  async save(): Promise<void> {
    if (this.isSaving()) return;
    this.editError.set('');
    const current = this.selected();
    const x = this.form.getRawValue();
    const name = x.name.trim();
    const email = x.email.trim().toLowerCase();
    if (!name || this.form.invalid || !this.roles().some(r=>r.id_rol===Number(x.role))) {
      this.form.markAllAsTouched();
      this.editError.set('Revisa el nombre, el correo y el rol.');
      return;
    }
    if (!current && (x.password.length < 12 || new TextEncoder().encode(x.password).length > 72)) {
      this.editError.set('La contraseña inicial debe tener al menos 12 caracteres y no superar 72 bytes.');
      return;
    }
    const payload = {
      nombre_completo: name, correo: email,
      id_rol: this.protectAdmin() && current ? current.id_rol : Number(x.role),
      activo: this.protectAdmin() && current ? !!current.activo : x.enabled,
    };
    this.isSaving.set(true);
    try {
      const url = environment.apiUrl + '/usuarios';
      const saved = current
        ? await firstValueFrom(this.http.put<Account>(url + '/' + current.id_usuario,payload))
        : await firstValueFrom(this.http.post<Account>(url,{...payload,contrasena:x.password}));
      this.accounts.update(items=>current ? items.map(u=>u.id_usuario===saved.id_usuario?saved:u) : [...items,saved]);
      this.notice.set(current ? 'Cambios guardados.' : 'Usuario creado.');
      this.form.controls.password.reset('');
      this.formOpen.set(false);
      this.selected.set(null);
    } catch (e) {
      this.editError.set(this.message(e,'No se pudo guardar el usuario.'));
    } finally { this.isSaving.set(false); }
  }

  private message(e: unknown, fallback: string): string {
    if (!(e instanceof HttpErrorResponse)) return fallback;
    if(e.status===403) return 'Solo los superadministradores pueden gestionar usuarios.';
    if(e.status===409) return 'Ya existe una cuenta con estos datos.';
    if(e.status===0) return 'No hay conexión con el servidor. Intenta de nuevo.';
    if(e.status===400 && e.error && typeof e.error.error==='string') return e.error.error;
    return fallback;
  }
}
