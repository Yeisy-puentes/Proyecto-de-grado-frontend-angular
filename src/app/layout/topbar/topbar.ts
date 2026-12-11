import { CONNECTION_PROBE_MS,COPY_IDLE_MS,shouldCheckCopy } from '../../core/offline/activity-window';
import { OfflineService } from '../../core/offline/offline.service';
import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { ActivatedRouteSnapshot, NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LayoutService } from '../../core/services/layout.service';
import { RepairService } from '../../core/services/repair.service';
import { todayKey } from '../../core/utils/date.utils';
import { CopCurrencyPipe } from '../../shared/pipes/cop-currency.pipe';
import { Time12Pipe } from '../../shared/pipes/time12.pipe';
import { StatusBadge } from '../../shared/components/status-badge/status-badge';

@Component({
  selector: 'app-topbar',
  imports: [RouterLink, DatePipe, CopCurrencyPipe, Time12Pipe, StatusBadge],
  templateUrl: './topbar.html',
  styleUrl: './topbar.css',
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'closeMenus()',
  },
})
export class Topbar {
  protected readonly layout = inject(LayoutService);
  protected readonly auth = inject(AuthService);
  protected readonly offline=inject(OfflineService);
  constructor(){
    if(typeof window==='undefined')return;
    const destroy=inject(DestroyRef),state=this.offline;
    let lastUse=Date.now(),lastProbe=0;
    const probe=(force=false)=>{
      state.connected.set(navigator.onLine);
      const visible=document.visibilityState==='visible';
      if(!visible||!navigator.onLine)return;
      const now=Date.now(),checkCopy=shouldCheckCopy(visible,lastUse,now);
      // Keep syncing queued work and block an open Configuración if the server drops,
      // even during short periods with no interaction.
      const settings=this.router.url.split(/[?#]/)[0]==='/configuracion';
      if(!force&&!checkCopy&&!settings&&!state.pending().some(r=>!r.issue))return;
      if(!force&&now-lastProbe<CONNECTION_PROBE_MS)return;
      lastProbe=now;
      void state.checkConnection(checkCopy);
    };
    const activity=()=>{
      const now=Date.now(),resumed=now-lastUse>=COPY_IDLE_MS;
      lastUse=now;
      probe(resumed);
    };
    const online=()=>{
      state.connected.set(true);
      probe(true);
      if(shouldCheckCopy(document.visibilityState==='visible',lastUse))void state.prepare(true);
    };
    const unavailable=()=>state.connected.set(false);
    const visible=()=>{if(document.visibilityState==='visible')activity();};
    const inputs=['pointerdown','keydown','input','scroll'] as const;
    for(const event of inputs)document.addEventListener(event,activity,{capture:true,passive:true});
    window.addEventListener('online',online);
    window.addEventListener('offline',unavailable);
    window.addEventListener('focus',visible);
    document.addEventListener('visibilitychange',visible);
    const interval=window.setInterval(()=>probe(),CONNECTION_PROBE_MS);
    state.connected.set(navigator.onLine);
    effect(onCleanup=>{
      if(!state.enabled()||!state.online()||state.preparing())return;
      const nextCheck=state.nextCopyCheckAt();
      if(nextCheck===0)return;
      // Schedule against the last request, independently of the connection probe.
      const timer=window.setTimeout(()=>{
        if(state.online()&&shouldCheckCopy(document.visibilityState==='visible',lastUse))void state.prepare();
      },Math.max(0,nextCheck-Date.now()));
      onCleanup(()=>window.clearTimeout(timer));
    });
    effect(()=>{
      const owner=state.owner(),enabled=state.enabled();
      if(!owner||!enabled)return;
      untracked(()=>{
        void state.refresh().then(()=>state.sync()).catch(()=>{});
        void state.prepare();
      });
    });
    destroy.onDestroy(()=>{
      window.removeEventListener('online',online);
      window.removeEventListener('offline',unavailable);
      window.removeEventListener('focus',visible);
      document.removeEventListener('visibilitychange',visible);
      for(const event of inputs)document.removeEventListener(event,activity,true);
      window.clearInterval(interval);
    });
  }
  private readonly repairService = inject(RepairService);

  private readonly router = inject(Router);
  private readonly host = inject(ElementRef<HTMLElement>);

  /** Nombre de la sección actual, tomado del título de la ruta ("Arreglos · Interfajas" -> "Arreglos"). */
  protected readonly sectionTitle = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      startWith(null),
      map(() => this.currentRouteTitle()),
    ),
    { initialValue: '' },
  );

  private currentRouteTitle(): string {
    let route: ActivatedRouteSnapshot | null = this.router.routerState.snapshot.root;
    let title = '';
    while (route) {
      if (route.title) title = route.title;
      route = route.firstChild;
    }
    return title.split(' · ')[0];
  }

  protected readonly today = new Date();
  protected readonly notifOpen = signal(false);

  /** Arreglos con entrega hoy que aún no se han entregado. */
  protected readonly todayRepairs = computed(() => {
    const today = todayKey();
    return this.repairService.notificaciones().filter((r) => r.status !== 'entregado' && r.status !== 'dado_de_baja' && r.deliveryDate === today)
      .sort((a, b) => (a.deliveryTime ?? '').localeCompare(b.deliveryTime ?? ''));
  });

  protected toggleNotif(): void {
    this.userMenuOpen.set(false);
    this.notifOpen.update((open) => !open);
  }

  // ---------- Menú del usuario (nombre arriba a la derecha) ----------
  protected readonly userMenuOpen = signal(false);

  protected toggleUserMenu(): void {
    this.notifOpen.set(false);
    this.userMenuOpen.update((open) => !open);
  }

  /** Clic fuera del menú del usuario o del panel de notificaciones: se cierran. */
  protected onDocumentClick(event: MouseEvent): void {
    const host = this.host.nativeElement as HTMLElement;
    const target = event.target as Node;
    if (this.userMenuOpen() && !host.querySelector('.user-menu')?.contains(target)) this.userMenuOpen.set(false);
    if (this.notifOpen() && !host.querySelector('.notif')?.contains(target)) this.notifOpen.set(false);
  }

  protected closeMenus(): void {
    this.userMenuOpen.set(false);
    this.notifOpen.set(false);
  }

  protected logout(): void {
    this.userMenuOpen.set(false);
    this.auth.logout();
  }
}
