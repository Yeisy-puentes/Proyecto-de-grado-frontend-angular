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
            <summary>{{state.connected()?'Modo sin conexión disponible':'Sin conexión'}} · {{state.pending().length}} {{state.pending().length===1?'pendiente':'pendientes'}}</summary>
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
          </details>
        }
        @if (state.message()) {<p role="status">{{state.message()}}</p>}
      </section>
    }
  `,
  styles:[`
    .offline{margin:0 0 .75rem;padding:.6rem .85rem;border-radius:.75rem;background:#f0f6ff;color:#18395c;font-size:.9rem}
    summary{cursor:pointer;font-weight:600} p{margin:.45rem 0} li{padding:.25rem 0} li span,li strong{display:block}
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
    const online=()=>{update();void this.state.prepare();};
    window.addEventListener('online',online);
    window.addEventListener('offline',update);
    document.addEventListener('visibilitychange',update);
    const retry=window.setInterval(()=>{if(this.state.pending().some(r=>!r.issue))update();},30000);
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
