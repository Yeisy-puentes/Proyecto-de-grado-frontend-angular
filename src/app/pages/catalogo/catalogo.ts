import { preferenciaTamanoPagina } from '../../core/utils/tamano-pagina';
import { Pagina, Paginacion } from '../../core/models/paginacion.model';
import { AuthService } from '../../core/auth/auth.service';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Pagination } from '../../shared/components/pagination/pagination';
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
 protected readonly preferenciaPagina = preferenciaTamanoPagina('productos');
  protected readonly pageSize = this.preferenciaPagina.tamano;
 protected readonly editando=signal<Producto|false|null>(null);
 protected readonly seleccionado=signal<string|null>(null);
 protected readonly movimientos=signal<Movimiento[]>([]);
 protected readonly paginacion=signal<Paginacion|null>(null);
 protected readonly visibles=this.productos.asReadonly();
 private solicitud=0;
 constructor(){effect(onCleanup=>{
  const params=this.filtros();
  const timer=setTimeout(()=>void this.cargar(params),200);
  onCleanup(()=>{clearTimeout(timer);this.solicitud++;});
 });}
 private filtros(){return {pagina:this.pagina(),porPagina:this.pageSize(),buscar:this.filtro().trim().slice(0,100),incluirRetirados:this.verInactivos()?'1':'0'};}
 private mensaje(e:unknown){
  this.error.set(e instanceof HttpErrorResponse&&typeof e.error?.error==='string'?e.error.error:'No se pudo completar la operación.');
 }
 private async cargar(params=this.filtros()){
  const id=++this.solicitud;this.cargando.set(true);
  try{
   const r=await firstValueFrom(this.http.get<Pagina<Producto>>(this.base,{params}));
   if(id!==this.solicitud)return;
   this.productos.set(r.items);this.paginacion.set(r.paginacion);
   if(r.paginacion.paginaActual!==params.pagina)this.pagina.set(r.paginacion.paginaActual);
  }catch(e){if(id===this.solicitud){this.productos.set([]);this.paginacion.set(null);this.mensaje(e);}}
  finally{if(id===this.solicitud)this.cargando.set(false);}
 }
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
