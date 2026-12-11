import {Component} from '@angular/core';
import {RouterLink} from '@angular/router';
@Component({
  imports:[RouterLink],
  template:`<section class="u-container card card-pad">
    <h2 class="u-text-2xl u-font-bold u-text-navy">Configuración requiere conexión</h2>
    <p>Esta pantalla no está disponible para trabajar sin conexión. Cuando vuelva la conexión, podrás administrar las opciones, los usuarios y los permisos.</p>
    <a class="btn btn--outline" routerLink="/inicio">Volver a Interfajas</a>
    <a class="btn btn--navy" routerLink="/configuracion">Reintentar conexión</a>
  </section>`,
})
export class ConfiguracionSinConexion {}
