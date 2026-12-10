import { Component, inject, signal } from '@angular/core';
import { ConfirmService } from '../services/confirm.service';
import { OfflineService } from './offline.service';

@Component({
  selector:'app-offline-panel',
  template:`
    <section class="card card-pad u-stack-4" aria-labelledby="offline-settings-title">
      <div>
        <h2 id="offline-settings-title" class="u-text-xl u-font-bold u-text-navy">Uso sin conexión</h2>
        <p class="u-text-sm u-text-muted">Solo para equipos de confianza. Este ajuste aplica a tu cuenta en este navegador.</p>
      </div>
      <dl class="device-effects">
        <div><dt>Al activar</dt><dd>Interfajas guarda en este equipo una copia de los datos que puedes consultar. Los cambios compatibles se guardan aquí y se sincronizan cuando vuelve la conexión.</dd></div>
        <div><dt>Al desactivar</dt><dd>Se elimina tu copia de trabajo de este navegador. Los datos del servidor no cambian. Primero debes sincronizar o resolver los movimientos pendientes.</dd></div>
      </dl>
      <div class="u-flex u-flex-wrap u-gap-3 u-items-center">
        <button type="button" class="btn" [class.btn--primary]="!state.enabled()" [class.btn--outline]="state.enabled()"
          [disabled]="changing() || state.busy() || state.preparing() || !state.online()" (click)="toggle()">
          {{state.enabled()?'Desactivar uso sin conexión':'Habilitar uso sin conexión'}}
        </button>
        <span class="u-text-sm u-font-semibold" role="status">{{state.enabled()?'Activo en este equipo':'Desactivado'}}</span>
      </div>
      @if(state.enabled()){
        @if(state.preparing()&&!state.copyReady()){<p role="status">Preparando copia operativa. Mantén abierta la aplicación.</p>}
        @else if(state.copyReady()){
          <p role="status">Copia operativa lista · {{date(state.copyReady()!)}}</p>
          <p class="u-text-sm u-text-muted">Última comprobación: {{date(state.lastVerified()!)}}. La copia se comprueba mientras usas Interfajas. Si dejas de usarla, se pausa y se reanuda al volver.</p>
        }
        @else {<p class="u-text-sm u-text-muted">La copia completa aún no está disponible en este equipo.</p>}
        <div class="u-flex u-flex-wrap u-gap-3">
          @if(state.pending().length){
            <button class="btn btn--outline btn--sm" type="button" [disabled]="state.busy() || !state.online()" (click)="state.sync()">Sincronizar ahora</button>
          }
        </div>
        @if(state.pending().length){
          <h3 class="u-font-bold">Cambios pendientes ({{state.pending().length}})</h3>
          <ul class="u-stack-2">
            @for(row of state.pending(); track row.key){
              <li>{{row.title}} · {{date(row.created)}}
                @if(row.issue){<strong class="issue">Revisar: {{row.issue}}</strong>
                  <button type="button" class="btn btn--sm btn--outline" (click)="state.dismiss(row)">Quitar de la cola</button>}
              </li>
            }
          </ul>
        }
      }
      @if(state.message()){<p class="u-text-sm u-text-muted" role="status">{{state.message()}}</p>}
    </section>`,
  styles:[`
    .device-effects{display:grid;gap:.7rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr))}
    .device-effects>div{border:1px solid #d8e6f4;border-radius:.65rem;padding:.75rem 1rem;background:#f6faff}
    dt{font-weight:650;color:#18395c}dd{margin:.25rem 0 0;color:#405773;font-size:.9rem}
    .issue{display:block;color:#852824;margin:.2rem 0}
  `],
})
export class OfflinePanel {
  protected readonly state=inject(OfflineService);
  protected readonly changing=signal(false);
  private readonly confirm=inject(ConfirmService);
  protected async toggle(){
    if(this.changing()||!this.state.online())return;
    this.changing.set(true);
    try{
      if(!this.state.enabled()){
        if(!navigator.serviceWorker?.controller){this.state.message.set('La aplicación aún no está lista. Recarga con conexión.');return;}
        const aprobado=await this.confirm.ask({
          tone:'warning',
          title:'¿Este es un equipo de confianza?',
          message:'Interfajas guardará en este navegador una copia de los datos que puedes consultar. No habilites esta opción en equipos compartidos.',
          confirmLabel:'Habilitar en este equipo',
        });
        if(!aprobado||!this.state.online()||this.state.enabled())return;
      }
      await this.state.toggle();
    }finally{this.changing.set(false);}
  }
  protected date(iso:string|number){return new Date(iso).toLocaleString('es-CO',{timeZone:'America/Bogota',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});}
}
