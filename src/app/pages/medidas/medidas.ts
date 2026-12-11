import { DateHolidaysDirective } from '../../shared/components/date-picker-dialog/date-holidays.directive';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ClientService } from '../../core/services/client.service';
import { OfflineService } from '../../core/offline/offline.service';
import { isOfflinePending } from '../../core/offline/offline-policy';
import { SyncIndicator } from '../../shared/components/sync-indicator';
import { AuthService } from '../../core/auth/auth.service';
import { CAMPOS_MEDIDAS } from '../../core/models/medidas-campos';
import { environment } from '../../../environments/environment';
type Medida={id:string;fecha:string|null;dimensiones:Record<string,string|number|null>;observaciones:string|null; local?:boolean; issue?:string};
@Component({
 imports:[SyncIndicator, DateHolidaysDirective, RouterLink, DatePipe],
 templateUrl: './medidas.html',
 styleUrl: './medidas.css'
})
export class Medidas {
 protected readonly auth=inject(AuthService);
 private readonly http=inject(HttpClient);
 private readonly offline=inject(OfflineService);
 private readonly clients=inject(ClientService);
 protected readonly id=inject(ActivatedRoute).snapshot.paramMap.get('id');
 private readonly resource='/medidas-clientes/'+this.id;
 private readonly url=environment.apiUrl+this.resource;
 protected readonly cliente=signal('');
 protected readonly cargando=signal(true);
 private readonly confirmadas=signal<Medida[]>([]);
 protected readonly medidas=computed(()=>{
  const pendientes:Medida[]=this.offline.pending().filter(r=>r.path===this.resource).map(r=>({
   id:r.key, fecha:String(r.body['fecha']??''), dimensiones:r.body['dimensiones'] as Medida['dimensiones'],
   observaciones:String(r.body['observaciones']??'')||null, local:true,issue:r.issue,
  })).reverse();
  return [...pendientes,...this.confirmadas()].sort((a,b)=>(b.fecha??'').localeCompare(a.fecha??''));
 });
 protected readonly guardando=signal(false);
 protected readonly error=signal('');
 protected readonly guardado=signal('');
 protected readonly campos=CAMPOS_MEDIDAS;
 constructor(){effect(()=>{this.offline.measureSync();this.offline.clientSync();void this.cargar();});}
 private async cargar(){
  this.cargando.set(true);
  try{
   let url=this.url;
   if(this.id?.startsWith('local-')){
    const cliente=await this.clients.fetchLocal(this.id.slice(6));
    this.cliente.set(cliente.name);
    if(cliente.operacionLocal){this.confirmadas.set([]);return;}
    url=environment.apiUrl+'/medidas-clientes/'+cliente.id;
   }
   const r=await firstValueFrom(this.http.get<{cliente:string;medidas:Medida[]}>(url));
   this.cliente.set(r.cliente);this.confirmadas.set(r.medidas);
  }catch{this.error.set('No se pudieron consultar las medidas.');}
  finally{this.cargando.set(false);}
 }
 protected guardar(form:HTMLFormElement){
  if(this.guardando())return;
  this.error.set('');this.guardado.set('');
  const values=new FormData(form);
  const dimensiones=Object.fromEntries(this.campos.map(([k])=>[k,String(values.get(k)??'').trim()]).filter(([,v])=>v));
  if(!Object.keys(dimensiones).length){this.error.set('Agrega al menos una medida.');return;}
  this.guardando.set(true);
  this.http.post(this.url,{fecha:values.get('fecha'),observaciones:values.get('observaciones'),dimensiones}).subscribe({
   next:()=>{form.reset();this.guardando.set(false);this.guardado.set('Medidas guardadas.');this.cargar();},
   error:e=>{this.guardando.set(false);if(isOfflinePending(e)){form.reset();this.guardado.set('Medidas guardadas.');return;}
    this.error.set(e.status===403?'Tu perfil no tiene permiso para registrar medidas.':e.error?.error??'No se pudieron guardar las medidas.');}
  });
 }
}
