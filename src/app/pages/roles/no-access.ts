import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
@Component({
  imports: [RouterLink],
  template: '<section><h2>Sin acceso a esta pantalla</h2><p>Si necesitas acceder o no ves ninguna opción, consulta al administrador de Interfajas.</p><a routerLink="/inicio">Ir al inicio</a></section>',
})
export class NoAccess {}
