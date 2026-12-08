import { Component, effect, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';
@Component({
 selector:'app-baja-trabajo',
 template:`
 @if(habilitado() && !cerrado()){
  @if(!abierto()){
   <button type="button" class="btn btn--outline btn--sm" (click)="abierto.set(true)">Dar de baja</button>
  } @else {
   <form class="card card-pad-sm u-stack-4" #f (submit)="$event.preventDefault(); confirmar(motivo.value)">
    <div class="field"><label [attr.for]="'motivo-baja-'+tipo()+'-'+referencia()">Motivo de la baja</label>
    <textarea class="textarea" [id]="'motivo-baja-'+tipo()+'-'+referencia()" #motivo required minlength="3" maxlength="300"></textarea></div>
    <p class="u-text-sm u-text-muted">Se retira de las entregas pendientes. Se conserva el historial, el saldo y los pagos. No cambia la custodia de la prenda ni registra una entrega.</p>
    @if(error()){<p role="alert">{{error()}}</p>}
    <div class="u-flex u-gap-2">
     <button type="button" class="btn btn--ghost btn--sm" [disabled]="ocupado()" (click)="abierto.set(false); error.set('')">Cancelar</button>
     <button type="submit" class="btn btn--navy btn--sm" [disabled]="ocupado()">{{ocupado()?'Guardando…':'Confirmar baja'}}</button>
    </div>
   </form>
  }
 }`
})
export class BajaTrabajo {
 readonly tipo=input.required<'arreglo'|'pedido'>();
 readonly referencia=input.required<number|string>();
 readonly cerrado=input(false);
 readonly aplicado=output<void>();
 private readonly http=inject(HttpClient);
 private readonly url=environment.apiUrl+'/bajas-trabajo';
 protected readonly habilitado=signal(false);
 protected readonly abierto=signal(false);
 protected readonly ocupado=signal(false);
 protected readonly error=signal('');
 constructor(){
  effect(onCleanup=>{
   const tipo=this.tipo(),referencia=this.referencia();
   this.habilitado.set(false);this.abierto.set(false);this.error.set('');
   const consulta=this.http.get<{habilitado:boolean}>(this.url+'/elegibilidad/'+tipo+'/'+referencia)
    .subscribe({next:r=>this.habilitado.set(r.habilitado),error:()=>this.habilitado.set(false)});
   onCleanup(()=>consulta.unsubscribe());
  });
 }
 protected confirmar(valor:string){
  if(this.ocupado()||!this.habilitado()||this.cerrado())return;
  const motivo=valor.trim();
  if(motivo.length<3||motivo.length>300){this.error.set('Indica el motivo de la baja.');return;}
  this.ocupado.set(true);this.error.set('');
  this.http.post(this.url+'/'+this.tipo()+'/'+this.referencia(),{motivo}).subscribe({
   next:()=>{this.ocupado.set(false);this.abierto.set(false);this.aplicado.emit();},
   error:e=>{this.ocupado.set(false);this.error.set(typeof e.error?.error==='string'?e.error.error:'No se pudo confirmar la baja.');}
  });
 }
}
