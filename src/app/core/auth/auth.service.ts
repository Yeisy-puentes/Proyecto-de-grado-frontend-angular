import { HttpErrorResponse } from '@angular/common/http';
import { cacheAge, offlineEnabled, OFFLINE_AVAILABLE } from '../offline/offline-policy';
import { purgeOperational } from '../offline/operational-store';
import { currentVault,lockVaultSession } from '../offline/vault-session';
import { prepareDeviceRegistration, saveQueueRecipient } from '../offline/device-credentials';
import { accountUsesVault, recordVerifiedOfflineLogin, refreshOfflineGrant, unlockOfflineLogin, validLocalTime } from '../offline/offline-access';
import { clearSnapshots } from '../offline/offline-db';
import { inicialesCliente } from '../utils/iniciales-cliente';
import { HttpClient } from '@angular/common/http';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiLoginResponse, ApiUsuario } from '../models/api.model';

const TOKEN_KEY = 'interfajas.token';
const VERIFIED_KEY = 'interfajas.verificado';
const USER_KEY = 'interfajas.usuario';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly tokenState = signal<string | null>(this.read(TOKEN_KEY));
  private readonly userState = signal<ApiUsuario | null>(this.readUser());

  readonly disponibleEnServidor=signal(true);
  readonly offlineSession=signal<number|null>(null);
  readonly token = this.tokenState.asReadonly();
  readonly user = this.userState.asReadonly();
  readonly userInitial = computed(() => inicialesCliente(this.userState()?.nombre_completo ?? ''));

  async login(correo: string, contrasena: string): Promise<void> {
    let res:ApiLoginResponse;
    try{
      res=await firstValueFrom(this.http.post<ApiLoginResponse>(environment.apiUrl+'/auth/login',
        {correo,contrasena},{timeout:7000}));
    }catch(error){
      if(!OFFLINE_AVAILABLE||!this.isBrowser||!(error instanceof HttpErrorResponse)||![0,502,503,504].includes(error.status))throw error;
      const access=await unlockOfflineLogin(correo,contrasena);
      this.setLocalSession(access.user,access.confirmedAt);
      return;
    }
    lockVaultSession();
    if(this.isBrowser&&accountUsesVault(String(res.usuario.sub))&&offlineEnabled(String(res.usuario.sub))){
      await recordVerifiedOfflineLogin(res.usuario,contrasena).catch(()=>lockVaultSession());
    }
    this.acceptOnlineLogin(res);
  }

  async enrollOffline(contrasena:string) {
    const user=this.userState();
    if(!OFFLINE_AVAILABLE||!this.isBrowser||!user||!this.token()||!contrasena)throw new Error('Ingresa tu contraseña de Interfajas.');
    // The test server can offer this path only in the dedicated fixture environment.
    await firstValueFrom(this.http.get(environment.apiUrl+'/sin-conexion/copia/cifrado',{timeout:7000}));
    const res=await firstValueFrom(this.http.post<ApiLoginResponse>(environment.apiUrl+'/auth/login',
      {correo:user.correo,contrasena},{timeout:7000}));
    if(user.sub!==res.usuario.sub||user.sub!==this.userState()?.sub)throw new Error('La cuenta cambió.');
    const device=currentVault(String(user.sub))?.identity.device;
    await recordVerifiedOfflineLogin(res.usuario,contrasena,accountUsesVault(String(user.sub))?undefined:
      (device??crypto.randomUUID().replaceAll('-','')));
    const vault=currentVault(String(user.sub));
    const url=environment.apiUrl+'/sin-conexion/copia/cifrado';
    // Older servers support the personal vault but do not advertise delegated submission.
    const available=await firstValueFrom(this.http.get<{id:string;publicKey:string}>(url+'/reenvio/llave',{timeout:7000}))
      .catch(error=>{
        if(error instanceof HttpErrorResponse&&error.status===404)return null;
        throw error;
      });
    if(available&&vault){
      const registration=await prepareDeviceRegistration(vault);
      if (user.sub!==this.userState()?.sub)throw new Error('La cuenta cambió.');
      await firstValueFrom(this.http.post(url+'/equipos',{...registration,contrasena},{timeout:7000}));
      await saveQueueRecipient(vault,available);
    }
    if (user.sub!==this.userState()?.sub)throw new Error('La cuenta cambió.');
    this.acceptOnlineLogin(res);
  }

  private acceptOnlineLogin(res:ApiLoginResponse) {
    this.offlineSession.set(null);
    this.disponibleEnServidor.set(true);
    this.tokenState.set(res.token);
    this.userState.set(res.usuario);
    this.write(TOKEN_KEY,res.token);
    this.write(USER_KEY,JSON.stringify(res.usuario));
    this.write(VERIFIED_KEY,String(Date.now()));
  }

  private setLocalSession(user:ApiUsuario,confirmedAt:number){
    this.remove(TOKEN_KEY);this.remove(USER_KEY);this.remove(VERIFIED_KEY);
    this.tokenState.set(null);
    this.userState.set(user);
    this.offlineSession.set(confirmedAt);
    this.disponibleEnServidor.set(false);
  }

  requiresVaultUnlock():boolean{
    const user=this.userState();
    return !!user&&accountUsesVault(String(user.sub))&&offlineEnabled(String(user.sub))&&!currentVault(String(user.sub));
  }


  canView(screen: string): boolean {
    return this.level(screen, 'ver');
  }

  puedePrepararDispositivo(): boolean {
    return ['dashboard','arreglos','agenda','clientes','informes','pedidos','productos'].some(screen=>this.canView(screen));
  }

  canManage(screen: string): boolean {
    return this.level(screen, 'gestionar');
  }

  private level(screen: string, action: string): boolean {
    const u = this.userState();
    return !!u && (u.nombre_rol === 'Superadministrador' || !!u.permisos?.includes(screen + ':' + action));
  }

  home(): string {
    return ['/dashboard', '/arreglos', '/agenda', '/clientes', '/informes', '/pedidos', '/productos', '/series-documentos'].find(path => this.canView(path.slice(1))) ?? '/sin-acceso';
  }

  async refreshAccess(allowOffline = false): Promise<boolean> {
    if(this.offlineSession()!==null)return allowOffline&&this.isAuthenticated();
    const current = this.tokenState();
    try {
      const user = await firstValueFrom(this.http.get<ApiUsuario>(environment.apiUrl + '/auth/me', {timeout:7000}));
      if (current !== this.tokenState()) return false;
      this.disponibleEnServidor.set(true);
      this.userState.set(user);
      this.write(USER_KEY, JSON.stringify(user));
      this.write(VERIFIED_KEY, String(Date.now()));
      void refreshOfflineGrant(user).catch(()=>{});
      return true;
    } catch (error) {
      const missing=error instanceof HttpErrorResponse && [0,502,503,504].includes(error.status);
      if(missing&&current===this.tokenState())this.disponibleEnServidor.set(false);
      const cached=this.userState();
      if (allowOffline && current===this.tokenState() && missing &&
          cached && offlineEnabled(String(cached.sub)) && this.isAuthenticated() &&
          Date.now()-Number(this.read(VERIFIED_KEY))<cacheAge) return true;
      // A temporary connection failure is not a logout; never permit a write replay on it.
      if (missing) return false;
      if (current === this.tokenState()) {
        lockVaultSession();
        this.userState.set(null);
        this.remove(USER_KEY);
      }
      return false;
    }
  }

  private readonly guardadosPaginacion = new Map<string, Promise<boolean | 'sin-conexion'>>();

  guardarTamanoPagina(vista: string, porPagina: number): Promise<boolean | 'sin-conexion'> {
    const token = this.token();
    const usuario = this.user()?.sub;
    if (!token || usuario == null) return Promise.resolve(false);
    const clave = usuario + ':' + vista;
    const anterior = this.guardadosPaginacion.get(clave) ?? Promise.resolve(true);
    const siguiente = anterior.then(async (): Promise<boolean | 'sin-conexion'> => {
      if (token !== this.token() || usuario !== this.user()?.sub) return false;
      if (this.isBrowser && navigator.onLine === false) return 'sin-conexion';
      try {
        await firstValueFrom(this.http.put(environment.apiUrl + '/preferencias/paginacion/' + encodeURIComponent(vista), {porPagina}, {timeout:7000}));
        const actual = this.user();
        if (token !== this.token() || actual?.sub !== usuario) return false;
        const actualizado = {...actual, preferenciasPaginacion: {...actual.preferenciasPaginacion, [vista]: porPagina}};
        this.userState.set(actualizado);
        this.write(USER_KEY, JSON.stringify(actualizado));
        return true;
      } catch (error) {
        return error instanceof HttpErrorResponse && [0, 502, 503, 504].includes(error.status)
          ? 'sin-conexion' : false;
      }
    });
    this.guardadosPaginacion.set(clave, siguiente);
    void siguiente.then(() => {if(this.guardadosPaginacion.get(clave)===siguiente)this.guardadosPaginacion.delete(clave);});
    return siguiente;
  }

  /** Pide el enlace de recuperación (el backend responde igual exista o no el correo). */
  async requestPasswordReset(correo: string): Promise<void> {
    await firstValueFrom(this.http.post(`${environment.apiUrl}/auth/olvide-contrasena`, { correo }));
  }

  /** Cambia la contraseña con el token del enlace enviado al correo. */
  async resetPassword(token: string, contrasena: string): Promise<void> {
    await firstValueFrom(this.http.post(`${environment.apiUrl}/auth/restablecer-contrasena`, { token, contrasena }));
  }

  logout(): void {
    lockVaultSession();
    this.offlineSession.set(null);
    const user=this.userState();
    if(this.isBrowser && user){
      void clearSnapshots(String(user.sub)).catch(()=>{});
      void purgeOperational(String(user.sub)).catch(()=>{});
    }
    this.remove(VERIFIED_KEY);
    this.tokenState.set(null);
    this.userState.set(null);
    this.remove(TOKEN_KEY);
    this.remove(USER_KEY);
    this.router.navigate(['/login']);
  }

  /** Hay token y no ha expirado (se lee el campo `exp` del JWT). */
  isAuthenticated(): boolean {
    const local=this.offlineSession();
    if(local!==null)return !!this.userState()&&!!currentVault(String(this.userState()!.sub))&&validLocalTime(local);
    if(this.requiresVaultUnlock())return false;
    const token = this.tokenState();
    if (!token) return false;
    try {
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return !payload.exp || payload.exp * 1000 > Date.now();
    } catch {
      return false;
    }
  }

  // ---------- localStorage (solo en el navegador) ----------
  private read(key: string): string | null {
    if (!this.isBrowser) return null;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private readUser(): ApiUsuario | null {
    const raw = this.read(USER_KEY);
    try {
      return raw ? (JSON.parse(raw) as ApiUsuario) : null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): void {
    if (!this.isBrowser) return;
    try {
      localStorage.setItem(key, value);
    } catch {
      /* almacenamiento no disponible: la sesión dura lo que dure la pestaña */
    }
  }

  private remove(key: string): void {
    if (!this.isBrowser) return;
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignorar */
    }
  }
}
