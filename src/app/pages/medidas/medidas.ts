import { DateHolidaysDirective } from '../../shared/components/date-picker-dialog/date-holidays.directive';
import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { CAMPOS_MEDIDAS } from '../../core/models/medidas-campos';
import { environment } from '../../../environments/environment';
type Medida={id:string;fecha:string|null;dimensiones:Record<string,string|number|null>;observaciones:string|null};
@Component({
 imports:[DateHolidaysDirective, RouterLink, DatePipe],
 templateUrl: './medidas.html',
 styleUrl: './medidas.css'
})
export class Medidas {
 protected readonly auth=inject(AuthService);
 private readonly http=inject(HttpClient);
 protected readonly id=inject(ActivatedRoute).snapshot.paramMap.get('id');
 private readonly url=environment.apiUrl+'/medidas-clientes/'+this.id;
 protected readonly cliente=signal('');
 protected readonly cargando=signal(true);
 protected readonly medidas=signal<Medida[]>([]);
 protected readonly guardando=signal(false);
 protected readonly error=signal('');
 protected readonly guardado=signal('');
 protected readonly campos=CAMPOS_MEDIDAS;
 constructor(){this.cargar();}
 private cargar(){
  this.cargando.set(true);
  this.http.get<{cliente:string;medidas:Medida[]}>(this.url).subscribe({
   next:r=>{this.cliente.set(r.cliente);this.medidas.set(r.medidas);this.cargando.set(false);},
   error:()=>{this.error.set('No se pudieron consultar las medidas.');this.cargando.set(false);}
  });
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
   error:e=>{this.guardando.set(false);this.error.set(e.status===403?'Tu perfil no tiene permiso para registrar medidas.':'No se pudieron guardar las medidas.');}
  });
 }
}
