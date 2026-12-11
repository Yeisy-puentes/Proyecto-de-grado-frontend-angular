import { OFFLINE_AVAILABLE } from '../../core/offline/offline-policy';
import { OfflinePanel } from '../../core/offline/offline-panel';
import { OfflineService } from '../../core/offline/offline.service';
import { PagosMasivos } from './pagos-masivos';
import { puedeRegistrarPagosMasivos } from '../../core/auth/pagos-masivos';
import { afterRenderEffect, Component, computed, effect, ElementRef, inject, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { AuthService } from '../../core/auth/auth.service';
import { SeriesDocumentos } from '../series-documentos/series-documentos';
import { Users } from '../users/users';
import { Roles } from '../roles/roles';
import { ConfiguracionCorreo } from './correo';

@Component({
  imports: [RouterLink, SeriesDocumentos, Users, Roles, ConfiguracionCorreo, PagosMasivos, OfflinePanel],
  templateUrl: './configuracion.html',
  styleUrl: './configuracion.css',
})
export class Configuracion {
  private readonly auth = inject(AuthService);
  private readonly tabs = viewChild<ElementRef<HTMLElement>>('settingsTabs');
  constructor(){
    const router=inject(Router),state=inject(OfflineService);
    effect(()=>{if(OFFLINE_AVAILABLE&&!state.online())void router.navigate(['/configuracion-sin-conexion'],{replaceUrl:true});});
    afterRenderEffect(() => {
      const nav = this.tabs()?.nativeElement;
      const id = this.selected();
      const active = id && nav?.querySelector<HTMLElement>('[aria-current="page"]');
      if (!nav || !active) return;
      const bounds = nav.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      if (tab.left < bounds.left) nav.scrollLeft += tab.left - bounds.left - 8;
      else if (tab.right > bounds.right) nav.scrollLeft += tab.right - bounds.right + 8;
    });
  }
  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap);
  protected readonly sections = computed(() => {
    const all = [{ id: 'correo', label: 'Correo' }, { id: 'facturas', label: 'Facturas y remisiones' },
      { id: 'usuarios', label: 'Usuarios' }, { id: 'roles', label: 'Roles y permisos' },
      { id: 'pagos-masivos', label: 'Registrar pagos masivos' },
      ...(OFFLINE_AVAILABLE?[{ id: 'sin-conexion', label: 'Uso sin conexión' }]:[])];
    const rol = this.auth.user()?.nombre_rol;
    if (rol === 'Superadministrador') return all;
    return all.filter(s => (s.id === 'sin-conexion' && this.auth.puedePrepararDispositivo()) || (s.id === 'facturas' && this.auth.canView('series-documentos')) ||
      (s.id === 'pagos-masivos' && puedeRegistrarPagosMasivos(rol)));
  });
  protected readonly selected = computed(() => {
    const key = this.params()?.get('seccion');
    return this.sections().some(s => s.id === key) ? key : this.sections()[0]?.id;
  });
}
