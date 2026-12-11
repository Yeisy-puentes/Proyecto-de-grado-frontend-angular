import { Component, inject, OnInit, signal } from '@angular/core';
import { ConfirmService } from '../services/confirm.service';
import { DelegatedSyncService } from './delegated-sync.service';
import { OfflineService } from './offline.service';
import { cantidadReservaValida, minimoReserva, maximoReserva } from './reserva-preferencias';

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
      @if(!state.enabled()){
        <div class="u-stack-2">
          <label for="offline-confirm-password" class="u-font-semibold">Contraseña de Interfajas</label>
          <input #confirmation class="input" id="offline-confirm-password" type="password" autocomplete="current-password"
            (input)="password=confirmation.value" [value]="password" />
        </div>
      }
      <div class="u-flex u-flex-wrap u-gap-3 u-items-center">
        <button type="button" class="btn" [class.btn--primary]="!state.enabled()" [class.btn--outline]="state.enabled()"
          [disabled]="changing() || state.busy() || state.preparing() || !state.online()" (click)="toggle()">
          {{state.enabled()?'Desactivar uso sin conexión':'Habilitar uso sin conexión'}}
        </button>
        <span class="u-text-sm u-font-semibold" role="status">{{state.enabled()?'Activo en este equipo':'Desactivado'}}</span>
      </div>
      @if(state.puedeConfigurarReserva()){
        <section class="reserve-settings u-stack-3" aria-labelledby="reserve-settings-title">
          <h3 id="reserve-settings-title" class="u-font-bold u-text-navy">Reserva de números</h3>
          <p class="u-text-sm u-text-muted">Define cuántos números de cada tipo procura tener listos este equipo. Reducir la cantidad no quita los números ya reservados. Las facturas y remisiones se numeran al sincronizar.</p>
          <form class="u-stack-3" (submit)="$event.preventDefault(); guardarReserva(cantidadArreglos.valueAsNumber,cantidadPedidos.valueAsNumber)">
            <div class="device-effects">
              <div>
                <label class="u-font-semibold" for="reserva-arreglos">Números de arreglos</label>
                <input class="input" id="reserva-arreglos" type="number" inputmode="numeric" required step="1" [min]="minimo" [max]="maximo"
                  [value]="state.objetivosReserva().arreglo" [disabled]="guardandoReserva()" #cantidadArreglos />
                @if(state.disponibilidadReserva();as d){<small class="u-text-muted">Disponibles: {{d.arreglo}}</small>}
              </div>
              <div>
                <label class="u-font-semibold" for="reserva-pedidos">Números de pedidos</label>
                <input class="input" id="reserva-pedidos" type="number" inputmode="numeric" required step="1" [min]="minimo" [max]="maximo"
                  [value]="state.objetivosReserva().pedido" [disabled]="guardandoReserva()" #cantidadPedidos />
                @if(state.disponibilidadReserva();as d){<small class="u-text-muted">Disponibles: {{d.pedido}}</small>}
              </div>
            </div>
            <button type="submit" class="btn btn--outline btn--sm" [disabled]="guardandoReserva()||state.preparing()||!state.online()">Guardar cantidades</button>
            @if(avisoReserva()){<p class="u-text-sm" role="status">{{avisoReserva()}}</p>}
          </form>
        </section>
      }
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
      @if(permiteReenvio()&&delegated.canForward()){
        <section class="reserve-settings u-stack-3" aria-labelledby="offline-relay-title">
          <h3 id="offline-relay-title" class="u-font-bold u-text-navy">Reenviar cambios cifrados de este equipo</h3>
          <p class="u-text-sm u-text-muted">Solo para superadministradores. No permite abrir los datos locales de otra cuenta.</p>
          <form class="u-stack-3" (submit)="$event.preventDefault(); reenviar(claveReenvio)">
            <label for="offline-relay-password" class="u-font-semibold">Confirma tu contraseña de Interfajas</label>
            <input #claveReenvio id="offline-relay-password" class="input" type="password" autocomplete="current-password"
              [disabled]="reenviando()" required />
            <button type="submit" class="btn btn--outline btn--sm" [disabled]="reenviando()||!state.online()">
              {{reenviando()?'Reenviando…':'Reenviar cambios'}}
            </button>
          </form>
          @if(avisoReenvio()){<p role="status" class="u-text-sm">{{avisoReenvio()}}</p>}
        </section>
      }
      @if(state.message()){<p class="u-text-sm u-text-muted" role="status">{{state.message()}}</p>}
    </section>`,
  styles:[`
    .device-effects{display:grid;gap:.7rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr))}
    .device-effects>div{border:1px solid #d8e6f4;border-radius:.65rem;padding:.75rem 1rem;background:#f6faff}
    dt{font-weight:650;color:#18395c}dd{margin:.25rem 0 0;color:#405773;font-size:.9rem}
    .reserve-settings{border-top:1px solid #d8e6f4;padding-top:1rem}
    .reserve-settings input{display:block;margin:.35rem 0}
    .issue{display:block;color:#852824;margin:.2rem 0}
  `],
})
export class OfflinePanel implements OnInit {
  protected readonly delegated=inject(DelegatedSyncService);
  protected readonly permiteReenvio=signal(false);
  protected readonly reenviando=signal(false);
  protected readonly avisoReenvio=signal('');
  ngOnInit(){void this.delegated.available().then(available=>this.permiteReenvio.set(available));}
  protected async reenviar(input:HTMLInputElement){
    if(!this.permiteReenvio()||this.reenviando()||!this.state.online()||!input.value)return;
    const password=input.value;
    input.value='';
    this.reenviando.set(true);
    try {
      const {confirmed,pending}=await this.delegated.forward(password);
      this.avisoReenvio.set(confirmed
        ? `Cambios confirmados: ${confirmed}.`+(pending?' Quedan cambios que necesitan revisión.':'')
        : pending?'No se confirmaron cambios. Pide a la cuenta que los registró que revise su cola.'
          :'No se encontraron cambios que se puedan reenviar.');
    } catch {
      this.avisoReenvio.set('No se pudo confirmar el reenvío. Verifica tu contraseña y la conexión; los cambios no se borraron.');
    } finally {this.reenviando.set(false);}
  }
  protected readonly state=inject(OfflineService);
  protected readonly changing=signal(false);
  protected password='';
  protected readonly minimo=minimoReserva;
  protected readonly maximo=maximoReserva;
  protected readonly guardandoReserva=signal(false);
  protected readonly avisoReserva=signal('');
  protected async guardarReserva(arreglo:number,pedido:number){
    if(this.guardandoReserva()||!this.state.online())return;
    if(!cantidadReservaValida(arreglo)||!cantidadReservaValida(pedido)){this.avisoReserva.set('Ingresa cantidades enteras entre 5 y 100.');return;}
    this.guardandoReserva.set(true);
    try{
      const repuesto=await this.state.guardarReserva({arreglo,pedido});
      this.avisoReserva.set(repuesto?'Cantidades guardadas en este equipo.':'Cantidades guardadas; los números se repondrán al volver a comprobar la conexión.');
    }catch{this.avisoReserva.set('No se pudieron guardar las cantidades en este equipo.');}
    finally{this.guardandoReserva.set(false);}
  }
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
      const confirmation=this.password;
      this.password='';
      await this.state.toggle(confirmation);
    }finally{this.changing.set(false);}
  }
  protected date(iso:string|number){return new Date(iso).toLocaleString('es-CO',{timeZone:'America/Bogota',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});}
}
