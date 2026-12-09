import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

type Draft = { host: string; mode: 'tls'|'starttls'; port: number; user: string; from: string;
  replyTo: string; passwordConfigured: boolean };
type State = { draft: Draft|null; enabled: boolean; revision: number|null; allowedHosts: string[]; serverReady: boolean };

@Component({ selector: 'app-configuracion-correo', imports: [ReactiveFormsModule],
 templateUrl: './correo.html', styleUrl: './configuracion.css' })
export class ConfiguracionCorreo {
  private readonly http = inject(HttpClient);
  private readonly api = environment.apiUrl + '/configuracion/correo';
  protected readonly state = signal<State|null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly connectionVerified = signal(false);
  protected readonly confirm = signal<'activar'|'desactivar'|null>(null);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    host: ['', Validators.required], mode: ['tls', Validators.required],
    user: ['', [Validators.required, Validators.maxLength(254)]], from: ['', [Validators.required, Validators.email]],
    replyTo: ['', Validators.email], password: ['', Validators.maxLength(1024)],
  });
  constructor() { void this.load(); }

  private apply(s: State) {
    this.state.set(s);
    const d = s.draft;
    this.form.reset({host:d?.host ?? (s.allowedHosts.length===1 ? s.allowedHosts[0] : ''),mode:d?.mode??'tls',
      user:d?.user??'',from:d?.from??'',replyTo:d?.replyTo??'',password:''});
    if (s.enabled || !s.serverReady) this.form.disable(); else this.form.enable();
  }
  private async run(task:()=>Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true); this.error.set(''); this.message.set(''); this.connectionVerified.set(false);
    try { await task(); }
    catch (e) { this.error.set(e instanceof HttpErrorResponse && typeof e.error?.error === 'string'
      ? e.error.error : 'No se pudo completar la operación.'); }
    finally { this.busy.set(false); }
  }
  protected load() { return this.run(async()=>this.apply(await firstValueFrom(this.http.get<State>(this.api)))); }
  protected save() {
    if (this.form.invalid || !this.state()?.serverReady || this.state()?.enabled) return;
    return this.run(async()=>{
      const form=this.form.getRawValue();
      this.apply(await firstValueFrom(this.http.put<State>(this.api,{
        ...form,port:form.mode==='tls'?465:587,revision:this.state()?.revision,
      })));
      this.message.set('Configuración guardada. Los envíos siguen desactivados.');
    });
  }
  protected execute(action:'probar'|'activar'|'desactivar') {
    if (this.form.dirty || !this.state()?.draft) return;
    this.confirm.set(null);
    return this.run(async()=>{
      const req={revision:this.state()?.revision};
      if(action==='probar'){
        await firstValueFrom(this.http.post(this.api+'/probar',req));
        this.connectionVerified.set(true);
      } else {
        this.apply(await firstValueFrom(this.http.post<State>(this.api+'/'+action,req)));
        this.message.set(action==='activar' ? 'Envíos activados para los avisos nuevos.' : 'Envíos desactivados.');
      }
    });
  }
}
