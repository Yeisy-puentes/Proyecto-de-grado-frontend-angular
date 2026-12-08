import { AuthService } from '../../core/auth/auth.service';
import { Component, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Pagination, paginate } from '../../shared/components/pagination/pagination';
import { CurrencyPipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ConfirmService } from '../../core/services/confirm.service';

type Producto={id:string;referencia:string;nombre:string;descripcion:string|null;precio:string|null;activo:number;stock:{talla:string;cantidad:number}[]};
type Movimiento={talla:string;delta:number;motivo:string;fecha:string};

@Component({imports:[CurrencyPipe, Pagination],templateUrl:'./catalogo.html',styleUrl:'./catalogo.css'})
export class Catalogo {
 private readonly http=inject(HttpClient);
 protected readonly auth=inject(AuthService);
 private readonly confirm=inject(ConfirmService);
 private readonly base=environment.apiUrl+'/catalogo-productos';
 protected readonly productos=signal<Producto[]>([]);
 protected readonly filtro=signal('');
 protected readonly verInactivos=signal(false);
 protected readonly error=signal('');
 protected readonly estado=signal('');
 protected readonly ocupado=signal(false);
 protected readonly cargando=signal(true);
 protected readonly pagina=signal(1);
 protected readonly editando=signal<Producto|false|null>(null);
 protected readonly seleccionado=signal<string|null>(null);
 protected readonly movimientos=signal<Movimiento[]>([]);
 protected readonly filtrados=computed(()=>this.productos().filter(p=>(this.verInactivos()||p.activo)&&[p.nombre,p.referencia].join(' ').toLowerCase().includes(this.filtro().trim().toLowerCase())));
 protected readonly visibles=computed(()=>paginate(this.filtrados(),this.pagina()));
 constructor(){void this.cargar();}
 private mensaje(e:unknown){
  this.error.set(e instanceof HttpErrorResponse&&typeof e.error?.error==='string'?e.error.error:'No se pudo completar la operación.');
 }
 private async cargar(){try{this.productos.set(await firstValueFrom(this.http.get<Producto[]>(this.base)));if((this.pagina()-1)*20>=this.filtrados().length)this.pagina.set(1);}catch(e){this.mensaje(e);}finally{this.cargando.set(false);}}
 protected async guardar(form:HTMLFormElement){
  const data=new FormData(form), anterior=this.editando();
  await this.escribir(()=>firstValueFrom(this.http.request(anterior?'PUT':'POST',this.base+(anterior?'/'+anterior.id:''),{body:Object.fromEntries(data)})),'Producto guardado.');
  if(!this.error())this.editando.set(null);
 }
 private async escribir(fn:()=>Promise<unknown>,msg:string){
  if(this.ocupado())return;
  this.error.set('');this.estado.set('');this.ocupado.set(true);
  try{await fn();this.estado.set(msg);await this.cargar();}catch(e){this.mensaje(e);}finally{this.ocupado.set(false);}
 }
 protected async cambiar(p:Producto){
  if(p.activo&&!await this.confirm.ask({title:'Retirar producto',message:'Se retirará del catálogo de venta. Sus ventas y su inventario histórico se conservan.',confirmLabel:'Retirar',tone:'warning'}))return;
  await this.escribir(()=>firstValueFrom(this.http.request(p.activo?'DELETE':'POST',this.base+'/'+p.id+(p.activo?'':'/reactivar'))),p.activo?'Producto retirado.':'Producto reactivado.');
 }
 protected async inventario(p:Producto){
  this.seleccionado.set(p.id);this.movimientos.set([]);
  try{const m=await firstValueFrom(this.http.get<Movimiento[]>(this.base+'/'+p.id+'/inventario'));if(this.seleccionado()===p.id)this.movimientos.set(m);}catch(e){this.mensaje(e);}
 }
 protected async ajustar(form:HTMLFormElement,p:Producto){
  const f=new FormData(form);
  await this.escribir(()=>firstValueFrom(this.http.post(this.base+'/'+p.id+'/inventario',{talla:f.get('talla'),cantidad:Number(f.get('cantidad')),motivo:f.get('motivo')})),'Existencias actualizadas.');
  if(!this.error()){form.reset();await this.inventario(p);}
 }
}
