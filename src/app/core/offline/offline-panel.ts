import { Component, DestroyRef, effect, inject, OnInit, untracked } from '@angular/core';
import { OfflineService } from './offline.service';

@Component({
  selector:'app-offline-panel',
  template:`
    @if (state.owner()) {
      <section class="offline" aria-label="Sincronización de Interfajas">
        @if (!state.enabled()) {
          <button type="button" [disabled]="!state.connected()" (click)="enable()">Habilitar modo sin conexión</button>
        } @else {
          <details>
            <summary [class.offline__warning]="!state.online()">
              {{state.online()?'Sincronización':'Trabajando sin conexión'}}
              @if(state.pending().length){<span class="offline__count">{{state.pending().length}}</span>}
            </summary>
            <div class="offline__panel">
            @if(state.preparing()){<p role="status">Preparando copia operativa. Mantén abierta la aplicación.</p>}
            @else if(state.copyReady()){<p role="status">Copia operativa lista · {{date(state.copyReady()!)}}</p>}
            @else {<p>Por ahora, solo están disponibles las vistas consultadas recientemente.</p>}
            <p>Los registros locales no tienen número definitivo hasta sincronizarse.</p>
            <ul>
              @for (row of state.pending(); track row.key) {
                <li>{{row.title}} · {{date(row.created)}} · {{row.key.slice(-8)}}
                @if (row.issue) {
                  <strong>Revisar: {{row.issue}}</strong>
                  <button type="button" (click)="state.dismiss(row)">Quitar de la cola</button>
                } @else { <span>Pendiente de sincronizar</span> }
                </li>
              }
            </ul>
            <button type="button" [disabled]="state.busy() || !state.connected()" (click)="state.sync()">Sincronizar ahora</button>
            <button type="button" [disabled]="state.preparing() || !state.connected()" (click)="state.prepare(true)">Actualizar copia local</button>
            <button type="button" [disabled]="state.busy() || state.preparing() || !state.connected()" (click)="state.toggle()">Desactivar en este equipo</button>
            </div>
          </details>
        }
        @if (state.message()) {<p class="offline__message" role="status">{{state.message()}}</p>}
      </section>
    }
  `,
  styles:[`
    .offline{position:relative;color:#18395c;font-size:.85rem}
    summary{cursor:pointer;font-weight:600;list-style:none;display:flex;align-items:center;gap:.35rem;padding:.3rem .55rem;border-radius:.55rem;background:#edf5ff}
    summary::-webkit-details-marker{display:none}
    summary.offline__warning{background:#fff1cd;color:#624004}
    .offline__count{background:#fff;border-radius:999px;padding:0 .35rem}
    .offline__panel,.offline__message{position:absolute;z-index:50;inset-inline-end:0;top:100%;width:min(20rem,80vw);max-height:65vh;overflow:auto;
      margin-top:.4rem;padding:.8rem;background:white;border:1px solid #bacfe2;border-radius:.75rem;box-shadow:0 8px 26px #16304826}
    .offline__message{z-index:51}
    @media(max-width:540px){summary.offline__warning{max-width:9rem;line-height:1.1}} p{margin:.45rem 0} li{padding:.25rem 0} li span,li strong{display:block}
    button{font:inherit;color:#14447a;background:white;border:1px solid #a7c9e8;border-radius:.55rem;padding:.35rem .65rem;cursor:pointer;margin:.12rem .35rem .12rem 0}
    button:disabled{opacity:.55;cursor:default}
  `],
})
export class OfflinePanel implements OnInit {
  protected readonly state=inject(OfflineService);
  private readonly destroy=inject(DestroyRef);
  constructor(){
    effect(()=>{
      if(!this.state.enabled())return;
      untracked(()=>{void this.state.refresh().catch(()=>{});void this.state.sync();void this.state.prepare();});
    });
  }
  ngOnInit(){
    if(typeof window==='undefined')return;
    const update=()=>{
      this.state.connected.set(navigator.onLine);
      if(document.visibilityState==='visible')void this.state.sync();
    };
    const online=()=>{update();void this.state.checkConnection();void this.state.prepare();};
    window.addEventListener('online',online);
    window.addEventListener('offline',update);
    document.addEventListener('visibilitychange',update);
    const retry=window.setInterval(()=>{if(this.state.enabled()&&document.visibilityState==='visible')void this.state.checkConnection();},12000);
    update();
    this.destroy.onDestroy(()=>{
      window.removeEventListener('online',online);
      window.removeEventListener('offline',update);
      document.removeEventListener('visibilitychange',update);
      window.clearInterval(retry);
    });
  }
  protected enable(){
    if(!navigator.serviceWorker?.controller){
      this.state.message.set('La aplicación aún no está lista para abrirse sin internet. Recarga con conexión.');return;
    }
    if(window.confirm('¿Es un equipo de confianza? Interfajas guardará temporalmente datos de clientes y los movimientos pendientes en este navegador. Evita activarlo en equipos compartidos.')){
      void this.state.toggle();
    }
  }
  protected date(iso:string|number){return new Date(iso).toLocaleString('es-CO',{timeZone:'America/Bogota',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});}
}
