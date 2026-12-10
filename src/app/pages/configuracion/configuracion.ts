import { PagosMasivos } from './pagos-masivos';
import { puedeRegistrarPagosMasivos } from '../../core/auth/pagos-masivos';
import { Component, computed, DestroyRef, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { AuthService } from '../../core/auth/auth.service';
import { SeriesDocumentos } from '../series-documentos/series-documentos';
import { Users } from '../users/users';
import { Roles } from '../roles/roles';
import { ConfiguracionCorreo } from './correo';

@Component({
  imports: [RouterLink, SeriesDocumentos, Users, Roles, ConfiguracionCorreo, PagosMasivos],
  templateUrl: './configuracion.html',
  styleUrl: './configuracion.css',
})
export class Configuracion {
  private readonly auth = inject(AuthService);
  constructor(){
    const router=inject(Router), destroy=inject(DestroyRef);
    if(typeof window==='undefined')return;
    let active=true;
    const close=()=>{if(active)void router.navigate(['/configuracion-sin-conexion'],{replaceUrl:true});};
    const check=async()=>{if(!await this.auth.refreshAccess(false)&&this.auth.isAuthenticated()&&!this.auth.disponibleEnServidor())close();};
    window.addEventListener('offline',close);
    const interval=window.setInterval(()=>void check(),12000);
    destroy.onDestroy(()=>{active=false;window.removeEventListener('offline',close);window.clearInterval(interval);});
  }
  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap);
  protected readonly sections = computed(() => {
    const all = [{ id: 'correo', label: 'Correo' }, { id: 'facturas', label: 'Facturas y remisiones' },
      { id: 'usuarios', label: 'Usuarios' }, { id: 'roles', label: 'Roles y permisos' },
      { id: 'pagos-masivos', label: 'Registrar pagos masivos' }];
    const rol = this.auth.user()?.nombre_rol;
    if (rol === 'Superadministrador') return all;
    return all.filter(s => (s.id === 'facturas' && this.auth.canView('series-documentos')) ||
      (s.id === 'pagos-masivos' && puedeRegistrarPagosMasivos(rol)));
  });
  protected readonly selected = computed(() => {
    const key = this.params()?.get('seccion');
    return this.sections().some(s => s.id === key) ? key : this.sections()[0]?.id;
  });
}
