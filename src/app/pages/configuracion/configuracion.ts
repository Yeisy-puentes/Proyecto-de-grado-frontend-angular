import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { AuthService } from '../../core/auth/auth.service';
import { SeriesDocumentos } from '../series-documentos/series-documentos';
import { Users } from '../users/users';
import { Roles } from '../roles/roles';
import { ConfiguracionCorreo } from './correo';

@Component({
  imports: [RouterLink, SeriesDocumentos, Users, Roles, ConfiguracionCorreo],
  templateUrl: './configuracion.html',
  styleUrl: './configuracion.css',
})
export class Configuracion {
  private readonly auth = inject(AuthService);
  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap);
  protected readonly sections = computed(() => {
    const all = [{ id: 'correo', label: 'Correo' }, { id: 'facturas', label: 'Facturas y remisiones' },
      { id: 'usuarios', label: 'Usuarios' }, { id: 'roles', label: 'Roles y permisos' }];
    return this.auth.user()?.nombre_rol === 'Superadministrador' ? all :
      this.auth.canView('series-documentos') ? all.filter(s => s.id === 'facturas') : [];
  });
  protected readonly selected = computed(() => {
    const key = this.params()?.get('seccion');
    return this.sections().some(s => s.id === key) ? key : this.sections()[0]?.id;
  });
}
